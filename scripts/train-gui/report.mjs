// The coach's report after a session: what the exercises and the new games show, one rule to follow,
// and new exercises aimed at exactly those mistakes.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { config } from "../../src/config.mjs";
import { cachedAnalyses, ingestAnalyses } from "../../src/exercises.mjs";
import { loadGames } from "../../src/games.mjs";
import { loadStore, saveStore } from "../../src/store.mjs";
import { addPuzzles } from "../../src/core/training.mjs";
import { errorKind } from "./explain.js";
import { gameKey, mainClass, history, writeJson } from "./library.mjs";

const FAST = 5; // seconds: a move played without looking at the reply
const MAX_GAMES = 10, MAX_DRILLS = 5, MAX_NEW = 10;
const WEEK = 7 * 86_400_000;
const file = () => path.join(config.dataDir, "gui-reports.json");

export async function reports() {
  try { return { reports: JSON.parse(await fs.readFile(file(), "utf8")) }; } catch { return { reports: [] }; }
}

// Everything after the previous report, or the last week when there is none.
async function newGames(since) {
  since ??= (await reports()).reports.at(-1)?.t ?? new Date(Date.now() - WEEK).toISOString();
  const all = await loadGames({}, { autoSync: false }), main = mainClass(all), after = all.filter((g) => g.end_time * 1000 > Date.parse(since));
  return { since, main, mainKeys: new Set(all.filter((g) => g.time_class === main).map(gameKey)), games: after.filter((g) => g.time_class === main).slice(0, MAX_GAMES), others: after.filter((g) => g.time_class !== main) };
}
export const reportGames = async () => ({ ids: (await newGames()).games.map(gameKey) });

const wrong = (m) => m.side === "me" && /^(mistake|blunder)$/.test(m.class);
const kindOf = (m) => errorKind(m.fen, m.played, m.opp_best_reply, m.best);

// "Play the opponent": the position right after a mistake, where the strong reply has to be found.
export function replyDrill(a, m) {
  const next = a.moves[a.moves.indexOf(m) + 1], reply = next?.best ?? m.opp_best_reply;
  if (!/[x+#]/.test(reply ?? "") || m.win_before < 25) return null; // only replies that force something
  const c = new Chess(m.fen), color = c.turn();
  const played = c.move(m.played).san;
  return {
    id: `reply-${gameKey(a)}-${m.ply}`, kind: "mine", drill: { title: "Find the reply", goal: `You played ${played}. Find the opponent's best answer.` },
    after: { played, seconds: m.time_spent ?? null, color }, fen: c.fen(), turn: c.turn(),
    best: reply, best_line: next?.best_line ?? reply, best_win_pct: next?.win_before ?? 100 - m.win_after,
    phase: m.phase, tags: [m.phase, "reply"], move_no: m.move_no,
    game: { url: a.url, date: a.date, opening: a.opening, result: a.result },
  };
}

// The first wrong move of every exercise missed since then, by kind of mistake.
const sessionKinds = (entries) => entries.filter((e) => !e.ok && !e.ex.reply).flatMap((e) => {
  const best = e.lines[0];
  const l = e.lines.find((x) => x !== best && x.flags.tried && (x.flags.wrong || (x.win != null && best.win != null && best.win - x.win >= 10)));
  if (!l) return [];
  const [move, reply] = l.vars[0].sans;
  try { return [errorKind(e.ex.fen, move, reply, best.vars[0].sans[0])]; } catch { return []; }
});
const count = (xs) => xs.reduce((t, x) => ({ ...t, [x]: (t[x] ?? 0) + 1 }), {});
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export async function makeReport({ since: from, now = new Date() } = {}) {
  const { since, main, mainKeys, games, others } = await newGames(from);
  const cached = await cachedAnalyses(), byKey = new Map(cached.map(({ analysis: a }) => [gameKey(a), a]));
  const reviewed = games.filter((g) => byKey.has(gameKey(g))).map((g) => ({ g, a: byKey.get(gameKey(g)) }));
  const errors = reviewed.flatMap(({ g, a }) => a.moves.filter(wrong).map((m) => ({ g, a, m, kind: kindOf(m) })));
  const fresh = new Set(reviewed.map(({ g }) => gameKey(g)));
  const earlier = cached.map((x) => x.analysis).filter((a) => mainKeys.has(gameKey(a)) && !fresh.has(gameKey(a))).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 50);

  const entries = (await history()).entries.filter((e) => e.t > since), missed = sessionKinds(entries);
  const fast = errors.filter((e) => e.m.time_spent != null && e.m.time_spent < FAST), grabs = fast.filter((e) => e.m.played.includes("x"));
  const kinds = count([...errors.map((e) => e.kind), ...missed]), top = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const rule = grabs.length >= 2 ? "grab" : fast.length >= 2 && fast.length * 2 >= errors.length ? "fast" : top;

  // ---- new exercises: new games first, then older mistakes of the same kinds
  const store = await loadStore();
  await ingestAnalyses(store, cached, now);
  const older = earlier.flatMap((a) => a.moves.filter(wrong).map((m) => ({ a, m, kind: kindOf(m) }))).filter((e) => !top || kinds[e.kind]);
  const drills = [];
  for (const e of [...[...errors].sort((a, b) => b.m.loss - a.m.loss), ...older]) {
    if (drills.length === MAX_DRILLS) break;
    const d = replyDrill(e.a, e.m);
    if (d && !store.puzzles[d.id]) drills.push(d);
  }
  addPuzzles(store, drills, now);
  const isNew = (id) => store.puzzles[id] && !store.puzzles[id].attempts;
  const own = errors.map((e) => `mine-${gameKey(e.a)}-${e.m.ply}`).filter(isNew);
  // First what the opponent had, then the better move in the same position.
  const order = [...new Set([...drills.flatMap((d) => [d.id, d.id.replace("reply-", "mine-")]).filter((id) => drills.some((d) => d.id === id) || own.includes(id)), ...own])].slice(0, MAX_NEW);
  order.forEach((id, i) => { store.puzzles[id].due = new Date(Date.UTC(2000, 0, 1) + i * 60_000).toISOString(); }); // ahead of the queue
  await saveStore(store);

  const results = (gs) => ({ n: gs.length, win: gs.filter((g) => g.result === "win").length, loss: gs.filter((g) => g.result === "loss").length });
  const report = {
    t: now.toISOString(), since, main,
    session: { n: entries.length, ok: entries.filter((e) => e.ok).length, seconds: avg(entries.map((e) => e.seconds).filter((s) => s != null)), kinds: count(missed) },
    games: { ...results(games), reviewed: reviewed.length, blunders: avg(reviewed.map((x) => x.a.me.blunders)), before: avg(earlier.map((a) => a.me.blunders)), before_n: earlier.length },
    others: Object.entries(Object.groupBy(others, (g) => g.time_class)).map(([time_class, gs]) => ({ time_class, ...results(gs) })),
    // The costliest move of each game, without what refutes it.
    turning: reviewed.flatMap(({ g }) => {
      const worst = errors.filter((e) => e.g === g).sort((a, b) => b.m.loss - a.m.loss)[0];
      return worst ? [{ game: gameKey(g), ply: worst.m.ply, move_no: worst.m.move_no, played: worst.m.played, color: g.color, opponent: g.opponent, result: g.result, before: Math.round(worst.m.win_before), after: Math.round(worst.m.win_after), s: worst.m.time_spent ?? null, kind: worst.kind }] : [];
    }).sort((a, b) => b.before - b.after - (a.before - a.after)),
    errors: errors.length, fast: fast.length, grabs: grabs.length, kinds, rule,
    added: { reply: order.filter((id) => id.startsWith("reply-")).length, own: order.filter((id) => id.startsWith("mine-")).length },
  };
  await writeJson(file(), [...(await reports()).reports, report].slice(-50));
  return report;
}

// What is known about the mistake behind an exercise.
export async function insight({ id }) {
  const [, key, ply] = id.match(/^(?:mine|reply)-(.+)-(\d+)$/) ?? [];
  const all = (await cachedAnalyses()).map((x) => x.analysis);
  const m = all.find((a) => gameKey(a) === key)?.moves.find((x) => x.ply === Number(ply));
  if (!m) return { kind: null };
  const kinds = all.flatMap((a) => a.moves.filter(wrong)).map(kindOf), kind = kindOf(m);
  return { kind, s: m.time_spent ?? null, before: Math.round(m.win_before), after: Math.round(m.win_after), same: kinds.filter((k) => k === kind).length, total: kinds.length };
}
