// Material for the "Çalış" and "Gelişim" pages.
import { Chess } from "chess.js";
import { engine } from "../../src/engine.mjs";
import { cachedAnalyses, fetchLichessPuzzles } from "../../src/exercises.mjs";
import { loadGames, filterGames } from "../../src/games.mjs";
import { loadStore, storeFile, updateStore } from "../../src/store.mjs";
import { ENDGAME_DRILLS } from "../../src/core/endgames.mjs";
import { progressSeries, trainingEffect } from "../../src/core/progress.mjs";
import { DIFFICULTIES } from "../../src/core/puzzles.mjs";
import { pvToSan, uciToSan, winChancesFor } from "../../src/core/review.mjs";
import { addPuzzles, trainingStats } from "../../src/core/training.mjs";
import { family, gameKey, mainClass } from "./library.mjs";

const allGames = () => loadGames({}, { autoSync: false });

// ---- openings: positions that keep coming back in the first ten moves, and the mistakes repeated there
const PLIES = 20, MIN_GAMES = 3, MAX_POSITIONS = 40, MAX_NEW = 8, DEPTH = 14;
const MIN_LOSS = 6, ACCEPT = 4; // points of winning chance; openings are decided by less than tactics
export const openingSet = (color, name) => `opening:${color}:${name}`;

// Newest game first, so a position links to the latest game that reached it.
export function openingPositions(games) {
  const seen = new Map();
  for (const g of games) {
    const c = new Chess();
    try { c.loadPgn(g.pgn); } catch { continue; }
    const moves = c.history({ verbose: true }).slice(0, PLIES), me = g.color === "white" ? "w" : "b";
    const here = new Set(); // a repeated position counts once per game
    moves.forEach((m, i) => {
      const key = m.before.split(" ").slice(0, 4).join(" ");
      if (m.color !== me || i < 2 || here.has(key)) return;
      here.add(key);
      const p = seen.get(key) ?? { key, fen: m.before, line: moves.slice(0, i).map((x) => x.san), n: 0, moves: {}, game: { url: g.url, date: g.date, opening: g.opening, result: g.result } };
      p.n++;
      p.moves[m.san] = (p.moves[m.san] ?? 0) + 1;
      seen.set(key, p);
    });
  }
  return [...seen.values()].filter((p) => p.n >= MIN_GAMES).sort((a, b) => b.n - a.n);
}

const idOf = (key) => key.replace(/[^\w-]+/g, "_");

export async function buildOpening({ color, name }) {
  const file = storeFile(), known = (await loadStore(file)).puzzles, all = await allGames(), set = openingSet(color, name);
  const games = filterGames(all, { color, time_class: mainClass(all) }).filter((g) => family(g.opening) === name).slice(0, 200);
  const positions = openingPositions(games).slice(0, MAX_POSITIONS), found = [];
  for (const p of positions) {
    const id = `opening-${idOf(p.key)}`, turn = p.fen.split(" ")[1];
    if (known[id]) continue;
    const top = await engine().analyse(p.fen, DEPTH), best = uciToSan(p.fen, top.best), before = winChancesFor(top, p.fen, turn);
    let worst = null;
    for (const [san, n] of Object.entries(p.moves)) {
      if (n < 2 || san === best) continue;
      const c = new Chess(p.fen);
      c.move(san);
      const reply = await engine().analyse(c.fen(), DEPTH), loss = before - winChancesFor(reply, c.fen(), turn);
      if (loss >= MIN_LOSS && loss * n > (worst?.cost ?? 0)) worst = { san, n, loss, cost: loss * n, reply: uciToSan(c.fen(), reply.best) };
    }
    if (worst) found.push({
      cost: worst.cost, id, set, kind: "mine", accept: ACCEPT, fen: p.fen, turn, best, best_line: pvToSan(p.fen, top.pv), best_win_pct: +before.toFixed(1),
      played: worst.san, times: worst.n, punished_by: worst.reply, loss: +worst.loss.toFixed(1), phase: "opening", tags: ["opening", "repertoire"],
      move_no: `${p.fen.split(" ")[5]}${turn === "w" ? "." : "..."}`, game: p.game,
      drill: { title: name, goal: `You reached this position in ${p.n} games. Find the best move.`, line: p.line, n: p.n },
    });
  }
  const fresh = found.sort((a, b) => b.cost - a.cost).slice(0, MAX_NEW).map(({ cost, ...x }) => x);
  return updateStore((store) => ({
    added: addPuzzles(store, fresh), set, games: games.length, positions: positions.length,
    total: Object.values(store.puzzles).filter((p) => p.set === set).length,
  }), file);
}

// ---- endgames and Lichess puzzles
export const addDrills = () => updateStore((store) => ({ added: addPuzzles(store, ENDGAME_DRILLS) }));

export async function addLichess({ theme, difficulty, count } = {}) {
  if (theme && !/^[a-zA-Z0-9]{2,30}$/.test(theme)) throw new Error("Geçersiz konu.");
  const r = await fetchLichessPuzzles({ theme: theme || undefined, difficulty: DIFFICULTIES.includes(difficulty) ? difficulty : "easier", count: Math.max(1, Math.min(10, Number(count) || 5)) });
  return { added: r.new_puzzles, themes: r.themes };
}

// What is waiting in each kind of training.
export async function material() {
  const now = new Date(), ps = Object.values((await loadStore()).puzzles), sets = {};
  const count = (xs) => ({ total: xs.length, due: xs.filter((p) => new Date(p.due) <= now).length });
  for (const p of ps) if (p.set) (sets[p.set] ||= []).push(p);
  return {
    lichess: count(ps.filter((p) => p.kind === "lichess")), drills: count(ps.filter((p) => p.tags?.includes("drill"))), thrown: count(ps.filter((p) => p.tags?.includes("thrown-win"))),
    openings: Object.fromEntries(Object.entries(sets).map(([k, xs]) => [k, count(xs)])),
  };
}

// ---- progress, in the time control played most
export async function progress() {
  const all = await allGames(), time_class = mainClass(all), games = filterGames(all, { time_class }), keys = new Set(games.map(gameKey));
  const reviews = (await cachedAnalyses()).map((x) => x.analysis).filter((a) => keys.has(gameKey(a)));
  const store = await loadStore(), days = new Map();
  for (const g of games.slice(0, 300).reverse()) if (g.my_rating != null) days.set(`${g.source}|${g.date}`, { source: g.source, date: g.date, rating: g.my_rating });
  // Ratings of the two sites cannot be compared: only the one played last is drawn.
  const rating = [...days.values()].filter((d) => d.source === games[0]?.source).map(({ date, rating }) => ({ date, rating }));
  return { time_class, reviewed: reviews.length, series: progressSeries(reviews), effect: trainingEffect(store, reviews), stats: trainingStats(store), rating };
}
