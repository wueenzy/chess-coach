// Configuration: environment variables > config.json > defaults.
// Nothing personal is hard-coded.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_FILE = process.env.CHESS_COACH_CONFIG || path.join(ROOT, "config.json");
export const PLATFORMS = ["chesscom", "lichess"];

function readConfigFile() {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
  } catch (e) {
    throw new Error(`invalid config file ${CONFIG_FILE}: ${e.message}`);
  }
}

const PLACEHOLDER = /^your-/;
const clean = (v) => (v && !PLACEHOLDER.test(v) ? v : null);
// Folder of an added account, relative to the data folder (see accounts.mjs).
export const ACCOUNT_FOLDER = /^accounts\/[\w+-]+$/;
const resolveDir = (p) => (path.isAbsolute(p) ? p : path.join(ROOT, p));

export const config = {};

// Reads the file again, so that an account switched in the GUI also reaches a running MCP server.
export function reloadConfig() {
  const file = readConfigFile();
  const baseDir = resolveDir(process.env.CHESS_COACH_DATA || file.data_dir || "data");
  const accountFolder = ACCOUNT_FOLDER.test(file.account_folder) ? file.account_folder : "";
  return Object.assign(config, {
    usernames: {
      chesscom: clean(process.env.CHESSCOM_USER || file.chesscom_username),
      lichess: clean(process.env.LICHESS_USER || file.lichess_username),
    },
    baseDir, accountFolder,
    dataDir: path.join(baseDir, accountFolder),
    stockfishPath: process.env.STOCKFISH_PATH || file.stockfish_path || null,
    depth: {
      game: Number(file.analysis_depth?.single_game ?? 12),
      batch: Number(file.analysis_depth?.batch ?? 11),
    },
  });
}
reloadConfig();

// Accounts to work on: an explicit (username, platform) pair, else every configured account
// (optionally narrowed to one platform).
export function resolveAccounts({ username, platform } = {}) {
  if (platform && !PLATFORMS.includes(platform)) throw new Error(`unknown platform "${platform}" (use ${PLATFORMS.join(" or ")})`);
  if (username) return [{ platform: platform || "chesscom", username }];
  const accounts = PLATFORMS
    .filter((p) => config.usernames[p] && (!platform || p === platform))
    .map((p) => ({ platform: p, username: config.usernames[p] }));
  if (!accounts.length) {
    throw new Error(
      platform
        ? `no ${platform} username configured: set "${platform === "chesscom" ? "chesscom_username" : "lichess_username"}" in config.json or pass "username"`
        : "no username configured: copy config.example.json to config.json and fill in chesscom_username and/or lichess_username, or pass \"username\"");
  }
  return accounts;
}
