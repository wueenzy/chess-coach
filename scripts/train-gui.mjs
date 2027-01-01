// Local training page on the same store as the MCP server (data/training.json).
// `npm run gui` starts it and opens the browser on http://localhost:8123.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { exec } from "node:child_process";
import { Chess } from "chess.js";
import { ROOT, config } from "../src/config.mjs";
import { engine } from "../src/engine.mjs";
import { loadStore } from "../src/store.mjs";
import { loadGames } from "../src/games.mjs";
import { prepareAccount, addAccount, switchAccount, removeAccount } from "../src/accounts.mjs";
import { trainingStats } from "../src/core/training.mjs";
import { searchLines, uciLine } from "./train-gui/lines.mjs";
import * as library from "./train-gui/library.mjs";
import * as study from "./train-gui/study.mjs";
import * as coach from "./train-gui/report.mjs";
import { nextExercise, submitAnswer, revealExercise, parseMove } from "../src/exercises.mjs";

const port = Number(process.env.PORT) || 8123;
const GUI = "scripts/train-gui";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml" };
function staticFile(url) {
  if (url === "/") return `${GUI}/index.html`;
  if (url === "/kurulum") return `${GUI}/kurulum.html`;
  if (["/analiz", "/calis", "/gelisim", "/bitir"].includes(url)) return `${GUI}${url}.html`;
  if (url === "/chess.js") return "node_modules/chess.js/dist/esm/chess.js";
  return /^\/((?:style|analiz|kurulum|sayfa)\.css|(?:app|bitir|finish|analiz|calis|gelisim|kurulum|board|common|explain)\.js|pieces\/[wb][KQRBNP]\.svg)$/.test(url) ? GUI + url : null;
}

// Players, ratings and the move that led to the exercise, from the cached game.
let games = new Map(), gamesOf = null;
async function gameContext(ex) {
  const { p } = await position(ex.id);
  // Finding the reply to an own mistake: seen from the player's side of the board.
  if (p.after) ex = { ...ex, reply: p.after, view: p.after.color === "w" ? "white" : "black", from_your_game: { date: p.game.date, opening: p.game.opening, move: p.move_no, phase: p.phase } };
  if (ex.kind !== "mine" || !p.game?.url) return ex;
  if (gamesOf !== config.dataDir || !games.has(p.game.url)) [gamesOf, games] = [config.dataDir, new Map((await loadGames({}, { autoSync: false })).map((g) => [g.url, g]))];
  const g = games.get(p.game.url);
  if (!g) return ex;
  const { me, my_rating, opponent, opp_rating } = g;
  const out = { ...ex, game: { me, my_rating, opponent, opp_rating } };
  try {
    const c = new Chess();
    c.loadPgn(g.pgn);
    const m = c.history({ verbose: true }).find((x) => x.after === ex.fen);
    if (m) out.last = { fen: m.before, from: m.from, to: m.to, promotion: m.promotion };
  } catch {} // the exercise works without it
  return out;
}

// Moves and thinking time, so the coach can look at rushed answers later.
const log = (entry) => fs.appendFile(path.join(config.dataDir, "gui-log.jsonl"), JSON.stringify({ t: new Date().toISOString(), ...entry }) + "\n");

const position = async (id) => {
  const p = (await loadStore()).puzzles[id];
  if (!p) throw new Error("unknown exercise");
  return { p, fen: p.current_fen ?? p.fen };
};

// These run one after the other, so an account never changes in the middle of an answer.
const api = {
  async switch({ id }) { switchAccount(id); return library.accounts(); },
  async remove({ id }) { await removeAccount(id); return library.accounts(); },
  history: library.history, remember: library.saveHistory, report: () => coach.makeReport(),
  // Optionally only one kind of exercise (see FOCUS in app.js).
  async next({ kind, tag } = {}) {
    const r = await nextExercise({ kind, tag });
    return r.exercise ? { exercise: await gameContext(r.exercise) } : r;
  },
  stats: async () => trainingStats(await loadStore()),
  async answer({ id, move, seconds }) {
    const { p, fen } = await position(id);
    const result = await submitAnswer(id, move);
    if (result.error) return result;
    await log({ id, move: result.move, correct: result.correct, seconds });
    if (result.correct) result.best_win_pct = p.best_win_pct;
    else {
      const c = new Chess(fen);
      c.move(result.move);
      if (!c.isGameOver()) result.refutation = parseMove(c.fen(), (await engine().analyse(c.fen(), 14)).best)?.san;
    }
    return result;
  },
  // Which piece moves and what kind of move it is, never the destination.
  async hint({ id }) {
    const { p, fen } = await position(id);
    const m = parseMove(fen, p.kind === "mine" ? p.best : p.solution_uci[p.step ?? 0]);
    const kind = /[+#]/.test(m.san) ? "check" : m.captured ? "capture" : "quiet";
    return { from: m.from, kind };
  },
  async reveal({ id }) {
    const { p } = await position(id);
    await log({ id, revealed: true });
    return { ...(await revealExercise(id)), best_win_pct: p.best_win_pct };
  },
};

// Analysis, study and progress pages. These never wait for (or block) an answer; what they add to the store goes through its lock.
const pages = {
  account: library.account, accounts: library.accounts, explore: library.explore, insight: coach.insight, reports: coach.reports, reportGames: coach.reportGames,
  // The download can take minutes; only saving the account waits its turn.
  async connect(names) {
    const account = await prepareAccount(names);
    return inTurn(async () => { addAccount(account); return library.account(); });
  },
  games: library.listGames, game: library.openGame, review: library.reviewGame, profile: library.profile, sync: library.sync, save: library.saveVariations,
  material: study.material, progress: study.progress, lichess: study.addLichess, drills: study.addDrills, opening: study.buildOpening,
  // One quick evaluation, White's point of view.
  async quick({ fen }) {
    const c = new Chess(fen), r = await engine().analyse(c.fen(), 14);
    return { cp: r.cp, mate: r.mate, san: uciLine(c.fen(), r.pv.length ? r.pv : [r.best].filter(Boolean)) };
  },
};

async function streamLines(req, res, { fen, depth }) {
  const c = new Chess(fen); // also rejects anything that is not a position
  const stop = new AbortController();
  res.on("close", () => stop.abort());
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
  if (!c.isGameOver()) await searchLines(c.fen(), { depth: Math.min(30, Number(depth) || 20) }, (x) => res.write(JSON.stringify(x) + "\n"), stop.signal);
  res.end();
}

const openBrowser = () => process.argv.includes("--open") && exec(`${{ win32: 'start ""', darwin: "open" }[process.platform] ?? "xdg-open"} http://localhost:${port}`);

let queue = Promise.resolve(); // one store access at a time
function inTurn(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}
http.createServer(async (req, res) => {
  const send = (code, body, type = "application/json", cache = "no-store") => res.writeHead(code, { "Content-Type": type, "Cache-Control": cache }).end(body);
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return send(403, "{}");
  const url = new URL(req.url, "http://x").pathname;
  try {
    // Nobody connected yet: start with the setup page.
    if (req.method === "GET" && ["/", "/analiz", "/calis", "/gelisim", "/bitir"].includes(url) && !library.connected()) return res.writeHead(302, { Location: "/kurulum", "Cache-Control": "no-store" }).end();
    const file = req.method === "GET" && staticFile(url);
    if (file) return send(200, await fs.readFile(path.join(ROOT, file)), TYPES[path.extname(file)], file.endsWith(".svg") ? "max-age=86400" : undefined);
    const name = url.replace("/api/", "");
    // Requiring JSON keeps other websites from posting here.
    if (req.method !== "POST" || !(Object.hasOwn(api, name) || Object.hasOwn(pages, name) || name === "lines") || req.headers["content-type"] !== "application/json") return send(404, "{}");
    let body = "";
    for await (const chunk of req) body += chunk;
    const args = JSON.parse(body || "{}");
    if (name === "lines") return await streamLines(req, res, args);
    if (Object.hasOwn(pages, name)) return send(200, JSON.stringify(await pages[name](args)));
    send(200, JSON.stringify(await inTurn(() => api[name](args))));
  } catch (e) {
    if (res.headersSent) return res.end();
    send(500, JSON.stringify({ error: e.message }));
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Satranç koçu: http://localhost:${port}  (kapatmak için Ctrl+C)`);
  openBrowser();
}).on("error", (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.error(`${port} portu dolu. Koç zaten açık olabilir: http://localhost:${port}\nDeğilse PORT ortam değişkeniyle başka bir port seç.`);
  process.exit(1);
});
