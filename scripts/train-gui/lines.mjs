// Live analysis: a dedicated Stockfish process that reports its best lines depth by depth
// and drops the current search as soon as another position is asked for.
import { Chess } from "chess.js";
import { Engine } from "../../src/engine.mjs";

export const uciLine = (fen, ucis) => {
  const c = new Chess(fen), out = [];
  for (const u of ucis) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return out;
};

let eng = null, stopCurrent = null, chain = Promise.resolve();

// onDepth({ depth, lines: [{ cp, mate, san }] }) with scores from White's point of view.
export function searchLines(fen, { depth = 20, count = 3 }, onDepth, signal) {
  stopCurrent?.();
  const job = chain.then(async () => {
    if (signal.aborted) return;
    if (!eng || eng.failed) {
      eng = new Engine();
      eng.send("setoption name Threads value 4");
      eng.send("setoption name Hash value 256");
    }
    const e = eng, sign = fen.split(" ")[1] === "w" ? 1 : -1;
    const want = Math.min(count, new Chess(fen).moves().length);
    let lines = [];
    const listen = (l) => {
      if (typeof l !== "string" || !l.startsWith("info") || !l.includes(" pv ") || /bound/.test(l)) return;
      const d = Number(l.match(/ depth (\d+)/)[1]), k = Number(l.match(/ multipv (\d+)/)?.[1] ?? 1), s = l.match(/score (cp|mate) (-?\d+)/);
      if (k === 1) lines = [];
      lines[k - 1] = { [s[1]]: sign * Number(s[2]), pv: l.split(" pv ")[1].split(" ").slice(0, 14) };
      if (k === want && d >= 8 && lines.filter(Boolean).length === want) onDepth({ depth: d, lines: lines.map(({ pv, ...x }) => ({ ...x, san: uciLine(fen, pv) })) });
    };
    e.send(`setoption name MultiPV value ${count}`);
    e.send("isready");
    await e.waitFor((l) => l === "readyok");
    if (signal.aborted) return;
    e.listeners.push(listen);
    const stop = () => e.send("stop");
    stopCurrent = stop;
    signal.addEventListener("abort", stop, { once: true });
    try {
      e.send(`position fen ${fen}`);
      e.send(`go depth ${depth}`);
      await e.waitFor((l) => l.startsWith("bestmove"));
    } finally {
      e.off(listen);
      signal.removeEventListener("abort", stop);
      if (stopCurrent === stop) stopCurrent = null;
    }
  });
  chain = job.catch(() => {});
  return job;
}
