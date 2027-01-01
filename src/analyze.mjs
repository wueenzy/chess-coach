// Node-side game review: runs the shared review logic with the local Stockfish and caches it on disk.
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";
import { ANALYSIS_VERSION, reviewGame } from "./core/review.mjs";

export * from "./core/review.mjs";

// Is this game seen from the side of the configured player? Other players can be reviewed too, but their
// mistakes must not end up among the player's own.
export function isOwn(game) {
  const { chesscom, lichess } = config.usernames;
  if (!game.me || (!chesscom && !lichess)) return true;
  return config.usernames[game.source || "chesscom"]?.toLowerCase() === game.me.toLowerCase();
}

const cacheFile = (game) => path.join(config.dataDir, "analysis", ...(isOwn(game) ? [] : ["others", game.me.toLowerCase().replace(/[^\w-]/g, "_")]), `${game.source || "chesscom"}-${game.id}.json`);

export async function analyzeGame(game, depth = config.depth.game) {
  const file = cacheFile(game);
  try {
    const cached = JSON.parse(await fs.readFile(file, "utf8"));
    if (cached.version === ANALYSIS_VERSION && cached.depth >= depth && cached.color === game.color) return cached;
  } catch {}

  const eng = engine();
  const out = await reviewGame(game, (fen, d) => eng.analyse(fen, d), depth);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(out));
  return out;
}
