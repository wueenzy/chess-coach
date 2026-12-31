// Saved accounts, each with its own data folder so that games, reviews and training never mix.
// config.json keeps the active one in chesscom_username / lichess_username / account_folder, which is all the
// other tools read, and every known one in "accounts". The first account lives in the data folder itself.
import fs from "node:fs/promises";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import path from "node:path";
import { config, reloadConfig, CONFIG_FILE, ACCOUNT_FOLDER } from "./config.mjs";
import { syncAccount } from "./games.mjs";

const OWN_FILES = /^(games-.*\.json|training\.json|gui-.*\.jsonl?|analysis)$/;
const readConfig = () => (existsSync(CONFIG_FILE) ? JSON.parse(readFileSync(CONFIG_FILE, "utf8")) : {});
const same = (a, b) => ["chesscom", "lichess"].every((p) => (a[p] ?? "").toLowerCase() === (b[p] ?? "").toLowerCase());
const folderPath = (folder) => path.join(config.baseDir, folder);
const current = () => ({ folder: config.accountFolder, ...config.usernames });

export function listAccounts() {
  const saved = (readConfig().accounts ?? []).filter((a) => a.folder === "" || ACCOUNT_FOLDER.test(a.folder));
  const { chesscom, lichess } = config.usernames;
  if (!chesscom && !lichess) return saved;
  // The active names win over the list: they may have been edited by hand.
  const i = saved.findIndex((a) => a.folder === config.accountFolder);
  return i < 0 ? [current(), ...saved] : saved.with(i, current());
}

function write(accounts, active) {
  const { account_folder, ...file } = readConfig();
  const next = { ...file, chesscom_username: active?.chesscom ?? null, lichess_username: active?.lichess ?? null, ...(active?.folder ? { account_folder: active.folder } : {}), accounts };
  writeFileSync(CONFIG_FILE + ".tmp", JSON.stringify(next, null, 2) + "\n");
  renameSync(CONFIG_FILE + ".tmp", CONFIG_FILE);
  reloadConfig();
}

const editable = () => {
  if (process.env.CHESSCOM_USER || process.env.LICHESS_USER) throw new Error("Hesap CHESSCOM_USER / LICHESS_USER ortam değişkeniyle ayarlanmış; buradan değiştirilemez.");
};

// Checks the names and downloads their games into a new folder. Nothing is saved in the config yet.
export async function prepareAccount({ chesscom, lichess } = {}, sync = syncAccount) {
  editable();
  const names = Object.fromEntries(Object.entries({ chesscom, lichess }).map(([k, v]) => [k, String(v ?? "").trim() || null]));
  if (!names.chesscom && !names.lichess) throw new Error("En az bir kullanıcı adı yaz.");
  for (const u of Object.values(names)) if (u && !/^[\w-]{2,30}$/.test(u)) throw new Error(`"${u}" geçerli bir kullanıcı adı değil.`);
  const known = listAccounts();
  if (known.some((a) => same(a, names))) throw new Error("Bu hesap zaten kayıtlı. Hesap menüsünden ona geçebilirsin.");
  const folder = known.length ? "accounts/" + Object.entries(names).filter(([, u]) => u).map(([p, u]) => `${p}-${u.toLowerCase()}`).join("+") : "";
  for (const [platform, username] of Object.entries(names)) {
    if (!username) continue;
    try { await sync({ platform, username }, folderPath(folder)); } catch (e) {
      if (folder) await fs.rm(folderPath(folder), { recursive: true, force: true });
      throw new Error(/not found/.test(e.message) ? `${platform === "lichess" ? "Lichess" : "chess.com"} üzerinde "${username}" adlı oyuncu bulunamadı.` : `Oyunlar alınamadı: ${e.message}`);
    }
  }
  return { folder, ...names };
}

export function addAccount(account) {
  write([...listAccounts().filter((a) => a.folder !== account.folder), account], account);
}

const find = (folder) => {
  const a = listAccounts().find((x) => x.folder === folder);
  if (!a) throw new Error("Hesap bulunamadı.");
  return a;
};

export function switchAccount(folder) {
  editable();
  write(listAccounts(), find(folder));
}

// Forgets an account and deletes everything stored for it on this computer.
export async function removeAccount(folder) {
  editable();
  find(folder);
  const left = listAccounts().filter((a) => a.folder !== folder);
  write(left, folder === config.accountFolder ? left[0] : current());
  const dir = folderPath(folder);
  if (folder) return fs.rm(dir, { recursive: true, force: true });
  // The first account shares its folder with "accounts/": only its own files go.
  for (const f of await fs.readdir(dir).catch(() => [])) if (OWN_FILES.test(f)) await fs.rm(path.join(dir, f), { recursive: true, force: true });
}
