import test from "node:test";
import assert from "node:assert/strict";
import { hanging, describePosition, describeMove, errorKind, lineResult } from "../scripts/train-gui/explain.js";

const keys = (fen, me) => describePosition(fen, me).flatMap((s) => s.items.map((i) => i.key));

test("explain: a knight fork and the pieces it wins", () => {
  const fen = "6k1/6pp/B7/2n5/4Q3/8/6PP/4K3 w - - 0 1";
  assert.deepEqual(hanging(fen, "w").map((p) => p.square).sort(), ["a6", "e4"]);
  assert.ok(keys(fen, "w").includes("fork-b-c5"));
});

test("explain: a discovered attack waiting behind a bishop", () => {
  assert.ok(keys("7k/6pp/qbQ5/8/8/8/6PP/7K w - - 0 1", "w").includes("disc-a6-c6"));
});

test("explain: a protected piece attacked by an equal one is not hanging", () => {
  assert.deepEqual(hanging("4k3/8/3p4/4n3/8/5N2/8/4K3 w - - 0 1", "b"), []);
});

test("explain: a pinned defender does not defend", () => {
  // The d7 knight protects e5 but is pinned to the king by the b5 bishop.
  assert.equal(hanging("4k3/3n4/8/1B2p3/8/5N2/8/4K3 w - - 0 1", "b").some((p) => p.square === "e5"), true);
});

test("explain: ignoring an attacked piece is told apart from hanging a new one", () => {
  assert.equal(errorKind("6k1/6pp/B7/2n5/Q7/8/6PP/4K3 w - - 0 1", "Bb7", "Nxa4", "Qa3"), "ignored");
  assert.equal(errorKind("6k1/6pp/8/5b2/8/2Q5/6PP/6K1 w - - 0 1", "Qc2", "Bxc2", "Qd4"), "hung");
});

test("explain: pawn structure", () => {
  const k = keys("4k3/p7/8/3P4/8/2P5/2P5/4K3 w - - 0 1", "w");
  assert.ok(k.includes("dbl-w-2"));
  assert.ok(k.some((x) => x.startsWith("passed-w") && x.includes("d5")));
});

test("explain: a line cut in the middle of an exchange is read at its last quiet point", () => {
  const fen = "3rk3/8/8/3p4/8/8/8/3RK3 w - - 0 1";
  assert.equal(lineResult(fen, ["Rxd5"], "w").gain, null);
  assert.equal(lineResult(fen, ["Rxd5", "Rxd5"], "w").gain, -4);
});

test("explain: move facts", () => {
  assert.deepEqual(describeMove("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "Ra8#", "w"), ["mat eder"]);
  assert.match(describeMove("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "Nf3", "w").join(), /e5'teki piyonuna baskı yapar.*geliştirir/);
});
