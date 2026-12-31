// Analysis page: the player's games as a tree of variations, with live engine lines and a positional report.
import { Chess } from "chess.js";
import { Board } from "/board.js";
import { $, sleep, esc, san, sound, soundButton, api, playerStrip, TEMPO } from "/common.js";
import { describePosition, positionChanges, judgeMove, lineIdea, lineResult, winPct, classify, CLASS_TR } from "/explain.js";

const START = new Chess().fen(), DEPTH = 20;
const GLYPH = { blunder: "??", mistake: "?", inaccuracy: "?!" };
const RESULT = { win: ["G", "win"], loss: ["M", "loss"], draw: ["B", ""] };
const KINDS = {
  ignored: ["Saldırıdaki taşı unuttun", "Taşın zaten saldırı altındaydı, hamlen başka bir şeyle ilgiliydi."],
  hung: ["Rakibin alışını görmedin", "Hamlenden sonra rakip bir taş ya da piyon alıyor."],
  check: ["Rakibin şahını görmedin", "Cevap şahla geliyor ve arkasından bir şey kaybediyorsun."],
  missed: ["Kendi fırsatını kaçırdın", "Rakibin cevabı sakin; senin zorlayıcı bir hamlen vardı."],
  plan: ["Plan hatası", "Ortada alış ya da şah yok; konumu yanlış değerlendirdin."],
};

let game = null, root, node, me = "w", flipped = false;
let hidden = false; // "find it yourself" mode: engine lines stay covered until asked for
let task = null; // the node the player is asked to improve on
let profile = null, picked = null, search = null, focus = null, threat = null;
let engineOn = localStorage.getItem("engine") !== "off";
const evals = new Map(); // fen -> { depth, lines }

const board = new Board($("board"), { onMove: (m) => play(m.uci), onSound: sound });

// ---- tree
const make = (parent, m) => ({ parent, m, fen: m ? m.after : START, kids: [], main: false, r: null, reply: null });
function child(from, move) {
  const c = new Chess(from.fen);
  let m;
  try { m = typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) ? c.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] }) : c.move(move); } catch { return null; }
  const known = from.kids.find((k) => k.m.san === m.san);
  if (known) return known;
  const n = make(from, m);
  from.kids.push(n);
  return n;
}
const uci = (n) => n.m.from + n.m.to + (n.m.promotion ?? "");
const path = (n) => { const out = []; for (; n.parent; n = n.parent) out.unshift(n); return out; };
const mainline = () => { const out = [root]; while (out.at(-1).kids[0]?.main) out.push(out.at(-1).kids[0]); return out; };

function play(move) {
  const n = child(node, move);
  if (!n) return;
  save();
  show(n, { animate: false });
}
let saving;
function save() {
  if (!game) return;
  clearTimeout(saving);
  const id = game.id;
  saving = setTimeout(() => {
    const leaves = [];
    (function walk(n) { if (!n.main && !n.kids.length && n.parent) leaves.push(path(n).map(uci)); n.kids.forEach(walk); })(root);
    api("save", { id, lines: leaves }).catch(() => {});
  }, 600);
}

// ---- showing a position
function show(n, { animate = true, quiet = true } = {}) {
  const forward = n.parent === node;
  node = n; focus = null; threat = null;
  if (!quiet && forward && n.m) sound(/[+#]/.test(n.m.san) ? "check" : n.m.captured ? "capture" : "move");
  board.set(n.fen, { last: n.m, orientation: flipped ? "black" : "white", animate });
  board.lock(false);
  drawPlayers(); drawTree(); drawGraph(); drawCoach(); drawReport(); drawEngine();
  think();
  const hash = game ? `#game=${game.id}&ply=${path(node).filter((x) => x.main).length + 1}` : "";
  history.replaceState(null, "", location.pathname + hash);
}

function drawPlayers() {
  const bottom = flipped ? "b" : "w", top = flipped ? "w" : "b";
  const strip = (c) => playerStrip(board.chess, c, game ? (c === me ? game.me : game.opponent) : c === "w" ? "Beyaz" : "Siyah", game ? (c === me ? game.my_rating : game.opp_rating) : null);
  $("me").innerHTML = strip(bottom);
  $("opp").innerHTML = strip(top);
}

const moveNo = (n, force) => {
  const no = n.m.before.split(" ")[5];
  return n.m.color === "w" ? `<span class="no">${no}.</span>` : force ? `<span class="no">${no}…</span>` : "";
};
let ids = [];
function drawTree() {
  ids = [];
  const one = (n, force) => {
    ids.push(n);
    const cls = n.r?.cls ?? n.cls;
    return `${moveNo(n, force)}<button data-n="${ids.length - 1}" class="${cls ?? ""}${n === node ? " on" : ""}">${san(n.m.san, n.m.color)}${cls ? `<sup>${GLYPH[cls]}</sup>` : ""}</button>`;
  };
  const line = (from, force) => {
    let h = "";
    for (let n = from; n.kids.length; n = n.kids[0]) {
      const [first, ...rest] = n.kids;
      h += one(first, force);
      force = false;
      for (const v of rest) { h += `<span class="var">${one(v, true)}${line(v)}</span>`; force = true; }
    }
    return h;
  };
  // A line tried from the last game move is a variation too, not a continuation of the game.
  const tail = mainline().at(-1);
  const save = tail.kids;
  if (game) tail.kids = [];
  let h = line(root);
  tail.kids = save;
  if (game) for (const v of tail.kids) h += `<span class="var">${one(v, true)}${line(v)}</span>`;
  $("tree").innerHTML = h || `<span class="note">Tahtada bir hamle oyna; her denemen burada bir varyasyon olur.</span>`;
  const on = $("tree").querySelector(".on");
  if (on) { const t = $("tree"); const y = on.offsetTop - t.offsetTop; if (y < t.scrollTop + 20 || y > t.scrollTop + t.clientHeight - 40) t.scrollTop = y - t.clientHeight / 2; }
  const tools = [];
  if (node.m && !node.main && game) tools.push(["back", "Oyuna dön"]);
  if (node.m && !node.main) tools.push(["cut", "Varyasyonu sil"]);
  tools.push(["ask", "Koça sormak için kopyala"]);
  $("tree-tools").innerHTML = tools.map(([k, t]) => `<button class="mini" data-tool="${k}">${t}</button>`).join("");
}
$("tree").onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) show(ids[b.dataset.n], { quiet: false }); };
$("tree-tools").onclick = async (e) => {
  const b = e.target.closest("[data-tool]");
  if (!b) return;
  if (b.dataset.tool === "back") { let n = node; while (!n.main && n.parent) n = n.parent; return show(n); }
  if (b.dataset.tool === "cut") { let n = node; while (n.parent && !n.parent.main && n.parent.parent && n.parent.kids.length === 1) n = n.parent; const p = n.parent; p.kids.splice(p.kids.indexOf(n), 1); save(); return show(p); }
  const c = new Chess();
  for (const n of path(node)) c.move(n.m.san);
  const text = `Bu konumu açıkla.\n${game ? `Oyun: ${game.url}\nBen: ${me === "w" ? "beyaz" : "siyah"}\n` : ""}FEN: ${node.fen}\nHamleler: ${c.pgn().replace(/\[.*?\]\s*/g, "").trim()}`;
  try { await navigator.clipboard.writeText(text); b.textContent = "Kopyalandı, Claude'a yapıştır"; } catch { prompt("Kopyala:", text); }
};

function drawGraph() {
  const line = mainline().slice(1), ok = game?.review && line.length > 1;
  $("graph").toggleAttribute("hidden", !ok);
  if (!ok) return;
  const mine = line.map((n) => (n.m.color === me ? n.r.wa : 100 - n.r.wa));
  const x = (i) => ((i + 1) / line.length) * 300, y = (v) => 52 - v * 0.52;
  const at = path(node).filter((n) => n.main).length - 1;
  $("graph").innerHTML = `<path class="area" d="M0 52V${y(50)}${mine.map((v, i) => `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")}V52Z"/><path class="mid" d="M0 26H300"/>${line.map((n, i) => (n.m.color === me && /blunder|mistake/.test(n.r.cls) ? `<path class="err ${n.r.cls}" d="M${x(i)} ${y(mine[i])}h.01"/>` : "")).join("")}${at >= 0 ? `<path class="now" d="M${x(at)} 0V52"/>` : ""}`;
}
$("graph").onclick = (e) => {
  const b = $("graph").getBoundingClientRect(), line = mainline();
  show(line[Math.max(0, Math.min(line.length - 1, Math.round(((e.clientX - b.left) / b.width) * (line.length - 1))))]);
};

// ---- engine
const whiteWin = (l) => (l.mate != null ? (l.mate > 0 ? 100 : 0) : winPct(l.cp));
const score = (l) => (l.mate != null ? `M${Math.abs(l.mate)}` : `${l.cp > 0 ? "+" : ""}${(l.cp / 100).toFixed(1)}`);
const visible = () => engineOn && !hidden;
// Winning chances of `color` in a node, from the game's end, the live engine, or the game review.
function chances(n, color) {
  const c = new Chess(n.fen);
  if (c.isCheckmate()) return c.turn() === color ? 0 : 100;
  if (c.isDraw()) return 50;
  const e = evals.get(n.fen);
  if (!e) return null;
  const w = whiteWin(e.lines[0]);
  return color === "w" ? w : 100 - w;
}

async function think(depth = DEPTH) {
  search?.abort();
  const mineNow = (search = new AbortController()), at = node;
  const cached = evals.get(at.fen);
  if (!new Chess(at.fen).isGameOver() && !(cached?.depth >= depth)) {
    try {
      const res = await fetch("/api/lines", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fen: at.fen, depth }), signal: mineNow.signal });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let buf = ""; ;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const parts = buf.split("\n");
        buf = parts.pop();
        const last = parts.filter(Boolean).at(-1);
        if (!last || node !== at) continue;
        const x = JSON.parse(last);
        if (x.depth >= (evals.get(at.fen)?.depth ?? 0)) evals.set(at.fen, x);
        drawEngine();
        if (x.depth >= 14 && !at.judged) judgeLater(at);
      }
    } catch (e) { if (e.name !== "AbortError") $("depth").textContent = "Motora ulaşılamadı"; return; }
  }
  if (node === at) { drawEngine(); judgeLater(at); }
}

// Verdict on a move the player tried, once both sides of it are evaluated.
async function judgeLater(n) {
  if (!n.m || n.judged || (n.main && n.r)) return;
  n.judged = true;
  if (!evals.has(n.parent.fen)) {
    try { const q = await api("quick", { fen: n.parent.fen }); if (!evals.has(n.parent.fen)) evals.set(n.parent.fen, { depth: 14, lines: [q] }); } catch { n.judged = false; return; }
  }
  const before = chances(n.parent, n.m.color), after = chances(n, n.m.color);
  if (before == null || after == null) { n.judged = false; return; }
  // The engine's own first choice is never a mistake, whatever the depth difference says.
  const top = evals.get(n.parent.fen)?.lines[0]?.san[0] === n.m.san;
  n.before = before; n.after = top ? Math.max(after, before) : after;
  n.cls = classify(before - n.after);
  if (node === n) { drawCoach(); drawTree(); }
}

function drawEngine() {
  const e = evals.get(node.fen), c = new Chess(node.fen), over = c.isGameOver();
  $("engine-on").checked = visible();
  $("threat").disabled = over || c.inCheck();
  $("evalbar").toggleAttribute("hidden", !visible());
  $("depth").textContent = visible() && e ? `derinlik ${e.depth}` : hidden ? "kapalı: önce sen bul" : "";
  if (!threat) board.arrows = [];
  if (!visible()) { $("lines").innerHTML = ""; return board.draw(); }
  if (over) { $("lines").innerHTML = `<p class="note">${c.isCheckmate() ? "Mat." : "Beraberlik."}</p>`; return board.draw(); }
  if (!e) { $("lines").innerHTML = `<p class="note">Hesaplıyor…</p>`; return; }
  const w = whiteWin(e.lines[0]), bar = $("evalbar");
  bar.classList.toggle("flip", flipped);
  bar.children[0].style.height = `${w}%`;
  bar.children[1].textContent = score(e.lines[0]).replace(/[+-]/, "");
  $("lines").innerHTML = e.lines.map((l, k) => {
    const v = new Chess(node.fen);
    const pv = l.san.map((s, i) => { const no = v.fen().split(" ")[5], t = v.turn(); v.move(s); return `${t === "w" ? `<span class="no">${no}.</span>` : i === 0 ? `<span class="no">${no}…</span>` : ""}<button data-k="${k}" data-i="${i}">${san(s, t)}</button>`; }).join("");
    return `<div class="line"><span class="score ${whiteWin(l) < 50 ? "black" : ""}">${score(l)}</span><div class="pv">${pv}</div><p>${esc(lineIdea(node.fen, l.san, me))}</p></div>`;
  }).join("");
  if (!threat) e.lines.forEach((l, k) => { if (k === 0) { const m = new Chess(node.fen).move(l.san[0]); board.arrows.push({ from: m.from, to: m.to, cls: "good" }); } });
  board.draw();
}
// Clicking a move in an engine line plays the line up to it into the tree.
$("lines").onclick = (e) => {
  const b = e.target.closest("[data-k]");
  if (!b) return;
  let n = node;
  for (const s of evals.get(node.fen).lines[b.dataset.k].san.slice(0, Number(b.dataset.i) + 1)) n = child(n, s);
  save();
  show(n);
};
$("engine-on").onchange = (e) => {
  if (hidden) { hidden = false; engineOn = true; } else engineOn = e.target.checked;
  localStorage.setItem("engine", engineOn ? "on" : "off");
  drawEngine(); drawCoach();
};

// What the side that just moved would do if it could move again.
$("threat").onclick = async () => {
  const at = node, f = at.fen.split(" ");
  const mover = f[1] === "w" ? "b" : "w";
  f[1] = mover; f[3] = "-";
  $("threat").disabled = true;
  try {
    const now = chances(at, mover) ?? (await api("quick", { fen: at.fen }).then((q) => (mover === "w" ? whiteWin(q) : 100 - whiteWin(q))));
    const q = await api("quick", { fen: f.join(" ") });
    if (node !== at) return;
    const then = mover === "w" ? whiteWin(q) : 100 - whiteWin(q), m = new Chess(f.join(" ")).move(q.san[0]);
    threat = true;
    board.arrows = [{ from: m.from, to: m.to, cls: "bad" }];
    board.draw();
    const lead = mover === me ? `Sırayı bir daha alsan en iyisi ${san(q.san[0], mover)} olurdu.` : `Rakip bir hamle daha yapabilse ${san(q.san[0], mover)} oynardı.`;
    // A free move always helps; it is a threat only if it wins something concrete.
    const won = lineResult(f.join(" "), q.san, mover), real = won.mate === mover || (then - now >= 12 && (won.gain >= 1 || /[x+#]/.test(q.san[0])));
    bubble([lead, esc(lineIdea(f.join(" "), q.san, me)), real
      ? `<b>Gerçek bir tehdit:</b> ${mover === me ? "senin" : "rakibin"} şansı %${Math.round(now)} yerine %${Math.round(then)} olurdu. ${mover === me ? "Rakip bunu karşılamak zorunda." : "Hamlen buna cevap vermeli."}`
      : mover === me ? "Somut bir tehdidin yok; bu yalnızca konumunu iyileştirir." : "Somut bir tehdit yok: kendi planına devam edebilirsin."]);
  } catch { bubble(["Bu konumda tehdit hesaplanamıyor."]); }
  $("threat").disabled = false;
};

// ---- coach
function bubble(lines, buttons = []) {
  $("bubble").innerHTML = lines.filter(Boolean).map((l) => `<p>${l}</p>`).join("") + (buttons.length ? `<div class="row">${buttons.map(([k, t]) => `<button class="mini" data-do="${k}">${t}</button>`).join("")}</div>` : "");
}
const phrase = (p) => (typeof p === "string" ? esc(p) : `${p.before} ${san(p.san, p.color)}${esc(p.after)}`);

function drawCoach() {
  if (task === node && hidden) {
    const next = node.kids.find((k) => k.main), r = next.r;
    return bubble([`Burada ${san(next.m.san, me)} oynadın ve kazanma şansın %${Math.round(r.wb)} yerine %${Math.round(r.wa)} oldu${r.s != null ? ` (${Math.round(r.s)} saniyede)` : ""}.`, "Daha iyisini bul: tahtada istediğin hamleyi dene, her birinin neden iyi ya da kötü olduğunu söyleyeceğim.", "Önce sor: hangi taşlarım saldırı altında? Rakip ne tehdit ediyor?"], [["reply", "Oynadığım hamleye ne oldu?"], ["open", "Motoru aç"], ["nextm", "Sıradaki hata"]]);
  }
  if (!node.m) {
    if (!game) return bubble(["Serbest tahta: iki taraf için de istediğin hamleyi oyna.", "Oyunlarım ya da Hatalarım sekmesinden kendi oyunlarını açabilirsin."]);
    const r = game.review;
    return bubble([`${esc(game.opponent)} karşısında ${{ win: "kazandın", loss: "kaybettin", draw: "berabere kaldın" }[game.result]}. ${esc(game.opening ?? "")}`, r ? `Senin ${r.me.blunders} ağır hatan, ${r.me.mistakes} hatan var; rakibin ${r.opp.blunders} ve ${r.opp.mistakes}.` : "Oyun inceleniyor, birkaç saniye sürer…", r && "Hamleler arasında ok tuşlarıyla gez, istediğin yerde kendi hamleni dene."], r?.decisive ? [["decisive", "Oyunun döndüğü ana git"]] : []);
  }
  const n = node, prev = n.parent, r = n.main ? n.r : null;
  const wb = r?.wb ?? n.before, wa = r?.wa ?? n.after;
  if (wb == null) return bubble([`${san(n.m.san, n.m.color)}: ${n.main ? "oyun inceleniyor…" : "hesaplıyorum…"}`]);
  const reply = (r ? n.reply : evals.get(n.fen)?.lines[0]?.san) ?? [];
  const j = judgeMove({ fen: prev.fen, san: n.m.san, winBefore: wb, winAfter: wa, reply, me, seconds: r?.s });
  const lines = j.paras.map(phrase);
  if (j.cls) lines[0] = `<b class="${j.cls}">${lines[0]}</b>`;
  else if (!n.main && n.m.color === me) lines.push(`Sağlam bir hamle: şansın %${Math.round(wa)}.${prev === task && wa - (task.kids.find((k) => k.main)?.r?.wa ?? 0) >= 10 ? " Oyunda oynadığından çok daha iyi." : ""}`);
  const buttons = [];
  if (reply[0] && (j.cls || !n.main)) buttons.push(["line", n.m.color === me ? "Rakibin cevabını oynat" : "Cevabı oynat"]);
  if (j.cls && n.m.color === me) buttons.push(["better", n.main ? "Daha iyisini bul" : "Geri dön, tekrar dene"]);
  if (hidden) buttons.push(["open", "Motoru aç"]);
  if (task) buttons.push(["nextm", "Sıradaki hata"]);
  bubble(lines, buttons);
}

$("bubble").onclick = async (e) => {
  const what = e.target.closest("[data-do]")?.dataset.do;
  if (!what) return;
  if (what === "open") { hidden = false; engineOn = true; drawEngine(); drawCoach(); }
  if (what === "reply") show(node.kids.find((k) => k.main), { quiet: false });
  if (what === "decisive") show(mainline()[game.review.decisive], { quiet: false });
  if (what === "better") { if (node.main) { hidden = true; task = node.parent; } show(node.parent); }
  if (what === "nextm") nextMistake();
  if (what === "line") {
    // Plays the refutation a few plies deep so the point becomes visible.
    let n = node;
    const line = (n.main && n.r ? n.reply : evals.get(n.fen)?.lines[0]?.san) ?? [];
    for (const s of line.slice(0, 5)) {
      const next = child(n, s);
      if (!next || node !== n) break;
      n = next;
      show(n, { quiet: false });
      await sleep(950);
    }
    save();
  }
};

// ---- positional report
const fact = (x, i, cls = "") => `<button class="fact ${x.good === null ? "" : x.good ? "good" : "bad"} ${cls}" data-f="${i}">${esc(x.text)}${x.why && !cls ? `<small>${esc(x.why)}</small>` : ""}</button>`;
let facts = [];
function drawReport() {
  facts = [];
  const put = (x, cls) => fact(x, facts.push(x) - 1, cls);
  if (node.m) {
    const { fresh, gone } = positionChanges(node.parent.fen, node.fen, me);
    $("changes").innerHTML = fresh.length || gone.length ? `<h3>Son hamleyle değişen</h3>${fresh.slice(0, 4).map((x) => put(x, "new")).join("")}${gone.slice(0, 3).map((x) => put({ ...x, text: `Artık geçerli değil: ${x.text}`, good: x.good === null ? null : !x.good, squares: [] }, "gone")).join("")}` : "";
  } else $("changes").innerHTML = "";
  const sections = describePosition(node.fen, me), last = sections.pop();
  const ordered = last?.title === "Ne düşünmelisin" ? [last, ...sections] : [...sections, last];
  $("report").innerHTML = `<h2>Konumda neler oluyor</h2><p class="legend">Yeşil sana, kırmızı rakibe yarar. Üstüne gelince kareler tahtada yanar.</p>` + ordered.map((s) => `<h3>${s.title}</h3>${s.items.map((x) => put(x)).join("")}`).join("");
}
function light(i) {
  board.marks = {};
  const x = facts[i];
  if (x) for (const s of x.squares) board.marks[s] = x.good === null ? "hint" : x.good ? "good" : "bad";
  board.draw();
}
for (const id of ["report", "changes"]) {
  $(id).addEventListener("pointerover", (e) => { const b = e.target.closest("[data-f]"); if (b) light(b.dataset.f); });
  $(id).addEventListener("pointerleave", () => light(focus));
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    focus = focus === b.dataset.f ? null : b.dataset.f;
    document.querySelectorAll(".fact.on").forEach((x) => x.classList.remove("on"));
    if (focus != null) b.classList.add("on");
    light(focus);
  });
}

let sub = localStorage.getItem("sub") ?? "moves";
function drawSub() {
  for (const b of $("sub").children) b.classList.toggle("on", b.dataset.sub === sub);
  $("tree").hidden = $("tree-tools").hidden = sub !== "moves";
  $("graph").style.display = sub === "moves" ? "" : "none";
  $("changes").hidden = $("report").hidden = sub !== "position";
}
$("sub").onclick = (e) => { const b = e.target.closest("[data-sub]"); if (b) { sub = b.dataset.sub; localStorage.setItem("sub", sub); drawSub(); } };
drawSub();

// ---- opening a game
let opening = 0;
async function openGame(id, { ply = 0, find = false } = {}) {
  const token = ++opening;
  view("board");
  bubble(["Oyun açılıyor…"]);
  try {
    const g = game?.id === id ? game : await api("game", { id });
    if (token !== opening) return;
    if (g !== game) {
      clearTimeout(saving);
      game = g; me = g.color === "white" ? "w" : "b"; flipped = me === "b";
      root = make(null); root.main = true;
      let n = root;
      for (const s of g.san) { n = child(n, s); n.main = true; }
      for (const line of g.saved) { n = root; for (const u of line) { n = child(n, u); if (!n) break; } }
      if (g.review) attach(g.review);
    }
    const target = mainline()[Math.max(0, Math.min(g.san.length, find ? ply - 1 : ply))];
    task = find ? target : null; hidden = find;
    show(target);
    if (!g.review) {
      const review = await api("review", { id });
      g.review = review;
      profile = null;
      if (game === g) { attach(review); show(node); }
    }
  } catch (e) { bubble([esc(e.message)]); }
}
function attach(review) {
  mainline().slice(1).forEach((n, i) => {
    n.r = review.moves[i];
    n.reply = review.moves[i + 1]?.line?.split(" ") ?? [review.moves[i].reply].filter(Boolean);
  });
}

// ---- lists
function view(name) {
  for (const b of $("views").children) b.classList.toggle("on", b.dataset.view === name);
  for (const v of ["board", "mistakes", "games", "openings"]) $(`v-${v}`).hidden = v !== name;
  $("foot").hidden = name !== "board";
  ({ mistakes: drawMistakes, games: drawGames, openings: drawOpenings })[name]?.();
}
$("views").onclick = (e) => { const b = e.target.closest("[data-view]"); if (b) view(b.dataset.view); };

const chosen = () => profile.mistakes.filter((m) => !picked || (picked === "ahead" ? m.ahead : m.kind === picked));
async function loadProfile(el) {
  if (profile) return true;
  el.innerHTML = `<p class="note">Oyunların okunuyor…</p>`;
  try { profile = await api("profile", { time_class: filter.time_class }); return true; } catch (e) { el.innerHTML = `<p class="note">${esc(e.message)}</p>`; return false; }
}
async function drawMistakes() {
  const el = $("v-mistakes");
  if (!(await loadProfile(el))) return;
  const all = profile.mistakes, n = (k) => all.filter((m) => m.kind === k).length;
  const kinds = Object.entries(KINDS).map(([k, [t, d]]) => ({ k, t, d, n: n(k) })).sort((a, b) => b.n - a.n);
  const ahead = all.filter((m) => m.ahead), list = chosen();
  const row = (x) => `<button class="kind ${picked === x.k ? "on" : ""}" data-kind="${x.k}"><b>${x.t}</b><b>${x.n}</b><div class="meter"><i style="width:${all.length ? (100 * x.n) / all.length : 0}%"></i></div><small>${x.d}</small></button>`;
  el.innerHTML = `<h2>Neden puan kaybediyorsun</h2><p class="note">İncelenen ${profile.reviewed} oyunundaki ${all.length} hata ve ağır hata. Bir türe tıkla, sadece onları çalış. <a href="/kurulum">Daha fazla oyun incele</a></p>
    <div class="kinds">${kinds.map(row).join("")}${row({ k: "ahead", t: "Öndeyken yapılan", d: "Kazanma şansın %70 ve üstündeyken yaptığın hatalar (yukarıdakilerle örtüşür).", n: ahead.length })}</div>
    <h2>${picked ? (picked === "ahead" ? "Öndeyken yapılan" : KINDS[picked][0]) : "Bütün hatalar"} (${list.length})</h2>
    <div>${list.map((m) => `<button class="item" data-game="${m.game}" data-ply="${m.ply}"><span class="pill bad">−${m.loss}</span><span>${m.move_no} ${san(m.played, m.color === "white" ? "w" : "b")} <small>${m.date} · ${esc(m.opponent ?? "")}${m.s != null ? ` · ${Math.round(m.s)} sn` : ""}</small></span><small>${{ opening: "açılış", middlegame: "oyun ortası", endgame: "oyun sonu" }[m.phase]}</small></button>`).join("")}</div>`;
}
$("v-mistakes").onclick = (e) => {
  const k = e.target.closest("[data-kind]"), m = e.target.closest("[data-game]");
  if (k) { picked = picked === k.dataset.kind ? null : k.dataset.kind; drawMistakes(); }
  if (m) openGame(m.dataset.game, { ply: Number(m.dataset.ply), find: true });
};
async function nextMistake() {
  if (!(await loadProfile($("v-mistakes")))) return;
  const list = chosen(), ply = path(task ?? node).length + 1;
  const m = list[(list.findIndex((x) => x.game === game?.id && x.ply === ply) + 1) % list.length];
  if (m) openGame(m.game, { ply: m.ply, find: true });
}

const filter = { time_class: localStorage.getItem("tempo") ?? "", color: "", result: "", opening: "" };
let shown = 40;
async function drawGames(status = "") {
  const el = $("v-games");
  try {
    const { games, total, time_class, classes } = await api("games", { ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), limit: shown });
    const opt = (k, xs) => `<select data-filter="${k}" aria-label="${k}">${xs.map(([v, t]) => `<option value="${v}" ${filter[k] === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
    el.innerHTML = `<div class="filters"><select data-filter="time_class" aria-label="Tempo">${Object.keys(classes).map((k) => `<option value="${k}" ${k === time_class ? "selected" : ""}>${TEMPO[k] ?? k}</option>`).join("")}</select>${opt("color", [["", "Beyaz ve siyah"], ["white", "Beyaz"], ["black", "Siyah"]])}${opt("result", [["", "Bütün sonuçlar"], ["loss", "Kayıplar"], ["win", "Galibiyetler"], ["draw", "Beraberlikler"]])}${filter.opening ? `<button class="mini" data-clear>${esc(filter.opening)} ✕</button>` : ""}<button class="mini" data-sync>${status || "Yeni oyunları çek"}</button></div>
      <p class="note">${total} oyun. İncelenmemiş bir oyunu açınca Stockfish onu inceler ve hatalarını antrenmanına ekler.</p>
      <div>${games.map((g) => `<button class="item" data-game="${g.id}"><span class="pill ${RESULT[g.result][1]}">${RESULT[g.result][0]}</span><span>${esc(g.opponent)} <span class="rating">(${g.opp_rating})</span><small>${g.date} · ${g.color === "white" ? "Beyaz" : "Siyah"} · ${esc(g.opening ?? "")}</small></span><small>${g.me ? `${g.me.blunders} ağır hata` : `${g.moves} hamle`}</small></button>`).join("")}</div>
      ${total > shown ? `<button class="mini" data-more>Daha fazla göster</button>` : ""}`;
  } catch (e) { el.innerHTML = `<p class="note">${esc(e.message)}</p>`; }
}
$("v-games").onchange = (e) => { filter[e.target.dataset.filter] = e.target.value; shown = 40; if (e.target.dataset.filter === "time_class") { localStorage.setItem("tempo", e.target.value); profile = null; } drawGames(); };
$("v-games").onclick = async (e) => {
  const g = e.target.closest("[data-game]"), b = e.target.closest(".mini");
  if (g) return openGame(g.dataset.game);
  if (!b) return;
  if ("clear" in b.dataset) { filter.opening = ""; drawGames(); }
  if ("more" in b.dataset) { shown += 40; drawGames(); }
  if ("sync" in b.dataset) {
    b.disabled = true; b.textContent = "Çekiliyor…";
    try { const { added } = await api("sync"); drawGames(added ? `${added} yeni oyun` : "Yeni oyun yok"); } catch (err) { b.textContent = "Çekilemedi"; b.title = err.message; }
  }
};

async function drawOpenings() {
  const el = $("v-openings");
  if (!(await loadProfile(el))) return;
  const tone = (v) => (v == null ? "" : v < 45 ? "low" : v > 55 ? "high" : "");
  const table = (color, title) => `<h2>${title}</h2><table class="openings"><tr><th>Açılış</th><th>Oyun</th><th>Puan</th><th>12. hamlede</th></tr>${profile.openings.filter((o) => o.color === color).map((o) => `<tr data-name="${esc(o.name)}" data-color="${color}"><td>${esc(o.name)}</td><td>${o.n}</td><td class="${tone(o.score)}">%${o.score}</td><td class="${o.exits >= 3 ? tone(o.exit) : ""}">${o.exits >= 3 ? `%${o.exit}` : "–"}</td></tr>`).join("")}</table>`;
  el.innerHTML = `${table("white", "Beyazla")}${table("black", "Siyahla")}
    <p class="note">Son ${profile.recent} oyun (${TEMPO[profile.time_class] ?? ""}; tempoyu Oyunlarım sekmesinden değiştir), en az 5 kez oynananlar. <b>Puan</b> sonucun. <b>12. hamlede</b> motorun sana verdiği ortalama kazanma şansı, yani açılıştan nasıl çıktığın; en az 3 incelenmiş oyun gerekir. 50'nin altıysa açılışta, üstü olup puanın düşükse sonrasında kaybediyorsun. 10 oyunun altındaki satırlara fazla güvenme.</p>`;
}
$("v-openings").onclick = (e) => {
  const r = e.target.closest("[data-name]");
  if (r) { filter.opening = r.dataset.name; filter.color = r.dataset.color; filter.result = ""; shown = 40; view("games"); }
};

// ---- navigation
const NAV = {
  first: () => show(root), prev: () => node.parent && show(node.parent),
  next: () => node.kids[0] && show(node.kids[0], { quiet: false }),
  last: () => { let n = node; while (n.kids[0]) n = n.kids[0]; show(n); },
};
document.querySelector("#foot .nav").onclick = (e) => { const b = e.target.closest("[data-nav]"); if (b) NAV[b.dataset.nav](); };
function flip() { flipped = !flipped; show(node); }
$("flip").onclick = flip;
document.addEventListener("keydown", (e) => {
  if (/INPUT|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || $("v-board").hidden) return;
  const nav = { ArrowLeft: "prev", ArrowRight: "next", Home: "first", End: "last" }[e.key];
  if (nav) { e.preventDefault(); NAV[nav](); }
  // Up and down switch between the alternatives of the current move.
  if (/^Arrow(Up|Down)$/.test(e.key) && node.parent) {
    e.preventDefault();
    const k = node.parent.kids, i = k.indexOf(node) + (e.key === "ArrowDown" ? 1 : -1);
    if (k[i]) show(k[i]);
  }
  if (e.key === "f") flip();
  if (e.key === "Escape") board.deselect();
});

soundButton($("sound"));
root = node = make(null); root.main = true;
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get("game")) openGame(hash.get("game"), { ply: Number(hash.get("ply") ?? 1) - 1 });
else { show(root); view("mistakes"); }
