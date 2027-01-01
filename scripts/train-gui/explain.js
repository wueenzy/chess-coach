// Explains positions and moves in plain Turkish, from facts computed on the board (no engine, no DOM).
// `me` is the colour ("w" or "b") of the player being addressed as "sen".
import { Chess } from "chess.js";

const FILES = "abcdefgh";
export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const foe = (c) => (c === "w" ? "b" : "w");
const sqOf = (f, r) => (f < 0 || f > 7 || r < 1 || r > 8 ? null : FILES[f] + r);
const fileOf = (sq) => FILES.indexOf(sq[0]);
const rankOf = (sq) => Number(sq[1]);
const rel = (sq, c) => (c === "w" ? rankOf(sq) : 9 - rankOf(sq)); // 1 = own back rank
const isDark = (sq) => (fileOf(sq) + rankOf(sq)) % 2 === 1;
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, cp)))) - 1);

// ---- Turkish wording
const LOC = { 1: "deki", 2: "deki", 3: "teki", 4: "teki", 5: "teki", 6: "daki", 7: "deki", 8: "deki" };
const DAT = { 1: "e", 2: "ye", 3: "e", 4: "e", 5: "e", 6: "ya", 7: "ye", 8: "e" };
export const NAME = { p: "piyon", n: "at", b: "fil", r: "kale", q: "vezir", k: "şah" };
const OWN = {
  nom: { p: "piyonun", n: "atın", b: "filin", r: "kalen", q: "vezirin", k: "şahın" },
  acc: { p: "piyonunu", n: "atını", b: "filini", r: "kaleni", q: "vezirini", k: "şahını" },
  dat: { p: "piyonuna", n: "atına", b: "filine", r: "kalene", q: "vezirine", k: "şahına" },
};
const HIS = {
  nom: { p: "piyonu", n: "atı", b: "fili", r: "kalesi", q: "veziri", k: "şahı" },
  acc: { p: "piyonunu", n: "atını", b: "filini", r: "kalesini", q: "vezirini", k: "şahını" },
  dat: { p: "piyonuna", n: "atına", b: "filine", r: "kalesine", q: "vezirine", k: "şahına" },
};
const at = (sq) => `${sq}'${LOC[sq[1]]}`;
const to = (sq) => `${sq}'${DAT[sq[1]]}`;
const cap = (s) => (/^[a-h][1-8]/.test(s) || /^[a-h] hatt/.test(s) ? s : s[0].toLocaleUpperCase("tr") + s.slice(1));
const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ve ${xs.at(-1)}`);
const speaker = (me) => ({
  piece: (p, k = "nom") => (p.color === me ? `${at(p.square)} ${OWN[k][p.type]}` : `rakibin ${at(p.square)} ${HIS[k][p.type]}`),
  who: (c) => (c === me ? "sen" : "rakip"),
  whose: (c) => (c === me ? "senin" : "rakibin"),
});

// ---- board geometry
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const RAYS = { b: DIAG, r: STRAIGHT, q: [...DIAG, ...STRAIGHT] };
export const piecesOf = (c) => c.board().flat().filter(Boolean);

function attacksFrom(c, p) {
  const f = fileOf(p.square), r = rankOf(p.square), out = [];
  if (p.type === "p") return [sqOf(f - 1, r + (p.color === "w" ? 1 : -1)), sqOf(f + 1, r + (p.color === "w" ? 1 : -1))].filter(Boolean);
  if (p.type === "n") return JUMPS.map(([a, b]) => sqOf(f + a, r + b)).filter(Boolean);
  if (p.type === "k") return RAYS.q.map(([a, b]) => sqOf(f + a, r + b)).filter(Boolean);
  for (const [a, b] of RAYS[p.type]) for (let i = 1; i < 8; i++) {
    const s = sqOf(f + a * i, r + b * i);
    if (!s) break;
    out.push(s);
    if (c.get(s)) break;
  }
  return out;
}

// Static exchange: points `by` wins by starting a capture sequence on `sq` (0 if it does not pay).
// Mutates and restores the board, so pass a scratch instance.
export function exchange(c, sq, by) {
  const target = c.get(sq);
  if (!target || target.type === "k") return 0;
  const order = c.attackers(sq, by).map((s) => ({ s, p: c.get(s) })).sort((a, b) => VALUE[a.p.type] - VALUE[b.p.type]);
  for (const { s, p } of order) {
    c.remove(s); c.remove(sq); c.put(p, sq);
    const king = c.findPiece({ type: "k", color: by })[0];
    const legal = !king || !c.isAttacked(king, foe(by));
    const gain = legal ? VALUE[target.type] - exchange(c, sq, foe(by)) : 0;
    c.remove(sq); c.put(target, sq); c.put(p, s);
    if (legal) return Math.max(0, gain);
  }
  return 0;
}

// Pieces of `color` the other side can win right now by simple captures.
export function hanging(fen, color) {
  const c = new Chess(fen);
  return piecesOf(c).filter((p) => p.color === color && p.type !== "k")
    .map((p) => ({ ...p, gain: exchange(c, p.square, foe(color)) }))
    .filter((p) => p.gain > 0).sort((a, b) => b.gain - a.gain);
}

export const balance = (c, color) => piecesOf(c).reduce((s, p) => s + (p.type === "k" ? 0 : VALUE[p.type] * (p.color === color ? 1 : -1)), 0);

// ---- position report: sections of { key, text, why, squares, good } where good = true (for me), false (against me), null
export function describePosition(fen, me) {
  const c = new Chess(fen), scratch = new Chess(fen), say = speaker(me), them = foe(me);
  const men = piecesOf(c), pawns = { w: [], b: [] };
  for (const p of men) if (p.type === "p") pawns[p.color].push(p);
  const heavy = men.reduce((s, p) => s + (/[nbrq]/.test(p.type) ? VALUE[p.type] : 0), 0);
  const endgame = heavy <= 22, move = Number(fen.split(" ")[5]), turn = c.turn();
  const king = (col) => c.findPiece({ type: "k", color: col })[0];
  const sections = [];
  const section = (title, items) => { if (items.length) sections.push({ title, items }); };
  const pro = (col) => col === me; // an advantage of `col`
  const attacks = new Map(men.map((p) => [p.square, attacksFrom(c, p)]));
  const pawnHits = { w: new Set(pawns.w.flatMap((p) => attacks.get(p.square))), b: new Set(pawns.b.flatMap((p) => attacks.get(p.square))) };

  // --- threats and loose pieces
  const loose = { w: hanging(fen, "w"), b: hanging(fen, "b") };
  const tactics = [];
  for (const col of [me, them]) for (const p of loose[col].filter((x) => x.type !== "p" || x.gain >= 1).slice(0, 4)) {
    const toMove = turn === col;
    tactics.push({
      key: `hang-${col}-${p.square}`, good: !pro(col), squares: [p.square, ...c.attackers(p.square, foe(col))],
      text: cap(`${say.piece(p)} saldırı altında ve ${c.attackers(p.square, col).length ? "yeterince korunmuyor" : "korumasız"}.`),
      why: col === me
        ? (toMove ? "Sıra sende: hamlen bunu çözmüyorsa taş gidebilir." : "Sıra rakipte: şimdi alabilir.")
        : (toMove ? "Rakip bunu çözmek zorunda." : "Sıra sende: almak iyi mi, kontrol et."),
    });
  }
  for (const p of men) {
    if (p.type === "k") continue;
    // A target counts if it can be won, or if its only defenders are other targets of the same attack.
    const seen = attacks.get(p.square).map((s) => c.get(s) && { ...c.get(s), square: s }).filter((t) => t && t.color !== p.color && t.type !== "p");
    const sure = seen.filter((t) => t.type === "k" || loose[t.color].some((x) => x.square === t.square));
    const hit = !sure.length || loose[p.color].some((x) => x.square === p.square) ? [] : seen.filter((t) => sure.includes(t) || c.attackers(t.square, t.color).every((d) => sure.some((x) => x.square === d)));
    if (hit.length >= 2) tactics.push({
      key: `fork-${p.color}-${p.square}`, good: pro(p.color), squares: [p.square, ...hit.map((t) => t.square)],
      text: cap(`${say.piece(p)} aynı anda ${list(hit.map((t) => `${t.square} (${NAME[t.type]})`))} karelerine saldırıyor: çatal.`),
      why: "Tek hamleyle iki taşı birden kurtarmak zordur. Şahlı ya da karşı tehditli bir kaçış aranır.",
    });
  }
  for (const p of men) for (const [a, b] of RAYS[p.type] ?? []) {
    const seen = [];
    for (let i = 1; i < 8 && seen.length < 2; i++) {
      const s = sqOf(fileOf(p.square) + a * i, rankOf(p.square) + b * i);
      if (!s) break;
      if (c.get(s)) seen.push({ ...c.get(s), square: s });
    }
    const [x, y] = seen;
    if (!y || y.color === p.color) continue;
    if (x.color !== p.color && x.type !== "p" && VALUE[y.type] > VALUE[x.type] && VALUE[y.type] > VALUE[p.type]) tactics.push({
      key: `pin-${p.square}-${x.square}`, good: pro(p.color), squares: [p.square, x.square, y.square],
      text: cap(`${say.piece(x)} ${{ k: "şaha", q: "vezire", r: "kaleye" }[y.type]} çivili (${at(p.square)} ${NAME[p.type]} yüzünden).`),
      why: y.type === "k" ? "Bu taş hattı terk edemez, koruma görevi de sahte olabilir." : "Bu taş oynarsa arkasındaki daha değerli taş gider.",
    });
    const juicy = y.type === "k" || VALUE[y.type] > VALUE[p.type] || (VALUE[y.type] >= 3 && !c.attackers(y.square, y.color).length);
    if (x.color === p.color && x.type !== "p" && x.type !== "k" && juicy) tactics.push({
      key: `disc-${p.square}-${y.square}`, good: pro(p.color), squares: [p.square, x.square, y.square],
      text: cap(`${say.piece(x)} çekilirse ${at(p.square)} ${NAME[p.type]}, ${say.piece(y, "dat")} saldırır: açılan hat.`),
      why: p.color === me ? "Öndeki taşı şahla ya da tehditle çekebilirsen iki tehdit birden doğar." : "Öndeki taş şah çekerek açılırsa arkadakini kurtaramazsın.",
    });
  }
  for (const col of [me, them]) {
    const bare = men.filter((p) => p.color === col && /[nbrq]/.test(p.type) && !c.attackers(p.square, col).length && !loose[col].some((x) => x.square === p.square));
    if (bare.length) tactics.push({
      key: `bare-${col}-${bare.map((p) => p.square)}`, good: pro(col) ? false : true, squares: bare.map((p) => p.square),
      text: cap(`${say.whose(col)} korumasız ${bare.length > 1 ? "taşları" : "taşı"}${col === me && bare.length > 1 ? "n" : col === me ? "n" : ""}: ${list(bare.map((p) => `${p.square} (${NAME[p.type]})`))}.`),
      why: "Şu an saldırı yok, ama çatal ve çifte saldırıların hedefi hep korumasız taşlardır.",
    });
  }
  section("Tehditler ve korumasız taşlar", tactics);

  // --- material
  const material = [], diff = balance(c, me);
  const count = (col, t) => men.filter((p) => p.color === col && p.type === t).length;
  const extra = (col) => ["q", "r", "b", "n", "p"].map((t) => [t, count(col, t) - count(foe(col), t)]).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${NAME[t]}`);
  const [mine, his] = [extra(me), extra(them)];
  material.push(diff === 0 && !mine.length
    ? { key: "mat", good: null, squares: [], text: "Malzeme eşit." }
    : { key: `mat${diff}`, good: diff === 0 ? null : diff > 0, squares: [], text: diff === 0 ? `Malzeme dengede, ama farklı: sende fazladan ${list(mine)}, rakipte ${list(his)}.` : `${diff > 0 ? "Sen" : "Rakip"} ${Math.abs(diff)} puan önde (${diff > 0 ? `fazlan: ${list(mine)}${his.length ? `; rakibin fazlası: ${list(his)}` : ""}` : `fazlası: ${list(his)}${mine.length ? `; senin fazlan: ${list(mine)}` : ""}`}).`,
      why: Math.abs(diff) >= 2 ? (diff > 0 ? "Öndeyken taş değiş, piyon değişme; rakibin karşı oyununu kes." : "Gerideyken taş değiştirme, piyon değiş; oyunu karışık tut.") : undefined });
  for (const col of [me, them]) if (count(col, "b") >= 2 && count(foe(col), "b") < 2) material.push({
    key: `pair-${col}`, good: pro(col), squares: men.filter((p) => p.color === col && p.type === "b").map((p) => p.square),
    text: `Fil çifti ${col === me ? "sende" : "rakipte"}.`, why: "İki fil açık konumlarda güçlüdür; piyonlar değiştikçe değeri artar.",
  });
  if (["w", "b"].every((x) => count(x, "b") === 1)) {
    const [x, y] = men.filter((p) => p.type === "b");
    if (isDark(x.square) !== isDark(y.square)) material.push({ key: "opp-b", good: null, squares: [x.square, y.square], text: "Filler zıt renkli.", why: endgame ? "Oyun sonunda beraberlik eğilimi yüksektir." : "Oyun ortasında saldıran taraf fiilen bir taş fazla oynar." });
  }
  section("Malzeme", material);

  // --- king safety
  const kings = [];
  for (const col of [me, them]) {
    const k = king(col), f = fileOf(k), home = rel(k, col) <= 2;
    if (endgame) {
      const d = Math.max(Math.abs(f - 3.5), Math.abs(rankOf(k) - 4.5));
      if (d <= 1.5) kings.push({ key: `kact-${col}`, good: pro(col), squares: [k], text: cap(`${say.whose(col)} ${col === me ? OWN.nom.k : HIS.nom.k} merkezde ve aktif.`), why: "Oyun sonunda şah saldıran bir taştır." });
      else if (home) kings.push({ key: `kpas-${col}`, good: !pro(col), squares: [k], text: cap(`${say.whose(col)} ${col === me ? OWN.nom.k : HIS.nom.k} hâlâ arka sıralarda.`), why: "Oyun sonunda şahı merkeze yürütmek genelde ilk iştir." });
      continue;
    }
    const near = [f - 1, f, f + 1].filter((x) => x >= 0 && x < 8);
    const shield = pawns[col].filter((p) => near.includes(fileOf(p.square)) && rel(p.square, col) - rel(k, col) >= 1 && rel(p.square, col) - rel(k, col) <= 2);
    const open = near.filter((x) => !pawns[col].some((p) => fileOf(p.square) === x));
    const zone = new Set([k, ...attacks.get(k)]);
    const eyes = men.filter((p) => p.color !== col && /[nbrq]/.test(p.type) && attacks.get(p.square).some((s) => zone.has(s)));
    const label = col === me ? "Şahın" : "Rakibin şahı";
    if (f >= 3 && f <= 5 && home && move > 8) kings.push({ key: `kcen-${col}`, good: !pro(col), squares: [k], text: `${label} hâlâ merkezde${open.length ? ` ve ${list(open.map((x) => FILES[x]))} hattında önünde piyon yok` : ""}.`, why: col === me ? "Merkez açılırsa şah çekişlere ve çivilere açık kalırsın. Rok önceliğin olabilir." : "Merkezi açmak ve hat bulmak sana yarar." });
    else if (home && shield.length <= 1) kings.push({ key: `kshield-${col}`, good: !pro(col), squares: [k], text: `${col === me ? "Şahının" : "Rakip şahın"} önündeki piyon kalkanı zayıf (${shield.length} piyon).`, why: "Vezir ve kaleler bu tarafa gelebilirse saldırı hızlı olur." });
    else if (home && shield.length >= 3) kings.push({ key: `ksafe-${col}`, good: pro(col), squares: shield.map((p) => p.square), text: `${label} üç piyonun arkasında, güvende.`, why: "Arka sıra matına dikkat: zamanı gelince bir kaçış karesi aç." });
    if (eyes.length >= 2) kings.push({ key: `keyes-${col}-${eyes.length}`, good: !pro(col), squares: [k, ...eyes.map((p) => p.square)], text: `${col === me ? "Şahının" : "Rakip şahın"} çevresine ${eyes.length} taş bakıyor: ${list(eyes.map((p) => `${p.square} (${NAME[p.type]})`))}.`, why: col === me ? "Bir savunmacı getir ya da saldıran taşı değiş." : "Bir taş daha katabilirsen fedalar ve mat tehditleri çıkar." });
  }
  section("Şah güvenliği", kings);

  // --- pawn structure
  const structure = [];
  for (const col of [me, them]) {
    const own = pawns[col], his = pawns[foe(col)];
    const on = (f) => own.filter((p) => fileOf(p.square) === f);
    const facing = (f, r) => his.some((p) => fileOf(p.square) === f && rel(p.square, col) > r);
    const passed = own.filter((p) => ![-1, 0, 1].some((d) => facing(fileOf(p.square) + d, rel(p.square, col))) && !on(fileOf(p.square)).some((q) => rel(q.square, col) > rel(p.square, col)));
    const isolated = own.filter((p) => !on(fileOf(p.square) - 1).length && !on(fileOf(p.square) + 1).length);
    const doubled = [...Array(8).keys()].filter((f) => on(f).length > 1);
    const backward = own.filter((p) => {
      const f = fileOf(p.square), r = rel(p.square, col), stop = sqOf(f, rankOf(p.square) + (col === "w" ? 1 : -1));
      return !isolated.includes(p) && r <= 4 && ![...on(f - 1), ...on(f + 1)].some((q) => rel(q.square, col) <= r) && pawnHits[foe(col)].has(stop) && !his.some((q) => fileOf(q.square) === f);
    });
    const W = cap(say.whose(col)), n = (one, many, xs) => (xs.length > 1 ? many : one);
    const poss = (xs) => (col === me ? n("piyonun", "piyonların", xs) : n("piyonu", "piyonları", xs));
    if (passed.length) structure.push({ key: `passed-${col}-${passed.map((p) => p.square)}`, good: pro(col), squares: passed.map((p) => p.square), text: `${W} geçer ${poss(passed)}: ${list(passed.map((p) => p.square))}.`, why: col === me ? "Önünde onu durduracak piyon yok. Taşlar değiştikçe değeri artar; arkasına kale koy." : "Önünü bir taşla (en iyisi at) kapat, ilerlemesine izin verme." });
    if (isolated.length) structure.push({ key: `iso-${col}-${isolated.map((p) => p.square)}`, good: !pro(col), squares: isolated.map((p) => p.square), text: `${W} izole ${poss(isolated)}: ${list(isolated.map((p) => p.square))}.`, why: "Yanında piyon olmadığı için onu taşlar korumak zorunda; önündeki kare de zayıftır." });
    if (doubled.length) structure.push({ key: `dbl-${col}-${doubled}`, good: !pro(col), squares: doubled.flatMap((f) => on(f).map((p) => p.square)), text: `${W} ${list(doubled.map((f) => FILES[f]))} hattında çift ${col === me ? "piyonun" : "piyonu"} var.`, why: "Birbirini koruyamazlar, ama komşu hattı kaleye açmış olabilirler." });
    if (backward.length) structure.push({ key: `back-${col}-${backward.map((p) => p.square)}`, good: !pro(col), squares: backward.map((p) => p.square), text: `${W} geri kalmış ${poss(backward)}: ${list(backward.map((p) => p.square))}.`, why: "İlerlerse alınır, durursa açık hattan baskı görür." });
  }
  section("Piyon yapısı", structure);

  // --- files
  const lines = [];
  if (men.some((p) => p.type === "r" || p.type === "q")) for (let f = 0; f < 8; f++) {
    const has = (col) => pawns[col].some((p) => fileOf(p.square) === f);
    const rooks = (col) => men.filter((p) => p.color === col && (p.type === "r" || p.type === "q") && fileOf(p.square) === f);
    if (!has("w") && !has("b")) {
      const a = rooks(me).filter((p) => p.type === "r"), b = rooks(them).filter((p) => p.type === "r");
      if (a.length !== b.length) lines.push({ key: `open-${f}-${a.length > b.length}`, good: a.length > b.length, squares: [...a, ...b].map((p) => p.square), text: `${FILES[f]} hattı açık ve ${a.length > b.length ? "senin" : "rakibin"} elinde.`, why: a.length > b.length ? "Hedef 7. sıraya girmek ya da ikinci kaleyi de buraya getirmek." : "Kaleni karşısına koyup değişim teklif edebilirsin." });
      else if (!a.length) lines.push({ key: `open-${f}`, good: null, squares: [], text: `${FILES[f]} hattı açık ve sahipsiz.`, why: "İlk kaleyi koyan taraf hattı alır." });
    } else for (const col of [me, them]) if (!has(col) && has(foe(col)) && rooks(col).some((p) => p.type === "r")) {
      const target = pawns[foe(col)].filter((p) => fileOf(p.square) === f).at(col === "w" ? 0 : -1);
      lines.push({ key: `half-${col}-${f}`, good: pro(col), squares: [...rooks(col).map((p) => p.square), target.square], text: cap(`${say.whose(col)} ${col === me ? "kalen" : "kalesi"} yarı açık ${FILES[f]} hattında, ${target.square} piyonuna bakıyor.`), why: "Yarı açık hatta plan, o piyona baskı yapıp savunmacıları bağlamaktır." });
    }
  }
  for (const p of men) if (p.type === "r" && rel(p.square, p.color) === 7) lines.push({ key: `sev-${p.square}`, good: pro(p.color), squares: [p.square], text: cap(`${say.piece(p)} 7. sırada.`), why: "Piyonlara arkadan saldırır, şahı arka sıraya hapseder." });
  section("Hatlar ve kaleler", lines);

  // --- pieces
  const activity = [], ideal = { n: 5, b: 7, r: 8, q: 13 }, back = { w: "1", b: "8" };
  const rate = (p) => attacks.get(p.square).filter((s) => c.get(s)?.color !== p.color && !pawnHits[foe(p.color)].has(s)).length;
  const strong = (sq, col) => rel(sq, col) >= 4 && rel(sq, col) <= 6 && pawnHits[col].has(sq) && !pawns[foe(col)].some((q) => Math.abs(fileOf(q.square) - fileOf(sq)) === 1 && rel(q.square, col) > rel(sq, col));
  let worstMine = null;
  for (const col of [me, them]) {
    const own = men.filter((p) => p.color === col && ideal[p.type]);
    for (const p of own.filter((x) => /[nb]/.test(x.type) && strong(x.square, col))) activity.push({ key: `post-${p.square}`, good: pro(col), squares: [p.square], text: cap(`${say.piece(p)} ileri karakolda.`), why: "Piyon destekli ve hiçbir piyon onu kovamaz. " + (col === me ? "Böyle bir taşı kolay değişme." : "Bu taşı bir taşınla değişmeyi düşün.") });
    for (const p of own.filter((x) => x.type === "n" && !strong(x.square, col))) {
      const goal = attacks.get(p.square).find((s) => !c.get(s) && strong(s, col) && c.attackers(s, foe(col)).every((a) => VALUE[c.get(a).type] >= 3));
      if (goal) activity.push({ key: `goal-${p.square}-${goal}`, good: pro(col), squares: [p.square, goal], text: cap(`${say.piece(p)} için ${goal} iyi bir hedef kare.`), why: "Piyon destekli ve rakip piyonla kovamaz." });
    }
    for (const p of own.filter((x) => x.type === "b")) {
      const same = pawns[col].filter((q) => isDark(q.square) === isDark(p.square));
      if (same.length >= 4 && same.filter((q) => "cdef".includes(q.square[0])).length >= 2 && p.square[1] !== back[col] && rate(p) <= 5) activity.push({ key: `badb-${p.square}`, good: !pro(col), squares: [p.square, ...same.map((q) => q.square)], text: cap(`${say.piece(p)} “kötü fil”: ${same.length} piyon onunla aynı renkte.`), why: col === me ? "Piyonlarını diğer renge koy ya da bu fili değiş." : "Değişme: bu fil rakibe yük." });
    }
    const worst = own.filter((p) => p.type !== "q" && !(p.type === "r" && move <= 15)).map((p) => ({ ...p, score: rate(p) / ideal[p.type] - (p.type !== "r" && p.square[1] === back[col] ? 0.15 : 0) })).sort((a, b) => a.score - b.score)[0];
    if (worst && worst.score < 0.5) {
      if (col === me) worstMine = worst;
      const n = rate(worst);
      activity.push({ key: `worst-${worst.square}`, good: !pro(col), squares: [worst.square], text: cap(`${col === me ? "en pasif taşın" : "rakibin en pasif taşı"}: ${worst.square} (${NAME[worst.type]}), ${n ? `gidebileceği ${n} güvenli kare var` : "gidecek güvenli karesi yok"}.`), why: col === me ? "Taktik yokken plan arıyorsan önce bu taşı iyileştir." : "O taş oyuna girmeden harekete geçmek sana yarar." });
    }
  }
  section("Taşların yeri", activity);

  // --- development, centre, space
  const space = [];
  if (move <= 15) for (const col of [me, them]) {
    const asleep = men.filter((p) => p.color === col && /[nb]/.test(p.type) && p.square[1] === back[col] && (p.type === "n" ? "bg" : "cf").includes(p.square[0]));
    if (asleep.length >= 2) space.push({ key: `dev-${col}-${asleep.length}`, good: !pro(col), squares: asleep.map((p) => p.square), text: cap(`${say.whose(col)} ${asleep.length} hafif ${col === me ? "taşın" : "taşı"} hâlâ başlangıç karesinde.`), why: col === me ? "Saldırıdan önce bunları çıkar ve rok at." : "Gelişmesini bitirmeden konumu açmak sana yarar." });
  }
  const centre = (col) => pawns[col].filter((p) => ["d4", "e4", "d5", "e5"].includes(p.square)).length;
  if (!endgame && centre(me) !== centre(them)) space.push({ key: `cen-${centre(me) > centre(them)}`, good: centre(me) > centre(them), squares: ["d4", "e4", "d5", "e5"], text: `Merkezde ${centre(me) > centre(them) ? "senin piyonların" : "rakibin piyonları"} üstün (${centre(me)}-${centre(them)}).`, why: centre(me) > centre(them) ? "Merkez piyonları taşlarına kare verir; onları koruyarak ilerle." : "Merkeze c ya da f piyonuyla vurup kırmayı düşün." });
  const reach = (col) => new Set(men.filter((p) => p.color === col && p.type !== "k").flatMap((p) => attacks.get(p.square)).filter((s) => rel(s, col) >= 5)).size;
  const [ra, rb] = [reach(me), reach(them)];
  if (!endgame && Math.abs(ra - rb) >= 6) space.push({ key: `space-${ra > rb}`, good: ra > rb, squares: [], text: `${ra > rb ? "Senin" : "Rakibin"} daha çok alan${ra > rb ? "ın" : "ı"} var (karşı yarıda ${ra} kareye karşı ${rb}).`, why: ra > rb ? "Alan üstünlüğünde gereksiz değişimlerden kaçın, rakip sıkışık kalsın." : "Sıkışıkken taş değişimi seni rahatlatır." });
  section("Gelişim, merkez, alan", space);

  // --- what to think about, most urgent first
  const plan = [], add = (text, squares = []) => plan.push({ key: `plan-${text}`, text, squares, good: null });
  const [m, h] = [loose[me], loose[them]];
  if (c.inCheck() && turn === me) add("Önce şahı karşıla: kaç, kapat ya da şah çeken taşı al.", [king(me)]);
  if (m.length) add(`İlk iş: ${list(m.slice(0, 2).map((p) => `${at(p.square)} ${OWN.acc[p.type]}`))} güvene al, ya da daha büyük bir tehditle karşılık ver.`, m.map((p) => p.square));
  if (h.length && turn === me) add(`${list(h.slice(0, 2).map((p) => `${p.square} (${NAME[p.type]})`))} alınabilir görünüyor. Almadan önce rakibin ara hamlesini kontrol et.`, h.map((p) => p.square));
  if (diff >= 2) add("Malzeme öndesin: taş değişimi teklif et ve rakibin tek aktif taşını etkisizleştir.");
  if (diff <= -2) add("Malzeme geridesin: taşları tahtada tut, rakip şaha ya da zayıf piyona karşı oyun ara.");
  if (!endgame && kings.some((x) => x.key === `kcen-${me}`) && /[KQ]/.test(fen.split(" ")[2].replace(me === "w" ? /[kq]/g : /[KQ]/g, "").toUpperCase())) add("Rok hakkın duruyor. Merkez açılmadan şahını kenara al.", [king(me)]);
  const weak = structure.filter((x) => new RegExp(`^(iso|back)-${them}`).test(x.key))[0];
  if (weak) add(`Kalıcı hedefin: ${list(weak.squares)}. Bir kale ya da ikinci bir taşla baskıyı artır.`, weak.squares);
  const run = structure.find((x) => x.key.startsWith(`passed-${me}`));
  if (run) add(`Geçer ${run.squares.length > 1 ? "piyonlarını" : "piyonunu"} (${list(run.squares)}) destekle ve ilerlet.`, run.squares);
  if (worstMine && !m.length) add(`${at(worstMine.square)} ${OWN.acc[worstMine.type]} daha iyi bir kareye taşımayı düşün.`, [worstMine.square]);
  if (endgame && kings.some((x) => x.key === `kpas-${me}`)) add("Şahını merkeze yürüt.", [king(me)]);
  section("Ne düşünmelisin", plan.slice(0, 4));
  return sections;
}

// What a move changed in the position report: { gone, fresh }
export function positionChanges(before, after, me) {
  const flat = (fen) => describePosition(fen, me).filter((s) => !/Ne düşün|Malzeme/.test(s.title)).flatMap((s) => s.items);
  const a = flat(before), b = flat(after);
  return { fresh: b.filter((x) => !a.some((y) => y.key === x.key)), gone: a.filter((x) => !b.some((y) => y.key === x.key)) };
}

// ---- moves
// Facts about one move, as short phrases in the third person ("...yapar").
export function describeMove(fen, san, me) {
  const c = new Chess(fen), m = c.move(san), say = speaker(me), us = m.color, them = foe(us), out = [];
  const after = m.after, p = { type: m.promotion ?? m.piece, color: us, square: m.to };
  if (c.isCheckmate()) return ["mat eder"];
  const h0 = hanging(fen, us), h1 = hanging(after, us);
  const t0 = hanging(fen, them), t1 = hanging(after, them);
  if (/O-O/.test(m.san)) out.push("rok atıp şahı güvene alır, kaleyi oyuna sokar");
  if (m.isEnPassant?.()) out.push("geçerken alır");
  else if (m.captured) {
    const won = exchange(new Chess(fen), m.to, us), victim = say.piece({ type: m.captured, color: them, square: m.to }, "acc");
    out.push(won >= VALUE[m.captured] ? `${victim} karşılıksız alır` : won > 0 ? `${victim} alır ve ${won} puan kazanır` : VALUE[m.captured] === VALUE[m.piece] ? `${NAME[m.captured]} değişimi yapar` : `${victim} alır`);
  }
  if (m.promotion) out.push(`${NAME[m.promotion]} çıkar`);
  if (c.inCheck()) out.push("şah çeker");
  if (h0.some((x) => x.square === m.from) && !h1.some((x) => x.square === m.to) && !m.captured) out.push(`saldırı altındaki ${NAME[m.piece] === "at" ? "atı" : HIS.acc[m.piece].replace(/sini$/, "yi").replace(/([ıiuü])n[ıiuü]$/, "$1")} kurtarır`);
  const saved = h0.filter((x) => x.square !== m.from && !h1.some((y) => y.square === x.square) && c.get(x.square)?.color === us);
  if (saved.length) out.push(`${list(saved.slice(0, 2).map((x) => say.piece(x, "acc")))} korur`);
  const hits = t1.filter((x) => !t0.some((y) => y.square === x.square) && x.type !== "p");
  const pawnHits = t1.filter((x) => !t0.some((y) => y.square === x.square) && x.type === "p");
  const fork = positionChanges(fen, after, us).fresh.find((x) => x.key === `fork-${us}-${m.to}`);
  if (fork) out.push(`${list(fork.squares.slice(1).map((s) => say.piece({ ...c.get(s), square: s }, "dat")))} birden saldırır (çatal)`);
  else if (hits.length >= 2) out.push(`${list(hits.map((x) => say.piece(x, "dat")))} birden saldırır`);
  else if (hits.length) out.push(`${say.piece(hits[0], "dat")} saldırır`);
  else if (pawnHits.length) out.push(`${say.piece(pawnHits[0], "dat")} baskı yapar`);
  const { fresh, gone } = positionChanges(fen, after, us);
  const has = (re) => fresh.find((x) => re.test(x.key));
  const home = us === "w" ? "1" : "8";
  if (/[nb]/.test(m.piece) && m.from[1] === home && (m.piece === "n" ? "bg" : "cf").includes(m.from[0]) && !m.captured) out.push("taş geliştirir");
  if (has(new RegExp(`^post-${m.to}`))) out.push(`taşı kovulamayacağı bir ileri karakola koyar`);
  if (m.piece === "r" && has(new RegExp(`^open-${fileOf(m.to)}-true|^half-${us}-${fileOf(m.to)}`))) out.push(`kaleyi ${m.to[0]} hattına yerleştirir`);
  if (m.piece === "r" && rel(m.to, us) === 7) out.push("kaleyi 7. sıraya sokar");
  if (has(new RegExp(`^passed-${us}`)) && m.piece === "p") out.push("geçer piyon yaratır ya da ilerletir");
  if (has(new RegExp(`^(iso|dbl|back)-${them}`)) && m.captured) out.push("rakibin piyon yapısını bozar");
  if (gone.some((x) => /^pin-/.test(x.key) && !x.good) && !fresh.some((x) => /^pin-/.test(x.key) && !x.good)) out.push("çividen kurtulur");
  if (!out.length && m.piece === "p") out.push(["c4", "d4", "e4", "c5", "d5", "e5"].includes(m.to) ? "merkezde alan alır" : m.to[0] < "d" ? "vezir kanadında alan alır" : m.to[0] > "e" ? (rel(m.to, us) === 3 ? "şahına kaçış karesi açar ya da bir kareyi kapatır" : "şah kanadında alan alır") : "merkezi destekler");
  if (!out.length) {
    const b = new Chess(fen), was = attacksFrom(b, { ...b.get(m.from), square: m.from }).length, now = attacksFrom(c, p).length;
    out.push(m.piece === "k" ? "şahı yeniden konumlar" : now > was ? "taşı daha çok kareye bakan bir yere koyar" : `${NAME[m.piece]} ile ${to(m.to)} geçer`);
  }
  const left = h1.filter((x) => x.gain >= 1 && !(x.type === "p" && h1[0].type !== "p"));
  // In check, the opponent may not have time to take.
  if (left.length && !c.inCheck()) out.push(`ama ${list(left.slice(0, 2).map((x) => say.piece(x, "acc")))} saldırı altında bırakır`);
  return out;
}

// Material balance change for `color` along a line, read at its last quiet position:
// an engine line can stop in the middle of an exchange. gain is null when no quiet point exists.
export function lineResult(fen, sans, color) {
  const c = new Chess(fen), start = balance(c, color), stops = [];
  for (const s of sans) { try { const m = c.move(s); stops.push({ fen: c.fen(), gain: balance(c, color) - start, captured: m.captured }); } catch { break; } }
  if (c.isCheckmate()) return { gain: stops.at(-1).gain, mate: foe(c.turn()) };
  const quiet = stops.findLast((x) => !["w", "b"].some((side) => hanging(x.fen, side).some((p) => p.gain >= 2)));
  return { gain: quiet ? quiet.gain : null, mate: null };
}

const points = (n) => (n === 1 ? "bir piyonluk" : `${n} puanlık`);
// One sentence on where an engine line leads.
export function lineIdea(fen, sans, me) {
  const c = new Chess(fen), us = c.turn();
  const facts = describeMove(fen, sans[0], me).filter((x) => !x.startsWith("ama ")).slice(0, 2).join(", ");
  const r = lineResult(fen, sans, us), who = us === me ? "sen" : "rakip";
  const tail = r.mate ? (r.mate === me ? "Sonu mat, sen kazanıyorsun." : "Sonu mat, rakip kazanıyor.") : r.gain != null && r.gain >= 1 ? `Devamında ${who} ${points(r.gain)} malzeme kazan${us === me ? "ıyorsun" : "ıyor"}.` : r.gain != null && r.gain <= -1 ? `Devamında ${who} ${points(-r.gain)} malzeme ver${us === me ? "iyorsun" : "iyor"}.` : "";
  return `${cap(facts)}. ${tail}`.trim();
}

export const CLASS_TR = { blunder: "ağır hata", mistake: "hata", inaccuracy: "küçük hata" };
export const classify = (loss) => (loss >= 30 ? "blunder" : loss >= 20 ? "mistake" : loss >= 10 ? "inaccuracy" : null);

// Name, description and the question that prevents it.
export const KINDS = {
  ignored: ["Saldırıdaki taşı unuttun", "Taşın zaten saldırı altındaydı, hamlen başka bir şeyle ilgiliydi.", "Şu an hangi taşlarım saldırı altında?"],
  hung: ["Rakibin alışını görmedin", "Hamlenden sonra rakip bir taş ya da piyon alıyor.", "Bu hamleden sonra rakip neyi alabilir?"],
  check: ["Rakibin şahını görmedin", "Cevap şahla geliyor ve arkasından bir şey kaybediyorsun.", "Bu hamleden sonra rakibin hangi şahları var?"],
  missed: ["Kendi fırsatını kaçırdın", "Rakibin cevabı sakin; senin zorlayıcı bir hamlen vardı.", "Benim şahlarım, alışlarım ve tehditlerim neler?"],
  plan: ["Plan hatası", "Ortada alış ya da şah yok; konumu yanlış değerlendirdin.", "En kötü duran taşım hangisi, onu nasıl iyileştiririm?"],
};

// Why a move was wrong. Categories drive the personal profile.
export function errorKind(fen, san, reply, best) {
  const c = new Chess(fen), us = c.turn();
  const m = c.move(san);
  const before = hanging(fen, us).filter((x) => x.gain >= 2), after = hanging(m.after, us).filter((x) => x.gain >= 2);
  const r = reply ? new Chess(m.after).move(reply) : null;
  const still = after.find((x) => before.some((y) => y.square === x.square));
  if (still) return "ignored";
  if (r && (r.san.includes("#") || r.san.includes("+"))) return "check";
  // Taking back in an even trade wins nothing.
  const evenTrade = r && m.captured && r.to === m.to && VALUE[m.captured] >= VALUE[m.promotion ?? m.piece];
  if (r ? r.captured && !evenTrade : after.length) return "hung";
  if (best && /[x+#]/.test(best)) return "missed";
  return "plan";
}

// Commentary on a played move. winBefore/winAfter are the mover's chances; reply is the best answer line (SAN).
export function judgeMove({ fen, san, winBefore, winAfter, reply = [], me, seconds }) {
  const c = new Chess(fen), us = c.turn(), mine = us === me, say = speaker(me), m = c.move(san);
  const loss = Math.max(0, winBefore - winAfter), cls = classify(loss);
  const facts = describeMove(fen, san, me);
  const out = [`${cap(facts.join(", "))}.`];
  if (!cls) return { cls, loss, paras: out };
  out.unshift(`${mine ? "Bu" : "Rakipten"} ${CLASS_TR[cls]}: ${mine ? "kazanma şansın" : "rakibin kazanma şansı"} %${Math.round(winBefore)} → %${Math.round(winAfter)}.`);
  if (reply[0]) {
    const r = describeMove(m.after, reply[0], me).filter((x) => !x.startsWith("ama ")).slice(0, 2).join(", ");
    out.push({ san: reply[0], color: foe(us), before: mine ? "Rakibin cevabı" : "Cezası", after: `: ${r}.` });
  }
  const res = reply.length ? lineResult(m.after, reply, us) : { gain: 0 };
  const net = res.gain == null ? null : res.gain + balance(c, us) - balance(new Chess(fen), us);
  if (res.mate && res.mate !== us) out.push("Devamı mat.");
  else if (reply.length > 1 && net != null && net <= -1) out.push(`Hamleden önceki konuma göre toplam kayıp yaklaşık ${-net} puan.`);
  const before = hanging(fen, us).filter((x) => x.gain >= 2), after = hanging(m.after, us).filter((x) => x.gain >= 2);
  const still = after.find((x) => before.some((y) => y.square === x.square));
  if (still && mine) out.push(`Asıl ders: ${say.piece(still)} bu hamleden önce de saldırı altındaydı. Hamlen bunu çözmedi.`);
  else if (net != null && net > -1 && !res.mate) {
    const { fresh, gone } = positionChanges(fen, m.after, me);
    const bad = fresh.filter((x) => x.good === !mine && !/^(hang|bare)/.test(x.key)), lost = gone.filter((x) => x.good === mine && !/^(hang|bare)/.test(x.key));
    if (bad[0]) out.push(`Konumsal bedeli: ${bad[0].text}`);
    else if (lost[0]) out.push(`Bu hamleyle kaybolan: ${lost[0].text}`);
    else out.push("Hemen malzeme gitmiyor; sorun zaman ya da taşların uyumu. Motorun hattıyla karşılaştır.");
  }
  if (mine && seconds != null && seconds < 5) out.push(`Bu hamleyi ${Math.round(seconds)} saniyede oynadın.`);
  return { cls, loss, paras: out };
}
