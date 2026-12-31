import { Chess } from "chess.js";
import { Board } from "/board.js";
import { $, sleep, esc, san, sound, soundButton, api, playerStrip } from "/common.js";

const PHASE = { opening: "Açılış", middlegame: "Oyun ortası", endgame: "Oyun sonu" };
const KIND = { check: "bir <b>şah</b>", capture: "bir <b>alış</b>", quiet: "<b>sakin bir hamle</b>: şah ya da alış değil" };
const THINK = 15, SESSION = 10;

let ex, state, start, misses, hints, attempt, review;
let session = JSON.parse(sessionStorage.getItem("session") ?? "[]"); // { ok, seconds } per finished exercise
let firstSeconds = null;

const board = new Board($("board"), { onMove, onSound: sound });

// ---- panel helpers
const mine = () => (ex.to_move === "white" ? "w" : "b");
const theirs = () => (ex.to_move === "white" ? "b" : "w");
const say = (...lines) => { $("bubble").innerHTML = lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""); };
function status(cls, text) {
  $("status").className = "status " + cls;
  $("status").innerHTML = (cls ? "" : `<span class="side ${ex?.to_move ?? "white"}"></span>`) + esc(text);
}
function actions(...list) {
  $("actions").replaceChildren(...list.map(([label, run, cls = ""]) => {
    const b = document.createElement("button");
    b.className = "btn " + cls;
    b.textContent = label;
    b.onclick = () => run(b);
    return b;
  }));
}
const fail = (e) => { status("bad", "Bir sorun var"); say(esc(e.message)); actions(["Yeniden dene", load, "main"]); };

function drawPlayers() {
  const g = ex.game;
  $("me").innerHTML = playerStrip(board.chess, mine(), g?.me ?? "Sen", g?.my_rating);
  $("opp").innerHTML = playerStrip(board.chess, theirs(), g?.opponent ?? "Rakip", g?.opp_rating);
}

function drawSession(stats) {
  $("dots").innerHTML = [...Array(SESSION).keys()].map((i) => {
    const s = session[i];
    return `<i class="${s ? (s.ok ? "ok" : "no") : i === session.length ? "now" : ""}">${s ? (s.ok ? "✓" : "✕") : ""}</i>`;
  }).join("");
  if (stats) $("totals").innerHTML = `<span>Bekleyen <b>${stats.due_now}</b></span><span>İlk denemede doğru <b>${stats.success_pct.all == null ? "–" : "%" + Math.round(stats.success_pct.all)}</b></span><span>Seri <b>${stats.days_trained_streak} gün</b></span>`;
}

// ---- thinking time
const seconds = () => Math.floor((Date.now() - start) / 1000);
setInterval(() => {
  if (state !== "solve") return;
  const s = seconds();
  $("secs").textContent = `${s} sn`;
  $("track").style.width = `${Math.min(100, (s / THINK) * 100)}%`;
  $("think").classList.toggle("ok", s >= THINK);
}, 250);

// ---- exercise flow
async function load() {
  if (session.length >= SESSION) return summary();
  state = "loading"; attempt = {}; review = null;
  $("review").hidden = true;
  actions();
  try {
    const { exercise } = await api("next");
    drawSession(await api("stats"));
    if (!exercise) {
      board.lock(true);
      status("good", "Hepsi tamam");
      $("think").hidden = true; $("meta").textContent = "";
      say("Şu an bekleyen egzersiz yok.", "Yanlışların 10 dakika sonra, doğruların birkaç gün içinde geri gelir.", '<a href="/kurulum">Yeni egzersiz için oyunlarını incele</a>');
      return actions(["Yeniden bak", load, "main"]);
    }
    await show(exercise);
  } catch (e) { fail(e); }
}

async function show(e, note) {
  const token = (attempt = {});
  ex = e; misses = 0; hints = 0; firstSeconds = null;
  $("think").hidden = false;
  status("", ex.to_move === "white" ? "Sıra sende: Beyaz" : "Sıra sende: Siyah");
  const g = ex.from_your_game;
  $("meta").textContent = g ? `${g.date} · ${g.opening} · ${parseInt(g.move)}. hamle · ${PHASE[g.phase] ?? g.phase}` : ex.rating ? `Lichess bulmacası · ${ex.rating}` : "";
  say(note, "En iyi hamleyi bul.", "Oynamadan önce sor: rakibin hangi <b>şahı</b>, <b>alışı</b> veya <b>tehdidi</b> var?");
  board.lock(true);
  if (ex.last) {
    board.set(ex.last.fen, { orientation: ex.to_move, animate: false });
    drawPlayers();
    await sleep(450);
    if (token !== attempt) return;
    board.play(ex.last);
  } else board.set(ex.fen, { orientation: ex.to_move });
  drawPlayers();
  start = Date.now();
  solving();
}

function solving() {
  state = "solve";
  board.lock(false);
  actions(["İpucu", hint], ["Çözümü göster", askReveal]);
}

function resetPosition() {
  board.set(ex.fen, { last: ex.last });
  drawPlayers();
}

async function onMove(m) {
  const s = seconds();
  const token = (attempt = {});
  firstSeconds ??= s;
  state = "checking";
  board.lock(true);
  drawPlayers();
  actions();
  say("Hamleni kontrol ediyorum…");
  try {
    const r = await api("answer", { id: ex.id, move: m.uci, seconds: s });
    if (token !== attempt) return;
    if (r.correct && r.solved === false) {
      board.setBadge(m.to, "good");
      sound("good");
      await sleep(600);
      const last = { fen: board.fen, ...new Chess(board.fen).move(r.opponent_replied) };
      return show({ ...r.next, last: { fen: last.fen, from: last.from, to: last.to, promotion: last.promotion } }, "Doğru! Rakip cevap verdi, devam et.");
    }
    if (r.correct) return solved(r, m, s);
    misses++;
    state = "wrong";
    board.mark(m.to, "bad");
    board.setBadge(m.to, "bad");
    sound("bad");
    status("bad", "Tutmuyor");
    const reply = r.refutation && (() => punish(r.refutation, m));
    const buttons = () => [["Tekrar dene", retry, "main"], ...(reply ? [["Rakibin cevabı", reply]] : []), ["Çözümü göster", askReveal]];
    if (misses > 1 && reply) {
      actions(...buttons());
      say(`${san(m.san, mine())} neden tutmuyor, bak…`);
      await sleep(700);
      if (token === attempt) reply();
    } else {
      say(`${san(m.san, mine())} rakibe güçlü bir cevap bırakıyor.`, "Bu hamleden sonra hangi taşın korumasız? Hangi hat açıldı? Rakip olsan ne oynardın?");
      actions(...buttons());
    }
  } catch (e) {
    fail(e);
    actions(["Tekrar dene", retry, "main"]);
  }
}

function punish(reply, m) {
  const p = board.play(reply);
  board.addArrow(p.from, p.to, "bad");
  drawPlayers();
  say(`${san(m.san, mine())} sonrası rakip ${san(reply, theirs())} oynar.`, "Bu cevap neyi alıyor ya da tehdit ediyor? Bunu önleyen bir hamle ara.");
  actions(["Tekrar dene", retry, "main"], ["Çözümü göster", askReveal]);
}

function retry() {
  attempt = {};
  status("", ex.to_move === "white" ? "Sıra sende: Beyaz" : "Sıra sende: Siyah");
  say("Bir daha bak. Önce kendi <b>şahlarını</b>, <b>alışlarını</b> ve <b>tehditlerini</b> say, sonra rakibin cevabını kontrol et.");
  resetPosition();
  start = Date.now();
  solving();
}

async function hint() {
  hints++;
  if (hints === 1) return say("Rakibin son hamlesine bak: şu an neyi tehdit ediyor?", "Sonra korumasız taşları say, hem senin hem rakibin.");
  try {
    const h = await api("hint", { id: ex.id });
    if (state !== "solve") return;
    board.mark(h.from, "hint");
    say("Mavi karedeki taşla oynaman gerekiyor.", hints > 2 && `Aradığın hamle ${KIND[h.kind]}.`);
  } catch (e) { fail(e); }
}

// Two clicks: revealing counts the exercise as failed.
function askReveal(button) {
  if (!button.classList.contains("warn")) {
    button.classList.add("warn");
    button.textContent = "Emin misin? Yanlış sayılır";
    return setTimeout(() => { button.classList.remove("warn"); button.textContent = "Çözümü göster"; }, 3500);
  }
  reveal();
}
async function reveal() {
  attempt = {};
  state = "checking";
  board.lock(true);
  actions();
  try {
    const r = await api("reveal", { id: ex.id });
    const best = r.best ?? r.solution[0];
    resetPosition();
    const m = board.play(best);
    board.setBadge(m.to, "best");
    status("", "Çözüm");
    say(`En iyi hamle ${san(best, mine())}.`, lesson(r), ex.kind === "mine" && "Nedenini görmek için \"Varyasyonları incele\" ile konumu aç.");
    finish(false, r, r.best_line?.split(" ") ?? r.solution, 1);
  } catch (e) { fail(e); }
}

const lesson = (r) => {
  const g = r.in_your_game;
  return g && `Oyunda ${san(g.played, mine())} oynamıştın${g.punished_by ? `; rakibin en iyi cevabı ${san(g.punished_by, theirs())} idi` : ""}.`;
};

function solved(r, m, s) {
  board.mark(m.to, "good");
  board.setBadge(m.to, r.exact_match === false ? "good" : "best");
  sound("good");
  status("good", r.first_try ? "Doğru!" : "Buldun!");
  say(
    r.exact_match === false ? `${san(m.san, mine())} de iyi. Motorun ilk tercihi ${san(r.engine_best, mine())}.` : `${san(m.san, mine())} en iyi hamle.`,
    lesson(r),
    r.first_try && s < THINK && `Ama <b>${s} saniyede</b> oynadın. Kritik anda en az ${THINK} saniye ver.`);
  finish(r.first_try, r, r.best_line?.split(" ") ?? [m.san], r.exact_match === false ? 0 : 1);
}

function finish(ok, r, bestLine, index) {
  state = "done";
  board.lock(true);
  drawPlayers();
  $("think").hidden = true;
  session.push({ ok, seconds: firstSeconds });
  sessionStorage.setItem("session", JSON.stringify(session));
  drawSession();
  api("stats").then(drawSession, () => {});
  const link = ex.id.match(/^mine-(.+)-(\d+)$/); // game and ply, for the analysis page
  actions([session.length >= SESSION ? "Sonucu gör" : "Sonraki", load, "main"], ...(link ? [["Varyasyonları incele", () => { location.href = `/analiz#game=${link[1]}&ply=${link[2]}`; }]] : []));

  const g = r.in_your_game;
  review = { tab: "best", index, lines: { best: positions(bestLine), played: g ? positions([g.played, g.punished_by].filter(Boolean)) : null } };
  $("review").hidden = false;
  document.querySelector("[data-tab=played]").disabled = !g;
  if (g && r.best_win_pct != null) {
    const best = Math.round(r.best_win_pct), played = Math.max(0, Math.round(r.best_win_pct - g.winning_chances_lost));
    $("chance").innerHTML = `<span>En iyi hamle</span><div class="bar"><i style="width:${best}%"></i></div><b>%${best}</b><span>Oyundaki hamlen</span><div class="bar bad"><i style="width:${played}%"></i></div><b>%${played}</b><small>Motora göre kazanma şansın${g.game ? ` · <a href="${esc(g.game)}" target="_blank" rel="noopener">Oyunu aç</a>` : ""}</small>`;
  } else $("chance").innerHTML = "";
  drawReview();
}

// ---- stepping through the lines after an exercise
function positions(sans) {
  const c = new Chess(ex.fen), out = [];
  for (const s of sans) { try { out.push(c.move(s)); } catch { break; } }
  return out;
}
function drawReview() {
  const line = review.lines[review.tab];
  for (const b of document.querySelectorAll("[data-tab]")) b.classList.toggle("on", b.dataset.tab === review.tab);
  $("moves").innerHTML = line.map((m, i) => {
    const no = m.before.split(" ")[5];
    return `<span class="pair">` + (m.color === "w" ? `<span class="no">${no}.</span>` : i === 0 ? `<span class="no">${no}…</span>` : "") + `<button data-i="${i + 1}" class="${review.index === i + 1 ? "on" : ""}">${san(m.san, m.color)}</button></span>`;
  }).join("");
  for (const b of document.querySelectorAll("[data-nav]")) b.disabled = /first|prev/.test(b.dataset.nav) ? review.index === 0 : review.index === line.length;
}
function go(index) {
  if (!review) return;
  const line = review.lines[review.tab];
  index = Math.max(0, Math.min(line.length, index));
  const m = line[index - 1];
  const changed = index !== review.index;
  review.index = index;
  board.set(m?.after ?? ex.fen, { last: m ?? ex.last });
  if (m) board.addArrow(m.from, m.to, review.tab === "best" ? "good" : "bad");
  if (m && changed) sound(/[+#]/.test(m.san) ? "check" : m.captured ? "capture" : "move");
  drawPlayers();
  drawReview();
}
async function openTab(tab) {
  const token = (attempt = {});
  review.tab = tab; review.index = 0;
  go(1);
  if (tab !== "played") return;
  await sleep(900);
  if (token === attempt && review?.tab === "played" && review.index === 1) go(2);
}
const NAV = { first: () => go(0), prev: () => go(review.index - 1), next: () => go(review.index + 1), last: () => go(review.lines[review.tab].length) };
$("review").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) return openTab(b.dataset.tab);
  attempt = {};
  if (b.dataset.nav) NAV[b.dataset.nav]();
  else if (b.dataset.i) go(Number(b.dataset.i));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return board.deselect();
  if (!review) return;
  const nav = { ArrowLeft: "prev", ArrowRight: "next", Home: "first", End: "last" }[e.key];
  if (nav) { e.preventDefault(); attempt = {}; NAV[nav](); }
  if (e.key === "Enter" && e.target === document.body) load();
});

function summary() {
  state = "summary"; review = null; attempt = {};
  $("review").hidden = true; $("think").hidden = true; $("meta").textContent = "";
  const ok = session.filter((s) => s.ok).length, timed = session.filter((s) => s.seconds != null);
  const avg = timed.length ? Math.round(timed.reduce((a, s) => a + s.seconds, 0) / timed.length) : 0;
  const fast = timed.filter((s) => s.seconds < THINK), fastWrong = fast.filter((s) => !s.ok).length;
  status("good", `Oturum bitti: ${ok}/${session.length}`);
  say(`İlk denemede <b>${ok}</b> doğru, <b>${session.length - ok}</b> yanlış.`,
    timed.length && `İlk hamlen için ortalama <b>${avg} saniye</b> düşündün.`,
    fast.length && `${fast.length} hamleyi ${THINK} saniyeden kısa sürede oynadın${fastWrong ? `; ${fastWrong} tanesi yanlıştı` : ""}.`,
    "Hatalarını Analiz sayfasında tek tek inceleyebilirsin. Claude Code kullanıyorsan ona \"bitti\" yaz, birlikte bakın.");
  actions(["Yeni oturum", () => { session = []; sessionStorage.removeItem("session"); load(); }, "main"]);
}

soundButton($("sound"));
load();
