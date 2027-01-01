// Chessboard with drag and drop, click to move, animation, arrows and move badges.
import { Chess } from "chess.js";

const FILES = "abcdefgh";
const SVG = "http://www.w3.org/2000/svg";
const code = (p) => p.color + p.type.toUpperCase();

export class Board {
  constructor(root, { onMove, onSound }) {
    Object.assign(this, { root, onMove, onSound, chess: new Chess(), pieces: new Map(), flipped: false, locked: true, selected: null, last: null, marks: {}, userMarks: new Set(), arrows: [], userArrows: [], badge: null });
    root.classList.add("cb");
    root.innerHTML = `<div class="layer squares"></div><div class="layer coords"></div><div class="layer men"></div><svg class="layer arrows" viewBox="0 0 8 8"></svg><div class="layer top"></div>`;
    [this.squaresEl, this.coordsEl, this.menEl, this.arrowsEl, this.topEl] = root.children;
    root.addEventListener("contextmenu", (e) => e.preventDefault());
    root.addEventListener("pointerdown", (e) => this.down(e));
    root.addEventListener("pointermove", (e) => this.move(e));
    root.addEventListener("pointerup", (e) => this.up(e));
    root.addEventListener("pointercancel", () => this.cancelDrag());
    this.drawCoords();
  }

  get fen() { return this.chess.fen(); }

  // ---- geometry
  xy(sq) {
    const f = FILES.indexOf(sq[0]), r = Number(sq[1]) - 1;
    return this.flipped ? [7 - f, r] : [f, 7 - r];
  }
  at(e) {
    const b = this.root.getBoundingClientRect();
    const x = Math.floor(((e.clientX - b.left) / b.width) * 8), y = Math.floor(((e.clientY - b.top) / b.height) * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    return this.flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
  }
  place(el, sq) {
    const [x, y] = this.xy(sq);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  // ---- position
  set(fen, { last = null, orientation, animate = true } = {}) {
    if (orientation && (orientation === "black") !== this.flipped) {
      this.flipped = orientation === "black";
      this.drawCoords();
      animate = false;
    }
    this.cancelDrag();
    this.chess.load(fen);
    Object.assign(this, { last, selected: null, marks: {}, arrows: [], userArrows: [], badge: null });
    this.userMarks.clear();
    this.sync(animate);
    this.draw();
  }

  // Turns the board around; marks, arrows and the position stay.
  flip() {
    this.closePromo();
    this.cancelDrag();
    this.flipped = !this.flipped;
    this.drawCoords();
    this.sync(false);
    this.draw();
  }

  // Plays a legal move (SAN or {from,to,promotion}) and shows it.
  play(move, { animate = true, sound = true } = {}) {
    const m = this.chess.move(move);
    Object.assign(this, { last: m, selected: null, marks: {}, arrows: [], badge: null });
    this.sync(animate);
    this.draw();
    if (sound) this.onSound?.(this.chess.inCheck() ? "check" : m.captured ? "capture" : "move");
    return m;
  }

  // Reuses piece elements so that a changed position slides instead of jumping.
  sync(animate) {
    this.menEl.classList.toggle("still", !animate);
    const want = new Map();
    for (const row of this.chess.board()) for (const p of row) if (p) want.set(p.square, code(p));
    const next = new Map(), free = [];
    for (const [sq, p] of this.pieces) {
      if (want.get(sq) === p.code) { next.set(sq, p); want.delete(sq); this.place(p.el, sq); } else free.push({ sq, ...p });
    }
    const dist = (a, b) => Math.hypot(a.charCodeAt(0) - b.charCodeAt(0), a[1] - b[1]);
    for (const [sq, c] of want) {
      const same = free.filter((f) => f.code === c).sort((a, b) => dist(a.sq, sq) - dist(b.sq, sq))[0];
      let el;
      if (same) { free.splice(free.indexOf(same), 1); el = same.el; } else {
        el = document.createElement("div");
        el.className = `man ${c}`;
        this.menEl.append(el);
      }
      this.place(el, sq);
      next.set(sq, { code: c, el });
    }
    for (const f of free) f.el.remove();
    this.pieces = next;
  }

  // ---- drawing
  drawCoords() {
    this.coordsEl.innerHTML = [...Array(8).keys()].map((i) => {
      const rank = this.flipped ? i + 1 : 8 - i, file = FILES[this.flipped ? 7 - i : i];
      return `<i class="${i % 2 ? "on-dark" : "on-light"}" style="left:.6%;top:${i * 12.5 + 0.4}%">${rank}</i><i class="${i % 2 ? "on-light" : "on-dark"}" style="right:${(7 - i) * 12.5 + 0.7}%;bottom:.3%">${file}</i>`;
    }).join("");
  }

  draw() {
    const div = (sq, cls, inner = "") => {
      const [x, y] = this.xy(sq);
      return `<div class="${cls}" style="left:${x * 12.5}%;top:${y * 12.5}%">${inner}</div>`;
    };
    let h = "";
    if (this.last) h += div(this.last.from, "hl last") + div(this.last.to, "hl last");
    for (const [sq, cls] of Object.entries(this.marks)) h += div(sq, `hl ${cls}`);
    for (const sq of this.userMarks) h += div(sq, "hl user");
    if (this.chess.inCheck()) h += div(this.chess.findPiece({ type: "k", color: this.chess.turn() })[0], "hl check");
    if (this.selected) {
      h += div(this.selected, "hl selected");
      for (const sq of new Set(this.targets().map((m) => m.to))) h += div(sq, this.chess.get(sq) ? "ring" : "dot");
    }
    this.squaresEl.innerHTML = h;
    this.topEl.innerHTML = this.badge ? div(this.badge.sq, `badge-sq${this.xy(this.badge.sq)[1] === 0 ? " top" : ""}${this.xy(this.badge.sq)[0] === 7 ? " right" : ""}`, `<b class="badge ${this.badge.kind}">${{ good: "✓", best: "★", bad: "✕" }[this.badge.kind]}</b>`) : "";
    this.arrowsEl.replaceChildren(...[...this.arrows, ...this.userArrows].map((a) => this.arrow(a)));
  }

  arrow({ from, to, cls = "user" }) {
    const [x1, y1] = this.xy(from).map((v) => v + 0.5), [x2, y2] = this.xy(to).map((v) => v + 0.5);
    const len = Math.hypot(x2 - x1, y2 - y1), w = 0.11, head = 0.36;
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", `M.36 ${-w}H${len - head}V-.26L${len} 0L${len - head} .26V${w}H.36Z`);
    p.setAttribute("transform", `translate(${x1} ${y1}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})`);
    p.setAttribute("class", cls);
    return p;
  }

  mark(sq, cls) { this.marks[sq] = cls; this.draw(); }
  setBadge(sq, kind) { this.badge = { sq, kind }; this.draw(); }
  addArrow(from, to, cls) { this.arrows.push({ from, to, cls }); this.draw(); }
  lock(v) { this.locked = v; if (v) { this.cancelDrag(); this.selected = null; this.draw(); } this.root.classList.toggle("locked", v); }
  deselect() { this.selected = null; this.draw(); }

  // ---- input
  targets() { return this.chess.moves({ square: this.selected, verbose: true }); }

  down(e) {
    if (e.target.closest(".promo")) return;
    const sq = this.at(e);
    if (!sq) return;
    if (e.button === 2) { this.rightFrom = sq; return; }
    if (e.button !== 0) return;
    if (this.userArrows.length || this.userMarks.size) { this.userArrows = []; this.userMarks.clear(); this.draw(); }
    if (this.locked) return;
    if (this.closePromo()) return;
    if (this.selected && this.selected !== sq && this.targets().some((m) => m.to === sq)) return this.attempt(this.selected, sq, true);
    const piece = this.chess.get(sq);
    if (!piece || piece.color !== this.chess.turn()) return this.deselect();
    this.drag = { sq, el: this.pieces.get(sq).el, wasSelected: this.selected === sq, x: e.clientX, y: e.clientY, moved: false };
    this.root.setPointerCapture(e.pointerId);
    this.selected = sq;
    this.draw();
  }

  move(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    d.moved = true;
    d.el.classList.add("dragging");
    const b = this.root.getBoundingClientRect(), s = b.width / 8;
    d.el.style.transform = `translate(${e.clientX - b.left - s / 2}px, ${e.clientY - b.top - s / 2}px)`;
    const over = this.at(e);
    this.squaresEl.querySelector(".over")?.remove();
    if (over) {
      const [x, y] = this.xy(over);
      this.squaresEl.insertAdjacentHTML("beforeend", `<div class="over" style="left:${x * 12.5}%;top:${y * 12.5}%"></div>`);
    }
  }

  up(e) {
    if (e.button === 2 && this.rightFrom) {
      const from = this.rightFrom, to = this.at(e);
      this.rightFrom = null;
      if (!to) return;
      if (from === to) this.userMarks.has(to) ? this.userMarks.delete(to) : this.userMarks.add(to);
      else {
        const i = this.userArrows.findIndex((a) => a.from === from && a.to === to);
        i >= 0 ? this.userArrows.splice(i, 1) : this.userArrows.push({ from, to });
      }
      return this.draw();
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const to = this.at(e);
    if (d.moved && to && this.targets().some((m) => m.to === to)) {
      d.el.classList.remove("dragging");
      return this.attempt(d.sq, to, false);
    }
    d.el.classList.remove("dragging");
    this.place(d.el, d.sq);
    if (!d.moved && d.wasSelected) this.selected = null;
    this.draw();
  }

  cancelDrag() {
    if (!this.drag) return;
    this.drag.el.classList.remove("dragging");
    this.place(this.drag.el, this.drag.sq);
    this.drag = null;
  }

  attempt(from, to, animate) {
    const needsPromo = this.targets().some((m) => m.to === to && m.promotion);
    if (needsPromo) return this.askPromo(from, to, animate);
    this.commit({ from, to }, animate);
  }

  commit(move, animate) {
    const m = this.play(move, { animate });
    this.onMove?.({ from: m.from, to: m.to, san: m.san, uci: m.from + m.to + (m.promotion ?? "") });
  }

  askPromo(from, to, animate) {
    const [x, y] = this.xy(to), c = this.chess.turn();
    this.place(this.pieces.get(from).el, to);
    this.topEl.innerHTML = `<div class="promo" style="left:${x * 12.5}%;${y === 0 ? "top:0" : "bottom:0"}">${["q", "n", "r", "b"].map((t) => `<button data-p="${t}" aria-label="${t}" class="man-btn ${c}${t.toUpperCase()}"></button>`).join("")}</div>`;
    this.promo = from;
    this.topEl.querySelector(".promo").onclick = (e) => {
      const promotion = e.target.dataset.p;
      if (!promotion) return;
      this.promo = null;
      this.commit({ from, to, promotion }, animate);
    };
  }
  closePromo() {
    if (!this.promo) return false;
    this.place(this.pieces.get(this.promo).el, this.promo);
    this.promo = null;
    this.deselect();
    return true;
  }
}
