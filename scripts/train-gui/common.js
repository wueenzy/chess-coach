// Helpers shared by the training and analysis pages.
export const $ = (id) => document.getElementById(id);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const san = (s, color) => `<span class="san">${/^[KQRBN]/.test(s) ? `<img src="/pieces/${color}${s[0]}.svg" alt="${s[0]}">${esc(s.slice(1))}` : esc(s)}</span>`;

export const TEMPO = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", classical: "Klasik", daily: "Günlük" };

// ---- sound: short synthesized wood knocks and chimes
let audio, soundOn = localStorage.getItem("sound") !== "off";
function tone(freq, at, dur, gain, type = "sine") {
  const t = audio.currentTime + at, o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t); o.stop(t + dur);
}
function knock(at, freq, gain) {
  const n = audio.createBufferSource(), len = audio.sampleRate * 0.05, buf = audio.createBuffer(1, len, audio.sampleRate);
  buf.getChannelData(0).forEach((_, i, a) => { a[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4; });
  const f = audio.createBiquadFilter(), g = audio.createGain();
  f.type = "bandpass"; f.frequency.value = freq * 4; g.gain.value = gain;
  n.buffer = buf;
  n.connect(f).connect(g).connect(audio.destination);
  n.start(audio.currentTime + at);
  tone(freq, at, 0.07, gain * 0.5, "triangle");
}
export function sound(name) {
  // Browsers only allow audio after the first click on the page.
  if (!soundOn || !navigator.userActivation?.hasBeenActive) return;
  audio ??= new AudioContext();
  ({
    move: () => knock(0, 230, 0.7),
    capture: () => { knock(0, 330, 0.9); knock(0.045, 210, 0.7); },
    check: () => { knock(0, 260, 0.7); tone(740, 0.02, 0.18, 0.09); },
    good: () => { tone(659, 0.12, 0.2, 0.1); tone(988, 0.22, 0.35, 0.1); },
    bad: () => { tone(196, 0.1, 0.25, 0.12, "triangle"); tone(147, 0.22, 0.35, 0.12, "triangle"); },
  })[name]?.();
}

export function soundButton(button) {
  const draw = () => button.classList.toggle("off", !soundOn);
  button.onclick = () => { soundOn = !soundOn; localStorage.setItem("sound", soundOn ? "on" : "off"); draw(); sound("move"); };
  draw();
}

export const api = async (name, body = {}) => {
  let r;
  try {
    r = await (await fetch("/api/" + name, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  } catch { throw new Error("Antrenman sunucusuna ulaşılamıyor. Terminalde yeniden başlat: npm run gui"); }
  if (r.error) throw new Error(r.error);
  return r;
};

// Player strip: name, rating, captured pieces and material lead.
export function playerStrip(chess, color, name, rating) {
  const START = { p: 8, n: 2, b: 2, r: 2, q: 1 }, VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const left = { w: {}, b: {} }, foe = color === "w" ? "b" : "w";
  let lead = 0;
  for (const p of chess.board().flat()) if (p && p.type !== "k") {
    left[p.color][p.type] = (left[p.color][p.type] ?? 0) + 1;
    lead += VALUE[p.type] * (p.color === color ? 1 : -1);
  }
  const taken = Object.keys(START).map((t) => `<i class="${foe}${t.toUpperCase()}"></i>`.repeat(Math.max(0, START[t] - (left[foe][t] ?? 0))).replace("<i class=\"", "<i class=\"gap ")).join("");
  return `<div class="avatar ${color}K"></div><div><div><span class="name">${esc(name)}</span> <span class="rating">${rating ? `(${rating})` : ""}</span></div><div class="taken">${taken}${lead > 0 ? `<b>+${lead}</b>` : ""}</div></div>`;
}
