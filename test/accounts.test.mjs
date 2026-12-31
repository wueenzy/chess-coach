// Several accounts: separate data folders, switching and deleting. Nothing is downloaded.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(os.tmpdir(), "chess-coach-acc-"));
const data = path.join(dir, "data"), file = path.join(dir, "config.json");
process.env.CHESS_COACH_CONFIG = file;
delete process.env.CHESS_COACH_DATA; delete process.env.CHESSCOM_USER; delete process.env.LICHESS_USER;
mkdirSync(data);
writeFileSync(file, JSON.stringify({ chesscom_username: "First", data_dir: data, stockfish_path: "/sf" }));
after(() => rmSync(dir, { recursive: true, force: true }));

const { config } = await import("../src/config.mjs");
const { listAccounts, prepareAccount, addAccount, switchAccount, removeAccount } = await import("../src/accounts.mjs");
const { loadStore, saveStore } = await import("../src/store.mjs");
const saved = () => JSON.parse(readFileSync(file, "utf8"));
const sync = async ({ platform, username }, to) => { mkdirSync(to, { recursive: true }); writeFileSync(path.join(to, `games-${platform}-${username.toLowerCase()}.json`), "{}"); };
const add = async (names) => addAccount(await prepareAccount(names, sync));

test("accounts: a config from before is the first account, and its data stays where it is", async () => {
  assert.deepEqual(listAccounts(), [{ folder: "", chesscom: "First", lichess: null }]);
  assert.equal(config.dataDir, data);
  await saveStore({ ...(await loadStore()), mark: "first" });
});

test("accounts: an added account gets its own folder and becomes active", async () => {
  await add({ chesscom: "Second", lichess: "sec-ond" });
  assert.equal(config.dataDir, path.join(data, "accounts", "chesscom-second+lichess-sec-ond"));
  assert.equal((await loadStore()).mark, undefined);
  assert.equal(saved().stockfish_path, "/sf");
  assert.equal(saved().chesscom_username, "Second");
  await assert.rejects(prepareAccount({ chesscom: "FIRST" }, sync), /zaten kayıtlı/);
  assert.equal(listAccounts().length, 2);
});

test("accounts: a failed download leaves nothing behind", async () => {
  await assert.rejects(prepareAccount({ chesscom: "ghost" }, async (a, to) => { await sync(a, to); throw new Error("not found"); }), /bulunamadı/);
  assert.equal(existsSync(path.join(data, "accounts", "chesscom-ghost")), false);
  assert.equal(listAccounts().length, 2);
});

test("accounts: a store loaded before a switch is saved back to its own account", async () => {
  const second = await loadStore();
  switchAccount("");
  await saveStore({ ...(await loadStore()) });
  second.mark = "second";
  await saveStore(second);
  assert.equal((await loadStore()).mark, "first");
  switchAccount("accounts/chesscom-second+lichess-sec-ond");
  assert.equal((await loadStore()).mark, "second");
  assert.throws(() => switchAccount("accounts/../.."), /bulunamadı/);
});

test("accounts: deleting the first account keeps the others and unrelated files", async () => {
  writeFileSync(path.join(data, "notes.txt"), "mine");
  await removeAccount("");
  assert.equal(existsSync(path.join(data, "training.json")), false);
  assert.equal(existsSync(path.join(data, "notes.txt")), true);
  assert.equal((await loadStore()).mark, "second");
  await add({ lichess: "third" });
  await removeAccount(config.accountFolder); // the active one: another takes over
  assert.equal(config.usernames.chesscom, "Second");
  await removeAccount(config.accountFolder);
  assert.deepEqual(listAccounts(), []);
  assert.equal(config.usernames.chesscom, null);
  await add({ chesscom: "Again" });
  assert.equal(config.dataDir, data);
});
