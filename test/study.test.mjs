// Study material of the GUI: opening exercises from the player's own games, endgame drills, progress.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { game, analysisWithBlunder } from "./fixtures.mjs";

const data = mkdtempSync(path.join(os.tmpdir(), "chess-coach-study-"));
process.env.CHESS_COACH_CONFIG = path.join(data, "config.json");
process.env.CHESS_COACH_DATA = data;
process.env.CHESSCOM_USER = "alice";
const study = await import("../scripts/train-gui/study.mjs");
const ex = await import("../src/exercises.mjs");
const { loadStore } = await import("../src/store.mjs");
const { shutdownEngine } = await import("../src/engine.mjs");
after(() => { shutdownEngine(); rmSync(data, { recursive: true, force: true }); });

// Black answers 3.Qh5 with the losing 3...Nf6 in three games, once with 3...g6.
const line = (third) => `1. e4 e5 2. Bc4 Nc6 3. Qh5 ${third} *`;
const games = ["Nf6", "Nf6", "g6", "Nf6"].map((m, i) => game({ id: `o${i}`, url: `https://example.test/o${i}`, color: "black", opening: "Bishops Opening", result: i === 2 ? "win" : "loss", end_time: 1764000000 + i * 1000, date: "2025-11-24", pgn: line(m) }));
mkdirSync(path.join(data, "analysis"));
writeFileSync(path.join(data, "games-chesscom-alice.json"), JSON.stringify({ version: 2, state: {}, games: Object.fromEntries(games.map((g) => [g.id, g])) }));

test("openings: positions that keep coming back are counted with the moves played there", () => {
  const ps = study.openingPositions(games);
  assert.deepEqual(ps.map((p) => p.n), [4, 4]); // after 2.Bc4 and after 3.Qh5; the first move is left out
  const p = ps.find((x) => x.line.length === 5);
  assert.deepEqual(p.line, ["e4", "e5", "Bc4", "Nc6", "Qh5"]);
  assert.deepEqual(p.moves, { Nf6: 3, g6: 1 });
  assert.deepEqual(study.openingPositions(games.slice(0, 2)), []);
});

test("openings: a repeated opening mistake becomes an exercise of that opening", { timeout: 60000 }, async () => {
  const r = await study.buildOpening({ color: "black", name: "Bishops Opening" });
  assert.equal(r.added, 1);
  assert.equal((await study.buildOpening({ color: "black", name: "Bishops Opening" })).added, 0);
  const { exercise } = await ex.nextExercise({ tag: r.set });
  assert.equal(exercise.to_move, "black");
  assert.deepEqual(exercise.drill.line, ["e4", "e5", "Bc4", "Nc6", "Qh5"]);
  assert.equal(JSON.stringify(exercise).includes("Nf6"), false); // neither the mistake nor the answer is given away
  assert.equal((await ex.submitAnswer(exercise.id, "Nf6")).correct, false);
  const good = await ex.submitAnswer(exercise.id, (await loadStore()).puzzles[exercise.id].best);
  assert.equal(good.in_your_game.played, "Nf6");
});

test("endgame drills are added once and can be trained on their own", async () => {
  const r = await study.addDrills();
  assert.ok(r.added >= 7);
  assert.equal((await study.addDrills()).added, 0);
  assert.match((await ex.nextExercise({ tag: "drill" })).exercise.id, /^drill-/);
});

test("progress: reviews of the main time control in order, rating and training", async () => {
  for (let i = 0; i < 4; i++) writeFileSync(path.join(data, "analysis", `chesscom-o${i}.json`), JSON.stringify({ ...analysisWithBlunder(), id: `o${i}`, date: "2025-11-24", color: "black" }));
  const p = await study.progress();
  assert.equal(p.time_class, "rapid");
  assert.equal(p.reviewed, 4);
  assert.equal(p.series.enough, false); // one short batch says nothing yet
  assert.deepEqual(p.rating, [{ date: "2025-11-24", rating: 1000 }]);
  assert.equal(p.stats.attempts, 1);
});
