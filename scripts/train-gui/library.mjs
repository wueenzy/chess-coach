// The player's own material for the analysis page: games, reviews, mistake profile, saved variations.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { config } from "../../src/config.mjs";
import { listAccounts } from "../../src/accounts.mjs";
import { analyzeGame } from "../../src/analyze.mjs";
import { cachedAnalyses } from "../../src/exercises.mjs";
import { loadGames, filterGames, syncGames } from "../../src/games.mjs";
import { errorKind } from "./explain.js";
import { searchLines } from "./lines.mjs";

export const gameKey = (g) => `${g.source || "chesscom"}-${g.id}`;
const reviews = async () => new Map((await cachedAnalyses()).map(({ analysis: a }) => [gameKey(a), a]));
const allGames = () => loadGames({}, { autoSync: false });
const tally = (gs) => gs.reduce((t, g) => ({ ...t, [g.time_class]: (t[g.time_class] ?? 0) + 1 }), {});
// The time control class played most in the latest 200 games.
export const mainClass = (gs) => Object.entries(tally([...gs].sort((a, b) => b.end_time - a.end_time).slice(0, 200))).sort((a, b) => b[1] - a[1])[0]?.[0];

// ---- account
export const connected = () => Boolean(config.usernames.chesscom || config.usernames.lichess);

export async function account() {
  const { chesscom, lichess } = config.usernames;
  if (!connected()) return { chesscom, lichess };
  const games = await allGames();
  return { chesscom, lichess, total: games.length, reviewed: (await reviews()).size, classes: tally(games), main: mainClass(games) };
}

export const accounts = async () => ({ active: connected() ? config.accountFolder : null, accounts: listAccounts() });

const pct = (gs) => Math.round((100 * gs.reduce((s, g) => s + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0)) / gs.length);

// "Queens Gambit Accepted Old Variation" -> "Queens Gambit Accepted"
export const family = (name) => (name ?? "").match(/^.*?\b(Gambit (Accepted|Declined)|Gambit|Defense|Game|Opening|System|Attack)\b/)?.[0] ?? (name || "?");

export async function listGames({ color, result, opening, time_class, offset = 0, limit = 40 } = {}) {
  const done = await reviews();
  const all = await allGames();
  time_class ||= mainClass(all);
  const found = filterGames(all, { color, result, time_class }).filter((g) => !opening || family(g.opening) === opening);
  return {
    total: found.length, time_class, classes: tally(all),
    games: found.slice(offset, offset + limit).map((g) => ({
      id: gameKey(g), date: g.date, color: g.color, result: g.result, opponent: g.opponent, opp_rating: g.opp_rating, my_rating: g.my_rating,
      opening: g.opening, moves: Math.ceil(g.moves / 2), me: done.get(gameKey(g))?.me ?? null,
    })),
  };
}

export async function openGame({ id }) {
  const g = (await allGames()).find((x) => gameKey(x) === id);
  if (!g) throw new Error("oyun bulunamadı");
  const c = new Chess();
  c.loadPgn(g.pgn);
  const { me, my_rating, opponent, opp_rating, color, result, date, opening, url, termination } = g;
  return {
    id, me, my_rating, opponent, opp_rating, color, result, date, opening, url, termination,
    san: c.history(), review: slim((await reviews()).get(id)), saved: (await loadSaved())[id] ?? [],
  };
}

// Reviews the game if needed (a few seconds); its mistakes then also become exercises.
export async function reviewGame({ id }) {
  const g = (await allGames()).find((x) => gameKey(x) === id);
  if (!g) throw new Error("oyun bulunamadı");
  return slim(await analyzeGame(g, config.depth.batch));
}

const slim = (a) => a && {
  me: a.me, opp: a.opp, decisive: a.decisive_ply,
  moves: a.moves.map((m) => ({ side: m.side, wb: m.win_before, wa: m.win_after, cls: m.class, best: m.best, line: m.best_line, reply: m.opp_best_reply, s: m.time_spent })),
};

// Every reviewed mistake with its kind, plus results and quality of play per opening.
export async function profile({ time_class } = {}) {
  const done = [...(await reviews()).values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  const games = new Map((await allGames()).map((g) => [gameKey(g), g]));
  const mistakes = [];
  for (const a of done) for (const m of a.moves) {
    if (m.side !== "me" || !m.class || m.class === "inaccuracy") continue;
    mistakes.push({
      game: gameKey(a), ply: m.ply, move_no: m.move_no, played: m.played, fen: m.fen, cls: m.class, loss: Math.round(m.loss), before: Math.round(m.win_before),
      phase: m.phase, date: a.date, color: a.color, opponent: games.get(gameKey(a))?.opponent, s: m.time_spent,
      kind: errorKind(m.fen, m.played, m.opp_best_reply, m.best), ahead: m.win_before >= 70,
    });
  }
  time_class ||= mainClass([...games.values()]);
  const recent = filterGames([...games.values()], { time_class }).sort((a, b) => b.end_time - a.end_time).slice(0, 200);
  const groups = {};
  for (const g of recent) (groups[`${g.color}|${family(g.opening)}`] ||= []).push(g);
  const byId = new Map(done.map((a) => [gameKey(a), a]));
  const openings = Object.entries(groups).filter(([, gs]) => gs.length >= 5).map(([k, gs]) => {
    // My winning chances after move 12, in the reviewed games that got that far.
    const exits = gs.map((g) => byId.get(gameKey(g))?.moves[23]).filter(Boolean).map((m) => (m.side === "me" ? m.win_after : 100 - m.win_after));
    return { color: k.split("|")[0], name: k.split("|")[1], n: gs.length, score: pct(gs), exits: exits.length, exit: exits.length ? Math.round(exits.reduce((a, b) => a + b, 0) / exits.length) : null };
  }).sort((a, b) => b.n - a.n);
  return { reviewed: done.length, recent: recent.length, time_class, mistakes, openings };
}

export async function sync() {
  return { added: (await syncGames()).reduce((s, r) => s + r.new_games, 0) };
}

// ---- variations the player tried, kept per game as lists of UCI moves from the start
const savedFile = () => path.join(config.dataDir, "gui-variations.json");
async function loadSaved() {
  try { return JSON.parse(await fs.readFile(savedFile(), "utf8")); } catch { return {}; }
}
export async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file + ".tmp", JSON.stringify(data));
  await fs.rename(file + ".tmp", file);
  return { ok: true };
}
export async function saveVariations({ id, lines }) {
  const file = savedFile(), all = await loadSaved();
  if (lines.length) all[id] = lines; else delete all[id];
  return writeJson(file, all);
}

// ---- finished exercises with the moves tried and their variations, oldest first
const HISTORY_MAX = 300;
const historyFile = () => path.join(config.dataDir, "gui-history.json");
export async function history() {
  try { return { entries: JSON.parse(await fs.readFile(historyFile(), "utf8")) }; } catch { return { entries: [] }; }
}
export async function saveHistory({ entry, account }) {
  // A page still open on another account must not write into this one.
  if (account !== config.accountFolder) throw new Error("Hesap değişti, sayfayı yenile.");
  if (typeof entry?.t !== "string" || !Array.isArray(entry.lines)) throw new Error("geçersiz kayıt");
  const file = historyFile(), { entries } = await history();
  const i = entries.findIndex((x) => x.t === entry.t);
  if (i < 0) entries.push(entry); else entries[i] = entry;
  return writeJson(file, entries.slice(-HISTORY_MAX));
}

// The engine's best continuations after the given moves; every line starts with those moves.
// Depth 16 can take 15 s in a sharp position, so the time is limited and the deepest result so far counts.
const EXPLORE_DEPTH = 16, EXPLORE_MS = 1500;
export async function explore({ fen, sans, count = 3 }) {
  const c = new Chess(fen), played = sans.map((s) => c.move(s).san);
  if (c.isCheckmate()) return { depth: 0, lines: [{ mate: c.turn() === "w" ? -1 : 1, san: played }] };
  if (c.isGameOver()) return { depth: 0, lines: [{ cp: 0, san: played }] };
  let best = null;
  // Asked again only without any result: a slow computer, or the analysis page took over the engine.
  for (let i = 0; i < 4 && !best; i++) {
    await searchLines(c.fen(), { depth: EXPLORE_DEPTH, count: Math.min(5, Number(count) || 3) }, (x) => { best = x; }, AbortSignal.timeout(EXPLORE_MS * 2 ** i));
  }
  if (!best) throw new Error("Motor bu konumu hesaplayamadı.");
  return { depth: best.depth, lines: best.lines.map((l) => ({ ...l, san: [...played, ...l.san] })) };
}
