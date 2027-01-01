// Playing a won position to the end against the engine: basic endings and own leads that were thrown away.
import { Chess } from "chess.js";
import { Board } from "/board.js";
import { $, sleep, esc, san, sound, soundButton, api, playerStrip, accountMenu } from "/common.js";
import { winPct } from "/explain.js";
import { ENDINGS, GOAL, verdict } from "/finish.js";

const WHY = {
  mate: "Mat! Konumu sonuna kadar götürdün.",
  held: `${GOAL} hamle boyunca üstünlüğü korudun. Oyunda burada bırakmıştın.`,
  mated: "Mat oldun.",
  stalemate: "Pat: rakibin oynayacak hamlesi yok ve şah altında değil. Her sakin hamleden önce sor: rakip şahın gidecek karesi var mı?",
  material: "Mat edecek malzeme kalmadı.",
  repetition: "Aynı konum üç kez oluştu, oyun berabere. Öndeyken tekrar etme, yeni bir plan seç.",
  fifty: "50 hamle boyunca alış ya da piyon hamlesi olmadı, oyun berabere.",
  slipped: "Bu hamleyle üstünlük gitti.",
};

let task = null, line, me, token = 0, played = 0, own = [];
const board = new Board($("board"), { onMove: (m) => onMove(m), onSound: sound });
const say = (...xs) => { $("bubble").innerHTML = xs.filter(Boolean).map((x) => `<p>${x}</p>`).join(""); };
const status = (cls, text) => { $("status").className = `status ${cls}`; $("status").textContent = text; };
const actions = (...xs) => $("actions").replaceChildren(...xs.map(([label, run, cls = ""]) => Object.assign(document.createElement("button"), { className: `btn ${cls}`, textContent: label, onclick: run })));
const other = (c) => (c === "w" ? "b" : "w");

function players() {
  const bottom = board.flipped ? "b" : "w", strip = (c) => playerStrip(board.chess, c, c === me ? "Sen" : "Stockfish");
  $("me").innerHTML = strip(bottom); $("opp").innerHTML = strip(other(bottom));
}
function show(last) { board.set(line.fen(), { last, orientation: me === "w" ? "white" : "black" }); players(); }

function list() {
  const item = (t, k, i) => `<button class="item${t === task ? " on" : ""}" data-${k}="${i}">${esc(t.title)}<small>${esc(t.sub ?? "Mat edene kadar")}</small></button>`;
  $("list").innerHTML = `<h3>Temel oyun sonları</h3>${ENDINGS.map((t, i) => item(t, "end", i)).join("")}<h3>Öndeyken bıraktığın konumlar</h3>${own.map((t, i) => item(t, "own", i)).join("") || '<p class="note">İncelenen oyunlarında böyle bir konum yok.</p>'}`;
}
$("list").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) start(b.dataset.end != null ? ENDINGS[b.dataset.end] : own[b.dataset.own]);
};

function start(t) {
  token++; task = t; line = new Chess(t.fen); me = line.turn(); played = 0;
  show(null); list();
  say(`<b>${esc(t.title)}</b>`, t.goal ? `Burada kazanıyordun. Üstünlüğünü Stockfish'e karşı ${GOAL} hamle koru ya da mat et.` : "Kazanılmış konum. Stockfish savunuyor: mat et.", t.tip && esc(t.tip));
  turn();
}
function turn() {
  status("", `Sıra sende${task.goal ? ` · ${played} / ${GOAL} hamle` : played ? ` · ${played} hamle` : ""}`);
  board.lock(false);
  actions(...(played ? [["Geri al", undo]] : []), ["Baştan", () => start(task)]);
}
function undo() {
  token++;
  if (line.turn() === me) line.undo(); // the engine's reply
  line.undo();
  played--;
  show(line.history({ verbose: true }).at(-1) ?? null);
  say("Bir daha düşün: rakibin hangi şahı, alışı ya da tehdidi var?");
  turn();
}

async function onMove(m) {
  const mine = ++token, at = m.to;
  line.move(m.san); played++;
  board.lock(true); players(); actions(); status("", "Stockfish düşünüyor…");
  try {
    let chance = 100, reply = null;
    if (!line.isGameOver()) {
      const q = await api("quick", { fen: line.fen() });
      if (mine !== token) return;
      const white = q.mate != null ? (q.mate > 0 ? 100 : 0) : winPct(q.cp);
      chance = me === "w" ? white : 100 - white;
      reply = q.san[0];
    }
    let v = verdict(line, { me, chance, played, goal: task.goal });
    if (v.state === "play") {
      await sleep(250);
      if (mine !== token) return;
      const r = line.move(reply);
      board.play(reply); players();
      v = verdict(line, { me, chance, played });
      if (v.state === "play") { say(`Stockfish ${san(r.san, r.color)} oynadı. Kazanma şansın %${Math.round(chance)}.`); return turn(); }
    }
    finish(v, at);
  } catch (e) {
    if (mine !== token) return;
    status("bad", "Bir sorun var"); say(esc(e.message)); actions(["Hamleyi geri al", undo, "main"]);
  }
}

function finish(v, at) {
  const won = v.state === "won";
  board.lock(true);
  board.setBadge(at, won ? "best" : "bad");
  sound(won ? "good" : "bad");
  status(won ? "good" : "bad", won ? "Bitirdin!" : v.why === "slipped" ? "Üstünlük gitti" : v.why === "mated" ? "Kaybettin" : "Berabere");
  say(WHY[v.why], won && `${played} hamlede.`);
  if (won) { const all = [...ENDINGS, ...own], next = all[(all.indexOf(task) + 1) % all.length]; return actions(["Sıradaki konum", () => start(next), "main"], ["Tekrar oyna", () => start(task)]); }
  actions(["Son hamlemi geri al", undo, "main"], ["En iyisi neydi?", best], ["Baştan", () => start(task)]);
}
async function best() {
  const mine = ++token;
  if (line.turn() === me) line.undo();
  const bad = line.undo();
  played--;
  show(null);
  board.lock(true);
  actions();
  try {
    const q = await api("quick", { fen: line.fen() });
    if (mine !== token) return;
    const m = new Chess(line.fen()).move(q.san[0]);
    board.addArrow(m.from, m.to, "good");
    say(`${san(bad.san, me)} yerine ${san(m.san, me)} üstünlüğü koruyordu.`);
  } catch (e) { say(esc(e.message)); }
  status("", "Sıra sende");
  board.locked = false; board.root.classList.remove("locked"); // keeps the arrow
  actions(["Baştan", () => start(task)]);
}

soundButton($("sound"));
accountMenu($("acct")).catch(() => {});
start(ENDINGS[0]);
try {
  const { mistakes } = await api("profile");
  own = mistakes.filter((m) => m.before >= 80).slice(0, 15).map((m) => ({ title: `${m.opponent ?? "Rakip"}, ${parseInt(m.move_no)}. hamle`, sub: `${m.date} · şansın %${m.before} idi`, fen: m.fen, goal: GOAL }));
  list();
} catch {} // the basic endings work without it
