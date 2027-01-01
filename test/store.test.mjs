// The training history must survive damaged files, parallel work and other players' games.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { fetchChesscom } from "../src/core/sources/chesscom.mjs";
import { analysisWithBlunder, SCHOLARS_PGN, game } from "./fixtures.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "chess-coach-store-"));
process.env.CHESS_COACH_CONFIG = path.join(dir, "config.json");
process.env.CHESS_COACH_DATA = path.join(dir, "data");
process.env.CHESSCOM_USER = "alice";
const data = process.env.CHESS_COACH_DATA, file = path.join(data, "training.json");
const store = await import("../src/store.mjs");
const ex = await import("../src/exercises.mjs");
const { analyzeGame } = await import("../src/analyze.mjs");
const { shutdownEngine } = await import("../src/engine.mjs");
after(() => { shutdownEngine(); rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { rmSync(data, { recursive: true, force: true }); mkdirSync(data, { recursive: true }); });

const puzzle = (id) => ({ id, kind: "mine", fen: analysisWithBlunder().moves[0].fen, turn: "b", best: "g6", tags: [], game: {}, box: 0, due: "2026-01-01T00:00:00.000Z", attempts: 0, correct: 0 });
const seed = (...ids) => store.saveStore({ version: 1, puzzles: Object.fromEntries(ids.map((i) => [i, puzzle(i)])), history: [] });

test("store: a damaged file is replaced by the last good copy and kept aside", async () => {
  await seed("a");
  await seed("a", "b");
  writeFileSync(file, '{"version":1,"puzz');
  assert.ok((await store.loadStore()).puzzles.a);
  assert.ok(readdirSync(data).some((f) => /damaged/.test(f) && readFileSync(path.join(data, f), "utf8") === '{"version":1,"puzz'));
  assert.ok(JSON.parse(readFileSync(file, "utf8")).puzzles.a);
});

test("store: a damaged file without any copy is never overwritten", async () => {
  writeFileSync(file, "broken");
  await seed("new");
  assert.deepEqual(Object.keys((await store.loadStore()).puzzles), ["new"]);
  writeFileSync(file, "broken");
  rmSync(file + ".bak", { force: true });
  rmSync(path.join(data, "backups"), { recursive: true, force: true });
  await store.loadStore();
  assert.ok(readdirSync(data).some((f) => /damaged/.test(f)));
});

test("store: one copy per day is kept", async () => {
  await seed("a");
  await seed("a", "b");
  const copies = readdirSync(path.join(data, "backups"));
  assert.equal(copies.length, 1);
  assert.match(copies[0], /^training-\d{4}-\d\d-\d\d\.json$/);
});

test("store: an answer given while puzzles are being fetched is not lost", async () => {
  await seed("a");
  const fetchOne = async () => { await new Promise((r) => setTimeout(r, 200)); return puzzle("lichess-1"); };
  const slow = ex.fetchLichessPuzzles({ theme: "fork", count: 1 }, { fetchOne, pause: 0 });
  await new Promise((r) => setTimeout(r, 50));
  await ex.revealExercise("a");
  await slow;
  const s = await store.loadStore();
  assert.equal(s.history.length, 1);
  assert.ok(s.puzzles["lichess-1"]);
});

test("store: two programs writing at the same time lose nothing", { timeout: 60000 }, async () => {
  await seed();
  const code = `const { updateStore } = await import(${JSON.stringify(pathToFileURL(path.resolve("src/store.mjs")).href)}); for (let i = 0; i < 20; i++) await updateStore((s) => { s.history.push({ t: "x", id: "a", tags: [] }); });`;
  const run = () => promisify(execFile)(process.execPath, ["--input-type=module", "-e", code], { env: process.env });
  await Promise.all([run(), run()]);
  assert.equal((await store.loadStore()).history.length, 40);
});

test("reviews: another player's game never becomes my exercise, and both sides can be reviewed", { timeout: 60000 }, async () => {
  const theirs = game({ id: "s1", color: "black", me: "stranger", opponent: "alice", result: "loss", pgn: SCHOLARS_PGN });
  const mine = { ...theirs, color: "white", me: "Alice", opponent: "stranger", result: "win" };
  assert.equal((await analyzeGame(theirs, 8)).color, "black");
  await ex.nextExercise();
  assert.deepEqual(Object.keys((await store.loadStore()).puzzles), []);
  assert.equal((await analyzeGame(mine, 8)).color, "white");
  await assert.rejects(ex.buildExercises([theirs], 8), /own games/);
});

test("chess.com: a month fetched before it was over is fetched again, a finished one is not", async () => {
  const real = globalThis.fetch;
  let asked = [];
  globalThis.fetch = async (u) => {
    const m = String(u).split("/games/")[1];
    if (m !== "archives") asked.push(m);
    return new Response(JSON.stringify(m === "archives" ? { archives: ["2026/08", "2026/09", "2026/10", "2026/11", "2026/12", "2027/01"].map((x) => `https://api.chess.com/pub/player/x/games/${x}`) } : { games: [] }));
  };
  try {
    const first = await fetchChesscom("x", {}, { now: new Date("2026-10-10T00:00:00Z") });
    asked = [];
    const second = await fetchChesscom("x", first.state, { now: new Date("2027-01-20T00:00:00Z") });
    assert.ok(asked.includes("2026/10"));
    assert.ok(!asked.includes("2026/08"));
    asked = [];
    await fetchChesscom("x", second.state, { now: new Date("2027-01-21T00:00:00Z") });
    assert.deepEqual(asked, ["2026/12", "2027/01"]);
    asked = []; // state written by an older version: nothing says when a month was fetched
    await fetchChesscom("x", { months: { "2026/08": true, "2026/09": true, "2026/10": true } }, { now: new Date("2027-01-20T00:00:00Z") });
    assert.deepEqual(asked, ["2026/09", "2026/10", "2026/11", "2026/12", "2027/01"]);
  } finally { globalThis.fetch = real; }
});
