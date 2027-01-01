// Persistence on disk (Node only). The training history cannot be downloaded again, so it is never silently lost:
// writes are atomic, the previous version and one copy per day are kept, a damaged file is set aside and restored,
// and a lock file keeps the GUI and the MCP server from overwriting each other's changes.
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { emptyStore, STORE_VERSION } from "./core/training.mjs";

const DAILY_COPIES = 14;
const LOCK_STALE_MS = 30_000, LOCK_WAIT_MS = 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Windows refuses to replace or delete a file for the moment another program has it open.
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);
async function patiently(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (!BUSY.has(e.code) || i >= 20) throw e; }
    await sleep(10 + i * 5);
  }
}

const parse = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
const readText = (file) => patiently(() => fs.readFile(file, "utf8")).catch((e) => { if (e.code === "ENOENT") return null; throw e; });
const copiesOf = (file) => ({ dir: path.join(path.dirname(file), "backups"), name: path.basename(file, ".json") });
const setAside = (file) => patiently(() => fs.rename(file, file.replace(/\.json$/, `.damaged-${Date.now()}.json`)));

async function replace(file, text) {
  await fs.writeFile(file + ".tmp", text);
  await patiently(() => fs.rename(file + ".tmp", file)); // atomic
}

async function dailyCopies(file) {
  const { dir, name } = copiesOf(file);
  const all = await fs.readdir(dir).catch(() => []);
  return all.filter((f) => f.startsWith(name + "-") && /\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse().map((f) => path.join(dir, f));
}

// The content of a JSON file, or null when there is none. A damaged file is restored from its latest good copy.
export async function readJson(file) {
  const text = await readText(file);
  if (text == null) return null;
  const data = parse(text);
  if (data !== undefined) return data;
  await setAside(file);
  for (const copy of [file + ".bak", ...(await dailyCopies(file))]) {
    const old = await readText(copy), good = old == null ? undefined : parse(old);
    if (good === undefined) continue;
    await replace(file, old);
    console.error(`${path.basename(file)} was damaged and has been restored from ${path.basename(copy)}.`);
    return good;
  }
  console.error(`${path.basename(file)} is damaged and has no copy; it was set aside.`);
  return null;
}

export async function writeJson(file, data, { daily = false } = {}) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const old = await readText(file);
  if (old != null && parse(old) === undefined) await setAside(file);
  else if (old != null) await replace(file + ".bak", old);
  const text = JSON.stringify(data);
  await replace(file, text);
  if (daily) {
    const { dir, name } = copiesOf(file);
    await fs.mkdir(dir, { recursive: true });
    const today = path.join(dir, `${name}-${new Date().toISOString().slice(0, 10)}.json`);
    await fs.writeFile(today, old != null && parse(old) !== undefined ? old : text, { flag: "wx" }).catch((e) => { if (e.code !== "EEXIST") throw e; });
    for (const f of (await dailyCopies(file)).slice(DAILY_COPIES)) await fs.rm(f, { force: true });
  }
  return { ok: true };
}

async function lock(file) {
  const name = file + ".lock", start = Date.now();
  await fs.mkdir(path.dirname(file), { recursive: true });
  for (;;) {
    try { await (await fs.open(name, "wx")).close(); break; } catch (e) { if (e.code !== "EEXIST" && !BUSY.has(e.code)) throw e; }
    const held = await fs.stat(name).catch(() => null);
    if (held && Date.now() - held.mtimeMs > LOCK_STALE_MS) { await fs.rm(name, { force: true }).catch(() => {}); continue; } // its owner was killed
    if (Date.now() - start > LOCK_WAIT_MS) throw new Error("the training file is in use by another program; try again in a minute");
    await sleep(10 + Math.random() * 25);
  }
  const alive = setInterval(() => fs.utimes(name, new Date(), new Date()).catch(() => {}), 5000);
  alive.unref();
  return () => { clearInterval(alive); return patiently(() => fs.rm(name, { force: true })); };
}

// ---- the training store, data/training.json
export const storeFile = () => path.join(config.dataDir, "training.json");

// A store goes back to the file it came from, even if the active account changed in between.
const origin = new WeakMap();

export async function loadStore(file = storeFile()) {
  const store = (await readJson(file)) ?? emptyStore();
  if (store.version !== STORE_VERSION) throw new Error(`training.json has version ${store.version}, this program reads version ${STORE_VERSION}`);
  origin.set(store, file);
  return store;
}

export const saveStore = (store) => writeJson(origin.get(store) ?? storeFile(), store, { daily: true });

// Loads, changes and saves the store as one step. Do slow work (downloads, reviews) before calling it, and take
// storeFile() before that work, so the result goes to the account it was started for.
export async function updateStore(change, file = storeFile()) {
  const unlock = await lock(file);
  try {
    const store = await loadStore(file), before = JSON.stringify(store);
    const result = await change(store);
    if (JSON.stringify(store) !== before) await saveStore(store);
    return result;
  } finally { await unlock(); }
}
