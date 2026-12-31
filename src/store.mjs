// Persistence of the training store in data/training.json (Node server only).
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { emptyStore, STORE_VERSION } from "./core/training.mjs";

const storeFile = () => path.join(config.dataDir, "training.json");

// A store goes back to the file it came from, even if the active account changed in between.
const origin = new WeakMap();

export async function loadStore() {
  const file = storeFile();
  let store = emptyStore();
  try {
    const s = JSON.parse(await fs.readFile(file, "utf8"));
    if (s.version === STORE_VERSION) store = s;
  } catch {}
  origin.set(store, file);
  return store;
}

export async function saveStore(store) {
  const file = origin.get(store) ?? storeFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file + ".tmp", JSON.stringify(store));
  await fs.rename(file + ".tmp", file); // atomic
}
