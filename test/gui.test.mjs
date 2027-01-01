// The local GUI as someone who has just cloned the project meets it: no config, no Stockfish installed.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine.mjs";
import { replyDrill } from "../scripts/train-gui/report.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(path.join(os.tmpdir(), "chess-coach-gui-"));
const port = 18123;
const env = { ...process.env, PORT: String(port), CHESS_COACH_DATA: dir, CHESS_COACH_CONFIG: path.join(dir, "config.json") };
delete env.CHESSCOM_USER;
delete env.LICHESS_USER;
const server = spawn(process.execPath, [path.join(ROOT, "scripts/train-gui.mjs")], { env, stdio: ["ignore", "pipe", "inherit"] });
const ready = new Promise((resolve) => server.stdout.once("data", resolve));
after(() => { server.kill(); rmSync(dir, { recursive: true, force: true }); });

const post = async (name, body = {}) =>
  (await fetch(`http://localhost:${port}/api/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();

test("gui: without an account every page leads to the setup", async () => {
  await ready;
  for (const page of ["/", "/analiz", "/calis", "/gelisim", "/bitir"]) {
    const r = await fetch(`http://localhost:${port}${page}`, { redirect: "manual" });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/kurulum");
  }
  for (const f of ["/kurulum", "/kurulum.js", "/kurulum.css", "/sayfa.css", "/calis.js", "/gelisim.js", "/bitir.js", "/finish.js"]) assert.equal((await fetch(`http://localhost:${port}${f}`)).status, 200);
  assert.deepEqual(await post("account"), { chesscom: null, lichess: null });
});

test("gui: an empty or malformed username is refused before anything is fetched or saved", async () => {
  await ready;
  assert.match((await post("connect", {})).error, /kullanıcı adı/);
  assert.match((await post("connect", { chesscom: "../x" })).error, /geçerli/);
  assert.equal(existsSync(env.CHESS_COACH_CONFIG), false);
});

test("gui: a finished exercise is remembered with its variations and can be updated", { timeout: 60000 }, async () => {
  await ready;
  const fen = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";
  const r = await post("explore", { fen, sans: ["Kf1"] });
  assert.ok(r.lines.length >= 2 && r.lines.every((l) => l.san[0] === "Kf1" && l.san.length > 1));
  assert.deepEqual((await post("explore", { fen, sans: ["Ra8"] })).lines, [{ mate: 1, san: ["Ra8#"] }]);
  assert.match((await post("explore", { fen, sans: ["Ra9"] })).error, /Invalid move/);
  const entry = { t: "2026-01-01T00:00:00.000Z", ok: true, lines: [] };
  await post("remember", { entry, account: "" });
  await post("remember", { entry: { ...entry, ok: false }, account: "" });
  assert.deepEqual((await post("history")).entries, [{ ...entry, ok: false }]);
  assert.match((await post("remember", { entry, account: "accounts/other" })).error, /Hesap değişti/);
});

test("gui: requests for another host name are refused", async () => {
  await ready;
  const status = await new Promise((resolve, reject) => http.get({ port, host: "127.0.0.1", path: "/kurulum", headers: { Host: "example.com" } }, (r) => { r.resume(); resolve(r.statusCode); }).on("error", reject));
  assert.equal(status, 403);
});

test("engine: the bundled Stockfish works when none is installed", { timeout: 60000 }, async () => {
  const e = new Engine(path.join(ROOT, "web/vendor/stockfish/stockfish-19-lite-single.js"));
  try {
    const r = await e.analyse("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", 8);
    assert.equal(r.best, "a1a8");
    assert.equal(r.mate, 1);
  } finally { e.quit(); }
});

test("report: a mistake becomes a find-the-reply exercise only when the reply forces something", () => {
  const m = { ply: 1, move_no: "1.", side: "me", class: "blunder", fen: "4r1k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", played: "Ra1", win_before: 60, win_after: 50, opp_best_reply: "Re1+", time_spent: 0.8, phase: "endgame" };
  const a = { id: "x", source: "lichess", moves: [m] }, d = replyDrill(a, m);
  assert.equal(d.id, "reply-lichess-x-1");
  assert.equal(d.turn, "b");
  assert.equal(d.best, "Re1+");
  assert.equal(d.best_win_pct, 50);
  assert.deepEqual(d.after, { played: "Ra1", seconds: 0.8, color: "w" });
  assert.equal(replyDrill(a, { ...m, opp_best_reply: "h6" }), null);
});

test("report: works without any game or exercise", async () => {
  await ready;
  assert.equal((await post("report")).error !== undefined, true); // no account connected yet
  assert.deepEqual((await post("reports")).reports, []);
});
