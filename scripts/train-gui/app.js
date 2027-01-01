import { Chess } from "chess.js";
import { Board } from "/board.js";
import { $, sleep, esc, san, sound, soundButton, api, playerStrip, accountMenu, phrase, score, TEMPO } from "/common.js";
import { winPct, judgeMove, lineIdea, errorKind, KINDS } from "/explain.js";

const PHASE = { opening: "Açılış", middlegame: "Oyun ortası", endgame: "Oyun sonu" };
const KIND = { check: "bir <b>şah</b>", capture: "bir <b>alış</b>", quiet: "<b>sakin bir hamle</b>: şah ya da alış değil" };
const THINK = 15, SESSION = 10;

// Training one thing only, chosen on the "Çalış" page: /?odak=lichess, bitiris, onde or opening:<color>:<name>.
const wanted = new URLSearchParams(location.search).get("odak");
const FOCUS = {
  lichess: { name: "Lichess taktikleri", filter: { kind: "lichess" } },
  bitiris: { name: "Oyun sonu alıştırmaları", filter: { tag: "drill" } },
  onde: { name: "Öndeyken yapılan hatalar", filter: { tag: "thrown-win" } },
}[wanted] ?? (wanted?.startsWith("opening:") ? { name: `Açılış: ${wanted.split(":").slice(2).join(":")}`, filter: { tag: wanted } } : null);
const DRILLS = {
  "drill-q-mate-g7": "Tek hamlede mat et. Dikkat: çekici bir vezir hamlesi pat yapıyor.",
  "drill-q-mate-f8": "Tek hamlede mat et. Oynamadan önce siyah şahın kaçacak karesi kalıyor mu, bak.",
  "drill-q-corner": "Tek hamlede mat et. Şahı hapseden her vezir hamlesi mat değildir.",
  "drill-r-mate": "Tek hamlede mat et: kaleyle arka sıra.",
  "drill-q-box": "Yalnız şaha karşı vezir. Vezirle şahın alanını daralt, sonra kendi şahını getir.",
  "drill-r-cut": "Yalnız şaha karşı kale. Kaleyle şahın yolunu kes, sonra kendi şahını yaklaştır.",
  "drill-promote": "Piyonun vezir çıkmaya bir adım uzakta. Bitir.",
};
const numbered = (sans) => sans.map((s, i) => `${i % 2 ? "" : `${i / 2 + 1}.`}${san(s, i % 2 ? "b" : "w")}`).join(" ");

let ex, state, start, misses, hints, attempt, tried, review;
let session = JSON.parse(sessionStorage.getItem("session") ?? "[]"); // { ok, seconds, t } per finished exercise
let firstSeconds = null;
// Finished exercises, oldest first. `at` is the one on the board; past.length means a new one.
let past = [], at = 0, account = null;
let live = null; // the unsolved exercise set aside while looking at earlier ones

const board = new Board($("board"), { onMove: (m) => (state === "done" ? tryMove(m) : onMove(m)), onSound: sound });

// ---- panel helpers
const mine = () => (ex.to_move === "white" ? "w" : "b");
const theirs = () => (ex.to_move === "white" ? "b" : "w");
// The player's own side. In "find the reply" exercises (ex.reply) the move to find is the opponent's.
const side = () => ex.view ?? ex.to_move;
// Which side sits at the bottom. Turning a "find the reply" board is remembered for the next ones, others start normally.
let turned = false;
const bottom = () => ((ex.reply ? localStorage.getItem("reply-turned") === "yes" : turned) ? (side() === "white" ? "black" : "white") : side());
function flip() {
  if (!ex) return;
  if (ex.reply) localStorage.setItem("reply-turned", localStorage.getItem("reply-turned") === "yes" ? "no" : "yes"); else turned = !turned;
  if (board.flipped !== (bottom() === "black")) board.flip();
  drawPlayers();
  if (state === "done") drawScore();
}
const own = () => (side() === "white" ? "w" : "b");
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
  const g = ex.game, away = bottom() !== side();
  $(away ? "opp" : "me").innerHTML = playerStrip(board.chess, own(), g?.me ?? "Sen", g?.my_rating);
  $(away ? "me" : "opp").innerHTML = playerStrip(board.chess, own() === "w" ? "b" : "w", g?.opponent ?? "Rakip", g?.opp_rating);
}

function drawSession(stats) {
  $("dots").innerHTML = [...Array(SESSION).keys()].map((i) => {
    const s = session[i];
    return `<i ${s?.t ? `data-t="${s.t}" title="Bu bulmacaya dön"` : ""} class="${s ? (s.ok ? "ok" : "no") : i === session.length ? "now" : ""}">${s ? (s.ok ? "✓" : "✕") : ""}</i>`;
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
  at = past.length; live = null;
  if (session.length >= SESSION) return summary();
  setState("loading"); attempt = {}; review = null;
  $("review").hidden = true;
  actions();
  try {
    const { exercise } = await api("next", FOCUS?.filter);
    drawSession(await api("stats"));
    if (!exercise) {
      board.lock(true);
      setState("empty");
      status("good", "Hepsi tamam");
      $("think").hidden = true; $("meta").textContent = "";
      if (FOCUS) {
        say(`<b>${esc(FOCUS.name)}</b> için bekleyen bulmaca kalmadı.`, "Doğru bildiklerin 1, 3, 7 ve 21 gün sonra yeniden gelir.", '<a href="/calis">Yenisini ekle ya da başka konu seç</a>');
        return actions(["Karışık antrenmana geç", () => { location.href = "/"; }, "main"]);
      }
      say("Şu an bekleyen egzersiz yok.", "Yanlışların 10 dakika sonra, doğruların birkaç gün içinde geri gelir.", '<a href="/kurulum">Yeni egzersiz için oyunlarını incele</a>');
      return actions(["Yeniden bak", load, "main"]);
    }
    await show(exercise);
  } catch (e) { fail(e); }
}

async function show(e, note) {
  const token = (attempt = {});
  ex = e; turned = false; misses = 0; hints = 0; firstSeconds = null; tried = [];
  $("think").hidden = false;
  yourTurn();
  drawMeta();
  drawThought(null);
  if (ex.reply) say(`Oyunda ${san(ex.reply.played, own())} oynadın${ex.reply.seconds != null ? ` (${secs(ex.reply.seconds)})` : ""}. Şimdi <b>rakibin yerine geç</b>.`, "Bu hamleyi en iyi nasıl cezalandırır? Önce bütün şahlara, sonra bütün alışlara bak.");
  else if (ex.drill?.line) say(`<b>${esc(ex.drill.title)}</b>, bu konuma ${ex.drill.n} oyunda geldin: ${numbered(ex.drill.line)}`, "Açılışta bu anın en iyi hamlesi ne? Önce merkez, gelişim ve rakibin tehdidi.");
  else if (ex.drill) say(DRILLS[ex.id] ?? esc(ex.drill.goal), "Kazanılmış konumu bitirme çalışması: pat tuzağına dikkat.");
  else say(note, "En iyi hamleyi bul.", "Oynamadan önce sor: rakibin hangi <b>şahı</b>, <b>alışı</b> veya <b>tehdidi</b> var?");
  board.lock(true);
  if (ex.last) {
    board.set(ex.last.fen, { orientation: bottom(), animate: false });
    drawPlayers();
    await sleep(450);
    if (token !== attempt) return;
    board.play(ex.last);
  } else board.set(ex.fen, { orientation: bottom() });
  drawPlayers();
  start = Date.now();
  solving();
}

const secs = (s) => `${s < 10 ? String(Math.round(s * 10) / 10).replace(".", ",") : Math.round(s)} saniyede`;
const yourTurn = () => status("", `${ex.reply ? "Rakibin yerine oyna" : "Sıra sende"}: ${ex.to_move === "white" ? "Beyaz" : "Siyah"}`);
function drawMeta() {
  const g = ex.from_your_game;
  $("meta").textContent = g ? `${g.date} · ${g.opening} · ${parseInt(g.move)}. hamle · ${PHASE[g.phase] ?? g.phase}` : ex.rating ? `Lichess bulmacası · ${ex.rating}` : ex.drill?.line ? "Açılış çalışması" : ex.drill ? "Oyun sonu alıştırması" : "";
}
function setState(s) { state = s; drawWhere(); $("score").classList.toggle("show", s === "done"); }

function solving() {
  setState("solve");
  board.lock(false);
  actions(["İpucu", hint], ["Çözümü göster", askReveal]);
}

function resetPosition() {
  board.set(ex.fen, { last: ex.last, orientation: bottom() });
  drawPlayers();
}

async function onMove(m) {
  const s = seconds();
  const token = (attempt = {});
  firstSeconds ??= s;
  setState("checking");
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
    tried.push({ san: m.san, ok: r.correct, reply: r.refutation });
    if (r.correct) return solved(r, m, s);
    misses++;
    setState("wrong");
    board.mark(m.to, "bad");
    board.setBadge(m.to, "bad");
    sound("bad");
    status("bad", "Tutmuyor");
    const reply = !ex.reply && r.refutation && (() => punish(r.refutation, m));
    const buttons = () => [["Tekrar dene", retry, "main"], ...(reply ? [["Rakibin cevabı", reply]] : []), ["Çözümü göster", askReveal]];
    if (misses > 1 && reply) {
      actions(...buttons());
      say(`${san(m.san, mine())} neden tutmuyor, bak…`);
      await sleep(700);
      if (token === attempt) reply();
    } else {
      if (ex.reply) say(`${san(m.san, mine())} o kadar güçlü değil, daha iyisi var.`, "Rakibin bütün şahlarını ve alışlarını tek tek say. Aynı anda iki şeye saldıran bir hamle var mı?");
      else say(`${san(m.san, mine())} rakibe güçlü bir cevap bırakıyor.`, "Bu hamleden sonra hangi taşın korumasız? Hangi hat açıldı? Rakip olsan ne oynardın?");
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
  yourTurn();
  if (ex.reply) say(`Bir daha bak: ${san(ex.reply.played, own())} neyi korumasız bıraktı, hangi hattı açtı?`);
  else say("Bir daha bak. Önce kendi <b>şahlarını</b>, <b>alışlarını</b> ve <b>tehditlerini</b> say, sonra rakibin cevabını kontrol et.");
  resetPosition();
  start = Date.now();
  solving();
}

async function hint() {
  hints++;
  if (hints === 1 && ex.reply) return say(`${san(ex.reply.played, own())} oynayan taş nereden ayrıldı, nereye geldi?`, "Şah çekip aynı anda bir taşa saldıran hamle ara.");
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
  setState("checking");
  board.lock(true);
  actions();
  try {
    const r = await api("reveal", { id: ex.id });
    const best = r.best ?? r.solution[0];
    resetPosition();
    const m = board.play(best);
    board.setBadge(m.to, "best");
    status("", "Çözüm");
    say(`En iyi hamle ${san(best, mine())}.`, lesson(r), tried.length && "Aşağıda kendi denediğin hamleye tıklayıp neden tutmadığını da görebilirsin.");
    finish(false, r, r.best_line?.split(" ") ?? r.solution, best, true);
  } catch (e) { fail(e); }
}

const lesson = (r) => {
  const g = r.in_your_game;
  if (ex.reply) return `${san(ex.reply.played, own())} oynamadan önce görmen gereken cevap buydu.`;
  if (ex.drill && !ex.drill.line) return "";
  return g && `${ex.drill ? "Oyunlarında tekrar tekrar" : "Oyunda"} ${san(g.played, mine())} oynamıştın${g.punished_by ? `; rakibin en iyi cevabı ${san(g.punished_by, theirs())} idi` : ""}.`;
};

function solved(r, m, s) {
  board.mark(m.to, "good");
  board.setBadge(m.to, r.exact_match === false ? "good" : "best");
  sound("good");
  status("good", r.first_try ? "Doğru!" : "Buldun!");
  say(
    r.exact_match === false ? `${san(m.san, mine())} de iyi. Motorun ilk tercihi ${san(r.engine_best, mine())}. İkisinin de varyasyonlarına aşağıdan bakabilirsin.` : `${san(m.san, mine())} en iyi hamle.`,
    lesson(r),
    r.first_try && s < THINK && `Ama <b>${s} saniyede</b> oynadın. Kritik anda en az ${THINK} saniye ver.`);
  finish(r.first_try, r, r.best_line?.split(" ") ?? [m.san], m.san, false);
}

function finish(ok, r, bestLine, shown, revealed) {
  const entry = {
    t: new Date().toISOString(), ok, revealed, seconds: firstSeconds, ex: { ...ex, board: undefined }, game: r.in_your_game ?? null,
    lines: firstLines(ex.fen, bestLine, tried, r.in_your_game, r.best_win_pct),
  };
  session.push({ ok, seconds: firstSeconds, t: entry.t });
  sessionStorage.setItem("session", JSON.stringify(session));
  past.push(entry);
  at = past.length - 1;
  keep(entry);
  drawSession();
  api("stats").then(drawSession, () => {});
  openReview(entry, shown);
}

// ---- the coach's thoughts on the mistake behind an exercise
async function drawThought(entry) {
  const el = $("thought");
  el.hidden = true;
  if (!entry || ex.kind !== "mine") return;
  let t;
  try { t = entry.insight ?? (await api("insight", { id: ex.id })); } catch { return; }
  if (!t.kind || review?.entry !== entry) return;
  entry.insight = t;
  const [name, , habit] = KINDS[t.kind], best = entry.lines[0].vars[0].sans[0], played = ex.reply?.played ?? entry.game?.played;
  const tries = ex.reply ? [] : entry.lines.filter((l) => l.flags.wrong && !l.flags.best).flatMap((l) => {
    const [move, reply] = l.vars[0].sans;
    try { return [`${san(move, mine())} denemen: ${KINDS[errorKind(ex.fen, move, reply, best)][0].toLocaleLowerCase("tr")}.`]; } catch { return []; }
  });
  el.innerHTML = `<b>Koçun düşüncesi</b>
    <p>Oyunda ${san(played, own())} hamlesini ${t.s != null ? `<b>${secs(t.s)}</b> ` : ""}oynadın; şansın %${t.before} iken %${t.after} oldu.${t.s != null && t.s < 5 ? " Bu kadar kısa sürede rakibin cevabını görmen mümkün değildi." : t.s > 25 ? " Düşündün ama yanlış yere baktın: süre değil, soru eksikti." : ""}</p>
    <p>Türü: <b>${name}</b>. İncelenen ${t.total} hatanın ${t.same} tanesi böyle.${t.before >= 70 ? " Üstelik öndeydin: önde olan basitleştirir, risk almaz." : ""}</p>
    ${tries.length ? `<p>${tries.join(" ")}</p>` : ""}<p class="habit">Kendine sor: ${habit}</p>`;
  el.hidden = false;
}

// ---- report after a session
const RULES = {
  grab: "Bir şey almadan önce elini çek ve sor: aldıktan sonra rakibin şahı ya da çatalı var mı?",
  fast: "Hamleyi seçince 5 saniye bekle ve sor: rakip buna ne oynar?",
  ...Object.fromEntries(Object.entries(KINDS).map(([k, x]) => [k, `Her hamleden önce sor: ${x[2]}`])),
};
const num = (x) => x.toFixed(2).replace(".", ",");
function reportHtml(r) {
  const s = r.session, g = r.games, out = [];
  const kinds = (k) => Object.entries(k).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${KINDS[x][0].toLocaleLowerCase("tr")} (${n})`).join(", ");
  out.push(`<h2>Koç raporu <small>${new Date(r.t).toLocaleString("tr", { dateStyle: "long", timeStyle: "short" })}</small></h2>`);
  if (r.note?.length) out.push(`<section class="note-box"><h3>Koçunun notu</h3>${r.note.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`);
  if (r.rule) out.push(`<section class="rule"><h3>Tek kural</h3><p>${RULES[r.rule]}</p></section>`);
  if (s.n) out.push(`<h3>Bulmacalar</h3><p>İlk denemede <b>${s.ok}/${s.n}</b>${s.seconds != null ? `, ilk hamlen için ortalama <b>${Math.round(s.seconds)} saniye</b>` : ""}.${Object.keys(s.kinds).length ? ` Kaçırdıkların: ${kinds(s.kinds)}.` : ""}</p>`);
  out.push(`<h3>Yeni oyunların</h3>`);
  if (!g.n) out.push(`<p>Bu sürede yeni ${TEMPO[r.main] ?? ""} oyunun yok. Bulmacalar tek başına yetmez: birkaç oyun oyna, sonra yeni rapor hazırla.</p>`);
  else {
    out.push(`<p>${g.n} ${TEMPO[r.main] ?? ""} oyunu: <b>${g.win} galibiyet, ${g.loss} yenilgi</b>${g.n - g.win - g.loss ? `, ${g.n - g.win - g.loss} beraberlik` : ""}.${g.blunders != null ? ` Oyun başına <b>${num(g.blunders)}</b> ağır hata${g.before != null ? `; önceki ${g.before_n} oyunda ${num(g.before)}` : ""}.${g.reviewed < 20 ? ` ${g.reviewed} oyun kesin konuşmak için az.` : ""}` : ""}</p>`);
    if (r.turning.length) out.push(`<table><tr><th>Rakip</th><th>En pahalı hamlen</th><th>Süre</th><th>Şansın</th><th></th></tr>${r.turning.map((t) => `<tr><td>${esc(t.opponent)} <small>${{ win: "kazandın", loss: "kaybettin", draw: "berabere" }[t.result]}</small></td><td>${t.move_no}${t.move_no.endsWith("...") ? "" : " "}${san(t.played, t.color === "white" ? "w" : "b")}<small>${KINDS[t.kind][0]}</small></td><td class="${t.s != null && t.s < 5 ? "low" : ""}">${t.s != null ? `${String(Math.round(t.s * 10) / 10).replace(".", ",")} sn` : "–"}</td><td>%${t.before} → %${t.after}</td><td><a href="/analiz#game=${encodeURIComponent(t.game)}&ply=${t.ply}&find=1">Daha iyisini bul</a></td></tr>`).join("")}</table>`);
  }
  const seen = [];
  if (r.grabs >= 2) seen.push(`${r.grabs} hatan <b>5 saniyeden kısa sürede yapılan bir alış</b>. Taş bedava görününce cevaba bakmadan alıyorsun.`);
  else if (r.fast) seen.push(`${r.errors} hatanın ${r.fast} tanesini 5 saniyeden kısa sürede oynadın.`);
  const thrown = r.turning.filter((t) => t.before >= 70 && t.result !== "win").length;
  if (thrown) seen.push(`${thrown} oyunda %70 ve üstü öndeyken puan bıraktın. Öndeyken soru değişir: "nasıl kazanırım" değil, "rakip beni nasıl rahatsız eder".`);
  if (Object.keys(r.kinds).length) seen.push(`Oyun ve bulmacalarda hata türlerin: ${kinds(r.kinds)}.`);
  for (const o of r.others) if (o.n >= 4 && o.win / o.n < 0.4) seen.push(`${TEMPO[o.time_class] ?? o.time_class}: ${o.n} oyunda ${o.win} galibiyet. Hızlı oyun, acele alışkanlığını besler; bir süre uzun tempoda kal.`);
  if (seen.length) out.push(`<h3>Ne görüyorum</h3><ul>${seen.map((x) => `<li>${x}</li>`).join("")}</ul>`);
  const a = r.added;
  out.push(`<h3>Yeni antrenmanın</h3><p>${a.reply + a.own ? `${[a.reply && `<b>${a.reply}</b> "rakibin cevabını bul"`, a.own && `<b>${a.own}</b> "daha iyi hamleyi bul"`].filter(Boolean).join(" ve ")} bulmacası eklendi ve sıranın başına kondu.` : "Bu kez eklenecek yeni hata çıkmadı; bekleyen bulmacalarınla devam et."}</p>`);
  return out.join("");
}
let working = false;
function showReport(r) {
  $("report-body").innerHTML = r ? reportHtml(r) : "<h2>Koç raporu</h2><p>Henüz rapor yok. Yeni oyunlarını ve son bulmacalarını inceleyip sana özel bir rapor ve yeni bulmacalar hazırlayayım.</p>";
  const buttons = [[r ? "Antrenmana başla" : "Kapat", () => { $("report").close(); if (r && ["summary", "empty"].includes(state)) fresh(); }, "main"], [r ? "Yeni rapor hazırla" : "Rapor hazırla", makeReport]];
  $("report-actions").replaceChildren(...buttons.map(([label, run, cls = ""]) => Object.assign(document.createElement("button"), { className: `btn ${cls}`, textContent: label, onclick: run })));
  if (!$("report").open) $("report").showModal();
  $("report").scrollTop = 0;
}
async function makeReport() {
  if (working) return $("report").open || $("report").showModal();
  working = true;
  const step = (text) => { $("report-body").innerHTML = `<h2>Koç raporu</h2><p>${text}</p>`; $("report-actions").replaceChildren(); if (!$("report").open) $("report").showModal(); };
  try {
    step("Yeni oyunların çekiliyor…");
    await api("sync").catch(() => {}); // offline: work with what is here
    const { ids } = await api("reportGames");
    for (const [i, id] of ids.entries()) { step(`Oyunların inceleniyor: ${i + 1} / ${ids.length}`); await api("review", { id }).catch(() => {}); }
    step("Rapor ve yeni bulmacalar hazırlanıyor…");
    showReport(await api("report"));
    drawSession(await api("stats"));
  } catch (e) { showReport(null); $("report-body").insertAdjacentHTML("beforeend", `<p class="acct-error">${esc(e.message)}</p>`); }
  working = false;
}
async function reportSession(last) {
  const made = (await api("reports").catch(() => ({ reports: [] }))).reports.at(-1);
  if (made?.t > last) showReport(made); else makeReport();
}
const fresh = () => { session = []; sessionStorage.removeItem("session"); load(); };
$("report-open").onclick = async () => { if (working) return makeReport(); try { showReport((await api("reports")).reports.at(-1)); } catch (e) { fail(e); } };

// ---- earlier exercises
function drawWhere() {
  const busy = state === "loading" || state === "checking", ended = at === past.length;
  $("older").disabled = busy || at === 0;
  $("newer").disabled = busy || ended;
  $("where").textContent = ended ? (state === "solve" || state === "wrong" ? "Şimdiki bulmaca" : "") : `${at + 1} / ${past.length}`;
}
function visit(i) {
  if (state === "loading" || state === "checking" || i < 0) return;
  if (i >= past.length) return live ? resume() : load();
  if (state === "solve" || state === "wrong") live = { ex, misses, hints, tried, firstSeconds, spent: Date.now() - start };
  attempt = {};
  at = i;
  const e = past[i];
  ex = e.ex; turned = false;
  drawMeta();
  status(e.ok ? "good" : "", e.ok ? "İlk denemede bilmiştin" : e.revealed ? "Çözüme bakmıştın" : "Sonradan bulmuştun");
  say(`En iyi hamle ${san(e.lines[0].vars[0].sans[0], mine())}.`, lesson({ in_your_game: e.game }), "Hamlelere tıklayarak varyasyonlarını gez.");
  openReview(e, e.lines[0].vars[0].sans[0]);
}
function resume() {
  ({ ex, misses, hints, tried, firstSeconds } = live);
  start = Date.now() - live.spent;
  live = null; review = null; attempt = {};
  at = past.length;
  $("review").hidden = true; $("think").hidden = false;
  drawThought(null); yourTurn(); drawMeta();
  say("Kaldığın yerden devam: en iyi hamleyi bul.");
  resetPosition();
  solving();
}
$("older").onclick = () => visit(at - 1);
$("newer").onclick = () => visit(at + 1);
$("dots").onclick = (e) => {
  const i = past.findIndex((x) => x.t === e.target.dataset.t);
  if (i >= 0) visit(i);
};

// ---- review: every move that matters here (best, tried, played, own ideas) with its variations
// entry.lines = [{ flags, vars: [{ sans, win, own }], win, guess }]; sans start at the exercise position, chances are the solver's.
const walk = (fen, sans) => {
  const c = new Chess(fen), out = [];
  for (const s of sans) { try { out.push(c.move(s)); } catch { break; } }
  return out;
};
const startsWith = (sans, prefix) => prefix.every((s, i) => sans[i] === s);
const near = (a, b) => a - b < (ex.accept ?? 10); // same limit as for accepting an answer

function firstLines(fen, best, tries, g, bestWin) {
  const lines = [];
  const add = (sans, flags, guess = null) => {
    sans = walk(fen, sans.filter(Boolean)).map((m) => m.san);
    if (!sans.length) return;
    let l = lines.find((x) => x.vars[0].sans[0] === sans[0]);
    if (!l) lines.push((l = { flags: {}, vars: [{ sans }], win: null, guess }));
    Object.assign(l.flags, flags);
  };
  add(best, { best: true }, bestWin);
  for (const t of tries) add([t.san, t.reply], { tried: true, ...(t.ok ? {} : { wrong: true }) });
  if (g?.played) add([g.played, g.punished_by], { played: true }, bestWin == null ? null : Math.max(0, bestWin - g.winning_chances_lost));
  return lines;
}

const keep = (entry) => api("remember", { entry, account }).catch((e) => { $("where").textContent = "Kaydedilemedi"; $("where").title = e.message; });
const chance = (l, side) => { const w = l.mate != null ? (l.mate > 0 ? 100 : 0) : winPct(l.cp); return Math.round(side === "white" ? w : 100 - w); };

// One engine question at a time, in the order asked.
let asking = Promise.resolve();
const ask = (body) => (asking = asking.catch(() => {}).then(() => api("explore", body)));

const filling = new WeakSet();
async function fill(entry) {
  if (filling.has(entry)) return; // the running loop also picks up lines added meanwhile
  filling.add(entry);
  const failed = new Set();
  let changed = false;
  // The move being looked at comes first. Leaving the exercise stops the rest; it resumes on the next visit.
  while (review?.entry === entry) {
    const l = [review.line, ...entry.lines].find((x) => x.win == null && !failed.has(x));
    if (!l) break;
    try {
      const r = await ask({ fen: entry.ex.fen, sans: [l.vars[0].sans[0]] });
      const seen = review?.entry === entry && review.line === l ? { sans: review.v.sans.slice(0, review.index) } : null;
      l.win = chance(r.lines[0], entry.ex.to_move);
      const old = l.vars;
      l.vars = r.lines.map((x) => ({ sans: x.san, win: chance(x, entry.ex.to_move) }));
      // Stay on the moves being looked at, also when the engine now prefers others.
      if (seen && !l.vars.some((v) => startsWith(v.sans, seen.sans)) && !review.v.own) l.vars.push(review.v);
      l.vars.push(...old.filter((v) => v.own));
      if (seen && !review.v.own) review.v = l.vars.find((v) => startsWith(v.sans, seen.sans));
      changed = true;
    } catch { failed.add(l); }
    if (review?.entry === entry) { drawReview(); if (review.told) tell(); }
  }
  filling.delete(entry);
  if (changed) keep(entry);
  if (failed.size && review?.entry === entry) $("lines").insertAdjacentHTML("beforeend", '<p class="tip">Motor bazı varyasyonları hesaplayamadı. Bulmacayı yeniden açınca tekrar denenir.</p>');
}

function openReview(entry, shown) {
  const l = entry.lines.find((x) => x.vars[0].sans[0] === shown) ?? entry.lines[0];
  review = { entry, line: l, v: l.vars[0], index: 1, told: false };
  setState("done");
  $("think").hidden = true;
  $("review").hidden = false;
  const link = ex.id.match(/^(?:mine|reply)-(.+)-(\d+)$/); // game and ply, for the analysis page
  const last = at === past.length - 1;
  actions([live ? "Bulmacama dön" : last && session.length >= SESSION ? "Sonucu gör" : last ? "Sonraki" : "Yeni bulmaca", () => (live ? resume() : load()), "main"],
    ...(link ? [["Oyunda incele", () => { location.href = `/analiz#game=${link[1]}&ply=${link[2]}`; }]] : []));
  const badge = board.badge; // the verdict on a move just played stays visible
  drawThought(entry);
  go(1, true);
  if (badge && badge.sq === board.last?.to) board.setBadge(badge.sq, badge.kind);
  fill(entry);
}

const LABEL = [["best", "En iyi"], ["tried", "Senin hamlen"], ["played", "Oyunda"], ["free", "Denemen"]];
function drawReview() {
  const { entry, line, v, index } = review, best = entry.lines[0], win = (l) => l.win ?? l.guess;
  const bad = (l) => l !== best && win(l) != null && win(best) != null && !near(win(best), win(l));
  const label = (l) => LABEL.filter(([k]) => l.flags[k]).map(([, t]) => t).join(" · ");
  $("picks").innerHTML = entry.lines.map((l, i) => `<span class="pick${l === line ? " on" : ""}${bad(l) ? " bad" : ""}"><button data-line="${i}"><small>${label(l)}</small>${san(l.vars[0].sans[0], mine())}</button>${l.flags.free && Object.keys(l.flags).length === 1 ? `<button class="cut" data-cut-line="${i}" title="Denemeyi sil" aria-label="Denemeyi sil">✕</button>` : ""}</span>`).join("");
  $("lines").innerHTML = line.vars.map((x, k) => {
    const moves = walk(ex.fen, x.sans);
    const row = moves.map((m, i) => {
      const no = m.before.split(" ")[5];
      return `<span class="pair">${m.color === "w" ? `<span class="no">${no}.</span>` : i === 0 ? `<span class="no">${no}…</span>` : ""}<button data-v="${k}" data-i="${i + 1}" class="${x === v && index === i + 1 ? "on" : ""}">${san(m.san, m.color)}</button></span>`;
    }).join("");
    let idea = "";
    if (x === v && moves.length > 1) try { idea = lineIdea(moves[0].after, x.sans.slice(1), own()); } catch {}
    return `<div class="vline${x === v ? " on" : ""}"><b class="win" title="Bu varyasyonda ${ex.reply ? "rakibin" : "senin"} kazanma şansı${ex.reply ? "" : "n"}">${x.win != null ? `%${x.win}` : "…"}</b><div class="moves">${row}</div>${x.own ? `<button class="cut" data-cut="${k}" title="Varyasyonu sil" aria-label="Varyasyonu sil">✕</button>` : ""}${idea ? `<p>${esc(idea)}</p>` : ""}</div>`;
  }).join("") + (line.win == null ? '<p class="tip">Motor varyasyonları hesaplıyor…</p>' : "");
  for (const b of document.querySelectorAll("[data-nav]")) b.disabled = /first|prev/.test(b.dataset.nav) ? index === 0 : index === v.sans.length;
  $("chance").innerHTML = entry.lines.filter((l) => win(l) != null).map((l) => `<span>${san(l.vars[0].sans[0], mine())}</span><div class="bar${bad(l) ? " bad" : ""}"><i style="width:${win(l)}%"></i></div><b>%${Math.round(win(l))}</b>`).join("")
    + `<small>Motora göre ${ex.reply ? "rakibin kazanma şansı" : "kazanma şansın"}${entry.game?.game ? ` · <a href="${esc(entry.game.game)}" target="_blank" rel="noopener">Oyunu aç</a>` : ""}</small>`;
}

function go(index, quiet) {
  if (!review) return;
  const moves = walk(ex.fen, review.v.sans);
  index = Math.max(0, Math.min(moves.length, index));
  const m = moves[index - 1], changed = index !== review.index;
  review.index = index;
  board.set(m?.after ?? ex.fen, { last: m ?? ex.last, orientation: bottom() });
  board.lock(false);
  const best = review.entry.lines[0], l = review.line, a = best.win ?? best.guess, b = l.win ?? l.guess;
  if (m) board.addArrow(m.from, m.to, l === best || (a != null && b != null && near(a, b)) ? "good" : "bad");
  if (m && changed && !quiet) sound(/[+#]/.test(m.san) ? "check" : m.captured ? "capture" : "move");
  drawPlayers();
  drawReview();
  drawScore();
}

// Classic score bar next to the board, for the position being looked at. Hidden until the exercise is over.
const scores = new Map(); // fen -> { cp } or { mate }
let scoring = false;
async function drawScore() {
  const el = $("score"), fen = board.fen, c = board.chess;
  if (c.isCheckmate()) scores.set(fen, { mate: c.turn() === "w" ? -1 : 1, over: true });
  else if (c.isGameOver()) scores.set(fen, { cp: 0 });
  const s = scores.get(fen);
  el.classList.toggle("wait", !s);
  if (s) {
    const white = s.over || s.mate != null ? (s.mate > 0 ? 100 : 0) : winPct(s.cp), label = s.over ? "Mat" : s.mate < 0 ? `-${score(s)}` : score(s);
    el.classList.toggle("flip", board.flipped);
    el.classList.toggle("black", white < 50);
    el.style.setProperty("--white", `${white}%`);
    el.children[1].textContent = label;
    return;
  }
  if (scoring) return; // the running request looks at the board again when it returns
  scoring = true;
  let failed = false;
  try { const { cp, mate } = await api("quick", { fen }); scores.set(fen, { cp, mate }); } catch { failed = true; }
  scoring = false;
  if (state === "done" && !(failed && board.fen === fen)) drawScore();
}

// What the selected first move does, in words.
function tell() {
  const { entry, line } = review, best = entry.lines[0], [move, ...reply] = line.vars[0].sans;
  review.told = true;
  const head = san(move, mine());
  if (line.win == null || best.win == null) return say(`${head}: motor hesaplıyor…`);
  const j = judgeMove({ fen: ex.fen, san: move, winBefore: Math.max(best.win, line.win), winAfter: line.win, reply, me: own() });
  say(`<b>${head}</b>${line === best ? " en iyi hamle" : j.cls ? " tutmuyor" : !near(best.win, line.win) ? " daha zayıf" : " de oynanabilir"}: ${ex.reply ? "rakibin kazanma şansı" : "kazanma şansın"} %${line.win}${line === best ? "." : `, en iyi hamleyle %${best.win}.`}`, ...j.paras.slice(j.cls ? 1 : 0).map(phrase));
}

// A move played on the board during the review: follow it if it is known, else open it as a new variation.
function tryMove(m) {
  const { entry, line, v, index } = review, side = entry.ex.to_move;
  attempt = {};
  const sans = [...v.sans.slice(0, index), m.san];
  const select = (l, x) => { const other = l !== review.line; Object.assign(review, { line: l, v: x }); go(sans.length, true); if (other) tell(); };
  for (const l of [line, ...entry.lines]) for (const x of l === line ? [v, ...l.vars] : l.vars) if (startsWith(x.sans, sans)) return select(l, x);
  if (!index) {
    const l = { flags: { free: true }, vars: [{ sans }], win: null, guess: null };
    entry.lines.push(l);
    select(l, l.vars[0]);
    keep(entry);
    return fill(entry);
  }
  let x = v;
  if (v.own && index === v.sans.length) Object.assign(v, { sans, win: null });
  else line.vars.push((x = { sans, own: true, win: null }));
  select(line, x);
  keep(entry);
  ask({ fen: entry.ex.fen, sans, count: 1 }).then((r) => {
    if (x.sans !== sans || !line.vars.includes(x)) return; // continued or deleted meanwhile
    Object.assign(x, { sans: r.lines[0].san, win: chance(r.lines[0], side) });
    keep(entry);
    if (review?.entry === entry) drawReview();
  }, () => {});
}

const NAV = { first: () => go(0), prev: () => go(review.index - 1), next: () => go(review.index + 1), last: () => go(review.v.sans.length) };
$("review").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !review) return;
  const { entry, line } = review, d = b.dataset;
  attempt = {};
  if (d.nav) return NAV[d.nav]();
  if (d.cut || d.cutLine) {
    if (d.cut) line.vars.splice(Number(d.cut), 1); else entry.lines.splice(Number(d.cutLine), 1);
    keep(entry);
    if (!entry.lines.includes(line)) review.line = entry.lines[0];
    if (!review.line.vars.includes(review.v)) { review.v = review.line.vars[0]; review.index = 1; }
    return go(review.index, true);
  }
  if (d.line) { review.line = entry.lines[d.line]; review.v = review.line.vars[0]; review.index = 0; go(1); return tell(); }
  if (d.v) { review.v = line.vars[d.v]; go(Number(d.i)); }
});
document.addEventListener("keydown", (e) => {
  if ($("report").open) return;
  if (e.key === "Escape") return board.deselect();
  if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) return flip();
  if (e.key === "PageUp" && !$("older").disabled) { e.preventDefault(); return visit(at - 1); }
  if (e.key === "PageDown" && !$("newer").disabled) { e.preventDefault(); return visit(at + 1); }
  if (!review) return;
  const nav = { ArrowLeft: "prev", ArrowRight: "next", Home: "first", End: "last" }[e.key];
  if (nav) { e.preventDefault(); attempt = {}; NAV[nav](); }
  if (e.key === "Enter" && e.target === document.body) document.querySelector("#actions .main")?.click();
});

function summary() {
  review = null; attempt = {};
  setState("summary");
  board.lock(true);
  $("review").hidden = true; $("think").hidden = true; $("meta").textContent = "";
  const ok = session.filter((s) => s.ok).length, timed = session.filter((s) => s.seconds != null);
  const avg = timed.length ? Math.round(timed.reduce((a, s) => a + s.seconds, 0) / timed.length) : 0;
  const fast = timed.filter((s) => s.seconds < THINK), fastWrong = fast.filter((s) => !s.ok).length;
  status("good", `Oturum bitti: ${ok}/${session.length}`);
  say(`İlk denemede <b>${ok}</b> doğru, <b>${session.length - ok}</b> yanlış.`,
    timed.length && `İlk hamlen için ortalama <b>${avg} saniye</b> düşündün.`,
    fast.length && `${fast.length} hamleyi ${THINK} saniyeden kısa sürede oynadın${fastWrong ? `; ${fastWrong} tanesi yanlıştı` : ""}.`,
    "Yukarıdaki noktalara ya da Önceki düğmesine basarak bulmacalara geri dönebilirsin.", "Hatalarını Analiz sayfasında tek tek inceleyebilirsin. Claude Code kullanıyorsan ona \"bitti\" yaz, notlarını rapora eklesin.");
  drawThought(null);
  actions(["Yeni oturum", fresh, "main"]);
  const last = session.at(-1)?.t; // one report per session, also after looking back at its exercises
  if (last && sessionStorage.getItem("reported") !== last) { sessionStorage.setItem("reported", last); reportSession(last); }
}

if (FOCUS) {
  $("focus").hidden = false;
  $("focus").innerHTML = `<span>Yalnızca: <b>${esc(FOCUS.name)}</b></span><a href="/">Karışık ✕</a>`;
}
soundButton($("sound"));
$("flip").onclick = flip;
try {
  account = await accountMenu($("acct"));
  past = (await api("history")).entries;
} catch {} // load() reports a server that does not answer
load();
