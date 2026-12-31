// Minimal UCI wrapper around a local Stockfish binary: one long-lived process, queued requests.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.mjs";
import { parseSearchResult, isScoreLine } from "./core/uci.mjs";

const CANDIDATES = [config.stockfishPath, "/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish", "/usr/games/stockfish", "/usr/bin/stockfish"].filter(Boolean);

// The WebAssembly build shipped with the website also runs in Node: slower, but nothing to install.
const BUNDLED = path.join(ROOT, "web/vendor/stockfish/stockfish-19-lite-single.js");

// Path to Stockfish: configured or usual places, then the PATH, then the bundled build.
export function stockfishBinary() {
  const onPath = (process.env.PATH ?? "").split(path.delimiter).map((d) => path.join(d, process.platform === "win32" ? "stockfish.exe" : "stockfish"));
  return [...CANDIDATES, ...onPath].find((p) => existsSync(p)) || BUNDLED;
}

export const spawnStockfish = (bin = stockfishBinary()) =>
  spawn(...(bin.endsWith(".js") ? [process.execPath, [bin]] : [bin, []]), { stdio: ["pipe", "pipe", "ignore"] });

const INSTALL_HINT = "Install it (macOS: brew install stockfish, Debian/Ubuntu: sudo apt install stockfish) or set stockfish_path in config.json.";

export class Engine {
  constructor(bin = stockfishBinary()) {
    this.buf = "";
    this.listeners = [];
    this.queue = Promise.resolve();
    this.proc = spawnStockfish(bin);
    this.proc.stdin.on("error", () => {}); // avoid an EPIPE crash when the binary is missing
    this.proc.on("error", (e) => this.fail(new Error(`cannot start Stockfish (${e.message}). ${INSTALL_HINT}`)));
    this.proc.on("exit", (code) => { if (!this.quitting) this.fail(new Error(`Stockfish exited unexpectedly (code ${code}).`)); });
    this.proc.stdout.on("data", (d) => {
      this.buf += d.toString();
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        for (const l of [...this.listeners]) l(line);
      }
    });
    this.send("uci");
    this.send("setoption name Threads value 2");
    this.send("setoption name Hash value 64");
  }

  fail(err) {
    if (this.failed) return;
    this.failed = err;
    for (const l of [...this.listeners]) l(err);
  }

  send(cmd) { this.proc.stdin.write(cmd + "\n"); }

  off(l) { this.listeners = this.listeners.filter((x) => x !== l); }

  waitFor(pred) {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      const l = (line) => {
        if (line instanceof Error) { this.off(l); return reject(line); }
        if (pred(line)) { this.off(l); resolve(line); }
      };
      this.listeners.push(l);
    });
  }

  // Evaluates a position. Returns { cp, mate, best, pv } from White's point of view.
  analyse(fen, depth = 14) {
    const run = async () => {
      let last = null;
      const collect = (line) => { if (isScoreLine(line)) last = line; };
      this.listeners.push(collect);
      try {
        this.send("isready");
        await this.waitFor((l) => l === "readyok");
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
        const bm = await this.waitFor((l) => l.startsWith("bestmove"));
        return parseSearchResult(fen, last, bm);
      } finally {
        this.off(collect);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  quit() {
    this.quitting = true;
    try { this.send("quit"); } catch {}
  }
}

let shared = null;
export function engine() {
  if (!shared || shared.failed) shared = new Engine();
  return shared;
}

export function shutdownEngine() {
  if (shared) { shared.quit(); shared = null; }
}
