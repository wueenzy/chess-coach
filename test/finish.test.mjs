// "Finish it": a won position is played to the end against the engine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ENDINGS, GOAL, verdict } from "../scripts/train-gui/finish.js";
import { engine, shutdownEngine } from "../src/engine.mjs";
import { winChancesFor } from "../src/core/review.mjs";

after(shutdownEngine);
const after_ = (fen, ...sans) => { const c = new Chess(fen); for (const s of sans) c.move(s); return c; };

test("finish: mate wins, stalemate throws the win away", () => {
  const fen = "7k/8/5K2/8/8/8/8/6Q1 w - - 0 1";
  assert.deepEqual(verdict(after_(fen, "Qg7#"), { me: "w", chance: 100, played: 1 }), { state: "won", why: "mate" });
  assert.deepEqual(verdict(after_(fen, "Qg6"), { me: "w", chance: 50, played: 1 }), { state: "lost", why: "stalemate" });
});

test("finish: repeating the position or losing the advantage ends the attempt", () => {
  const c = new Chess("8/8/8/3k4/8/8/8/KQ6 w - - 0 1");
  for (const s of ["Qb2", "Kd6", "Qb1", "Kd5", "Qb2", "Kd6", "Qb1", "Kd5"]) c.move(s);
  assert.equal(verdict(c, { me: "w", chance: 99, played: 4 }).why, "repetition");
  const open = after_(undefined, "e4");
  assert.deepEqual(verdict(open, { me: "w", chance: 59, played: 1 }), { state: "lost", why: "slipped" });
  assert.equal(verdict(open, { me: "w", chance: 80, played: 1 }).state, "play");
});

test("finish: a middlegame lead is won by keeping it for the goal, an ending only by mate", () => {
  const c = after_(undefined, "e4");
  assert.deepEqual(verdict(c, { me: "w", chance: 85, played: GOAL, goal: GOAL }), { state: "won", why: "held" });
  assert.equal(verdict(c, { me: "w", chance: 65, played: GOAL, goal: GOAL }).state, "play");
  assert.equal(verdict(c, { me: "w", chance: 99, played: 40 }).state, "play");
});

test("finish: every ending on offer is really won for the side to move", { timeout: 60000 }, async () => {
  for (const e of ENDINGS) {
    const c = new Chess(e.fen);
    assert.ok(winChancesFor(await engine().analyse(c.fen(), 14), c.fen(), c.turn()) >= 75, e.id);
  }
});
