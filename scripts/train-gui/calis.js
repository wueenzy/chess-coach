// Choosing what to work on: tactics from Lichess, endgames, own lost leads, own openings.
import { $, api, esc, accountMenu } from "/common.js";

const THEMES = { "": "Zayıf noktalarıma göre", hangingPiece: "Korumasız taş", fork: "Çatal", pin: "Açmaz (çivi)", discoveredAttack: "Açarak saldırı", skewer: "Şiş", mateIn1: "1 hamlede mat", mateIn2: "2 hamlede mat", backRankMate: "Arka sıra matı", defensiveMove: "Savunma hamlesi", endgame: "Oyun sonu", advantage: "Üstünlüğü artırma" };
const LEVELS = { easiest: "Çok kolay", easier: "Kolay", normal: "Normal", harder: "Zor", hardest: "Çok zor" };
const COLOR = { white: "Beyaz", black: "Siyah" };
const options = (o, on) => Object.entries(o).map(([v, t]) => `<option value="${v}" ${v === on ? "selected" : ""}>${t}</option>`).join("");
const waiting = (c) => (c?.total ? `${c.due} bekliyor, toplam ${c.total}` : "Henüz eklenmedi");

let stock, openings;
const start = (focus) => {
  // A finished session would show its summary instead of the first exercise.
  if (JSON.parse(sessionStorage.getItem("session") ?? "[]").length >= 10) sessionStorage.removeItem("session");
  location.href = `/?odak=${encodeURIComponent(focus)}`;
};
const go = (focus, c) => `<button class="btn" data-go="${esc(focus)}" ${c?.due ? "" : "disabled"}>Çalış</button>`;

function draw() {
  $("main").innerHTML = `<h1>Çalış</h1><p class="note">Tek bir konuya odaklan. Karışık antrenman için Antrenman sayfasını kullan.</p>
  <section class="card"><h2>Lichess taktikleri</h2><p>Kendi oyunlarında görmediğin yeni konumlar. ${waiting(stock.lichess)}.</p>
    <div class="row"><label>Konu<select id="theme">${options(THEMES, "")}</select></label><label>Zorluk<select id="level">${options(LEVELS, "easier")}</select></label>
    <button class="btn main" data-do="lichess">5 bulmaca ekle ve çalış</button>${go("lichess", stock.lichess)}</div><p class="error" role="alert"></p></section>
  <section class="card"><h2>Oyun sonu alıştırmaları</h2><p>Vezirle ve kaleyle mat, pat tuzakları, piyon çıkarma. ${waiting(stock.drills)}.</p>
    <div class="row">${stock.drills.total ? go("bitiris", stock.drills) : '<button class="btn main" data-do="drills">Ekle ve çalış</button>'}</div><p class="error" role="alert"></p></section>
  <section class="card"><h2>Motora karşı bitir</h2><p>Kazanılmış konumu Stockfish'e karşı sonuna kadar oyna: temel matlar ve kendi oyunlarında öndeyken bıraktığın konumlar.</p>
    <div class="row"><a class="btn main" href="/bitir">Oyna</a></div></section>
  <section class="card"><h2>Öndeyken yapılan hatalar</h2><p>Kazanma şansın %80 ve üstündeyken yaptığın hatalar, kendi oyunlarından. ${stock.thrown.total ? waiting(stock.thrown) : "İncelenen oyunlarında yok"}.</p>
    <div class="row">${go("onde", stock.thrown)}</div></section>
  <section class="card"><h2>Açılışların</h2><p>Oyunlarında en az 3 kez geldiğin konumlar taranır, tekrarladığın zayıf hamleler bulmacaya dönüşür. Hazırlamak biraz sürebilir.</p><p class="error" role="alert"></p>
    <div class="scroll"><table><tr><th>Açılış</th><th>Renk</th><th class="num">Oyun</th><th class="num">Puan</th><th>Bulmaca</th><th></th></tr>${openings.map((o, i) => {
      const key = `opening:${o.color}:${o.name}`, c = stock.openings[key];
      return `<tr><td>${esc(o.name)}</td><td>${COLOR[o.color]}</td><td class="num">${o.n}</td><td class="num">%${o.score}</td><td data-note="${i}">${c ? waiting(c) : "–"}</td><td><div class="row"><button class="mini" data-opening="${i}">${c ? "Yeniden tara" : "Hazırla"}</button>${c?.due ? `<button class="mini" data-go="${esc(key)}">Çalış</button>` : ""}</div></td></tr>`;
    }).join("")}</table></div>${openings.length ? "" : "<p>En az 5 kez oynadığın bir açılış çıkınca burada görünür.</p>"}</section>`;
}

$("main").onclick = async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.go) return start(b.dataset.go);
  const text = b.textContent, error = b.closest(".card").querySelector(".error");
  error.textContent = "";
  b.disabled = true;
  try {
    if (b.dataset.do === "lichess") {
      b.textContent = "Bulmacalar geliyor…";
      const { added } = await api("lichess", { theme: $("theme").value, difficulty: $("level").value, count: 5 });
      if (!added) throw new Error("Lichess bu konuda yeni bulmaca vermedi. Başka bir konu ya da zorluk seç.");
      return start("lichess");
    }
    if (b.dataset.do === "drills") { await api("drills"); return start("bitiris"); }
    const i = b.dataset.opening, { color, name } = openings[i];
    b.textContent = "Taranıyor…";
    const r = await api("opening", { color, name });
    stock = await api("material");
    draw();
    document.querySelector(`[data-note="${i}"]`).textContent = r.added ? `${r.added} yeni bulmaca` : r.total ? "Yeni hata bulunmadı" : "Tekrar eden hatan yok";
  } catch (err) { error.textContent = err.message; b.disabled = false; b.textContent = text; }
};

accountMenu($("acct")).catch(() => {});
try {
  let p;
  [stock, p] = await Promise.all([api("material"), api("profile")]);
  openings = p.openings;
  draw();
} catch (e) { $("main").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
