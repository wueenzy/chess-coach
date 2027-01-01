// Is it working? Reviewed games in batches of ten, rating, and mistakes before and after training.
import { $, api, esc, accountMenu, TEMPO } from "/common.js";

const TAGS = { opening: "Açılış hataları", middlegame: "Oyun ortası hataları", endgame: "Oyun sonu hataları", "hanging-piece": "Taş kaptırma", "missed-check": "Kaçan şah", "missed-capture": "Kaçan alış", "thrown-win": "Öndeyken hata", "time-pressure": "Süre baskısında hata" };
const num = (x, d = 2) => x.toLocaleString("tr", { maximumFractionDigits: d });
const day = (d) => new Date(d).toLocaleDateString("tr", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });

// One line, hover or arrow keys for the values, and the same numbers as a table.
const charts = [];
function chart({ title, note, points, digits = 2, unit = "", zero = false }) {
  const W = 400, H = 170, L = 42, R = 12, T = 14, B = 26, vs = points.map((p) => p.v);
  let lo = zero ? 0 : Math.min(...vs), hi = Math.max(...vs);
  const pad = (hi - lo || 1) * 0.12;
  hi += pad; if (!zero) lo -= pad;
  const x = (i) => L + (points.length < 2 ? 0.5 : i / (points.length - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const id = charts.push({ points, x, y, W, H, T, B, digits, unit }) - 1, last = points.length - 1, val = (v) => unit + num(v, digits);
  return `<section class="card"><h2>${title}</h2><p class="note">${note}</p><div class="chart" data-chart="${id}" tabindex="0" role="img" aria-label="${title}: ${val(vs[0])} ile başlıyor, ${val(vs[last])} ile bitiyor">
    <svg viewBox="0 0 ${W} ${H}">${[lo, (lo + hi) / 2, hi].map((v) => `<path class="grid" d="M${L} ${y(v)}H${W - R}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${num(v, hi - lo > 20 ? 0 : hi - lo > 3 ? 1 : 2)}</text>`).join("")}
    <text x="${L}" y="${H - 6}">${day(points[0].from ?? points[0].date)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${day(points[last].date)}</text>
    <path class="ln" d="${points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join("")}"/>${(points.length <= 15 ? points : [points[last]]).map((p) => `<circle class="dot" cx="${x(points.indexOf(p))}" cy="${y(p.v)}" r="5"/>`).join("")}
    <g class="mark"></g></svg><div class="tip-box" hidden></div></div>
    <details><summary>Tablo olarak göster</summary><div class="scroll"><table>${points.map((p) => `<tr><td>${p.from ? `${day(p.from)} – ` : ""}${day(p.date)}${p.games ? ` (${p.games} oyun)` : ""}</td><td class="num">${val(p.v)}</td></tr>`).join("")}</table></div></details></section>`;
}
function point(el, i) {
  const c = charts[el.dataset.chart], tip = el.querySelector(".tip-box"), mark = el.querySelector(".mark"), p = c.points[i];
  el.dataset.at = i ?? "";
  tip.hidden = !p;
  if (!p) return mark.replaceChildren();
  mark.innerHTML = `<path class="cross" d="M${c.x(i)} ${c.T}V${c.H - c.B}"/><circle class="dot" cx="${c.x(i)}" cy="${c.y(p.v)}" r="5"/>`;
  tip.innerHTML = `<b>${c.unit}${num(p.v, c.digits)}</b><small>${p.from ? `${day(p.from)} – ` : ""}${day(p.date)}${p.games ? `, ${p.games} oyun` : ""}</small>`;
  const at = (c.x(i) / c.W) * el.clientWidth;
  tip.style.left = `${Math.max(0, Math.min(el.clientWidth - tip.offsetWidth, at - tip.offsetWidth / 2))}px`;
}
function wire() {
  for (const el of document.querySelectorAll(".chart")) {
    const c = charts[el.dataset.chart], n = c.points.length;
    el.onpointermove = (e) => { const b = el.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * c.W; point(el, c.points.reduce((best, _, i) => (Math.abs(c.x(i) - px) < Math.abs(c.x(best) - px) ? i : best), 0)); };
    el.onpointerleave = el.onblur = () => point(el, null);
    el.onkeydown = (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      point(el, Math.max(0, Math.min(n - 1, (el.dataset.at ? Number(el.dataset.at) : n) + step)));
    };
  }
}

function draw(p) {
  const { series: s, effect: f, stats: t } = p, tempo = TEMPO[p.time_class] ?? "", out = [];
  const tile = (name, value, sub) => `<div class="tile"><small>${name}</small><b>${value}</b><small>${sub}</small></div>`;
  out.push(`<h1>Gelişim</h1><p class="note">${tempo} oyunların. İncelenen ${p.reviewed} oyun üzerinden. <a href="/kurulum">Daha fazla oyun incele</a></p><div class="tiles">`);
  if (f.enough) out.push(tile("Oyun başına ağır hata", `${num(f.blunders_before)} → ${num(f.blunders_after)}`, `antrenmandan önce ${f.before}, sonra ${f.after} oyun`));
  out.push(tile("İlk denemede doğru", t.success_pct.last_30 == null ? "–" : `%${num(t.success_pct.last_30, 0)}`, t.success_pct.previous_30 == null ? "son 30 bulmaca" : `son 30 bulmaca; önceki 30: %${num(t.success_pct.previous_30, 0)}`),
    tile("Antrenman serisi", `${t.days_trained_streak} gün`, `${t.attempts} bulmaca çözdün`), tile("Oturmuş bulmaca", `${t.mastered} / ${t.puzzles}`, "art arda 4 kez doğru bilinen"), "</div>");
  out.push('<div class="charts">');
  if (s.enough) {
    const line = (k) => s.points.map((x) => ({ from: x.from, date: x.to, games: x.games, v: x[k] }));
    out.push(chart({ title: "Oyun başına ağır hata", note: "Düşmesi iyi. Her nokta yaklaşık 10 oyun.", points: line("blunders"), zero: true }),
      chart({ title: "Öndeyken bırakılan avantaj", note: "Oyun başına. Düşmesi iyi.", points: line("thrown_wins"), zero: true }),
      chart({ title: "Hamle doğruluğu", note: "Yükselmesi iyi.", points: line("accuracy"), digits: 1, unit: "%" }));
  }
  if (p.rating.length > 1) out.push(chart({ title: `${tempo} puanın`, note: "Son 300 oyun, her günün son puanı.", points: p.rating.map((r) => ({ date: r.date, v: r.rating })), digits: 0 }));
  out.push("</div>");
  if (!s.enough) out.push('<section class="card"><h2>Grafikler için oyun gerekiyor</h2><p>Hata grafikleri en az 15 incelenmiş oyunla başlar. <a href="/kurulum">Oyunlarını incele</a></p></section>');
  out.push("<section class=\"card\"><h2>Antrenman işe yarıyor mu?</h2>");
  const tags = (f.tags ?? []).filter((x) => TAGS[x.tag] && (x.before_per_game || x.after_per_game));
  if (!f.started) out.push("<p>İlk bulmacanı çözünce, öncesi ve sonrası burada karşılaştırılır.</p>");
  else if (!f.enough) out.push(`<p>Karşılaştırma için antrenmandan önce ve sonra en az 5 incelenmiş oyun gerekir. Şu an önce ${f.before}, sonra ${f.after}.</p>`);
  else out.push(`<p>Oyun başına hata; antrenmandan önceki ${f.before} oyun ile sonraki ${f.after} oyun.${f.after < 20 ? " Sonraki oyun sayısı az: 20 oyuna kadar bunları ipucu say, sonuç değil." : ""}</p><div class="scroll"><table><tr><th>Hata türü</th><th class="num">Önce</th><th class="num">Sonra</th><th>Yön</th><th class="num">Çözdüğün</th></tr>${tags.map((x) => `<tr><td>${TAGS[x.tag]}</td><td class="num">${num(x.before_per_game)}</td><td class="num">${num(x.after_per_game)}</td><td>${Math.abs(x.after_per_game - x.before_per_game) < 0.1 ? "= aynı" : x.after_per_game < x.before_per_game ? "↓ azaldı" : "↑ arttı"}</td><td class="num">${x.attempts}</td></tr>`).join("")}</table></div>`);
  out.push("</section>");
  $("main").innerHTML = out.join("");
  wire();
}

accountMenu($("acct")).catch(() => {});
try { draw(await api("progress")); } catch (e) { $("main").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
