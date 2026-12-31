// The board, the sounds and the Eyes (the character that watches the board with you).
import { Chessground } from '../vendor/chessground.js';
import { Chess } from '../vendor/chess.js';
import { toMoveArg } from '../js/chessutil.js';
import { CLASSES } from '../js/analysis.js';
import { get } from './store.js';

const b = (key, color) => ({ key, color, opacity: 0.9, lineWidth: 11 });
const side = c => (c === 'w' ? 'white' : 'black');
// Drawing like on chess.com: right-drag = arrow, right-click = coloured square; Ctrl, Shift and Alt change the colour;
// a left or middle click, or the next move, wipes it all.
const INK = { orange: '#FFAA00', red: '#F8553F', green: '#81B64C', blue: '#48A8F0' };
const pen = (e, square) => (e.shiftKey ? 'green' : e.altKey ? 'blue' : e.ctrlKey || e.metaKey ? (square ? 'orange' : 'red') : square ? 'red' : 'orange');
// One arrow on an 8x8 grid. Knight moves bend: the long leg first, then the short one.
function arrowSvg({ orig, dest, brush }, white) {
  const at = q => { const f = q.charCodeAt(0) - 97, r = +q[1] - 1; return white ? [f + 0.5, 7.5 - r] : [7.5 - f, r + 0.5]; };
  const [a, z] = [at(orig), at(dest)], dx = z[0] - a[0], dy = z[1] - a[1], knight = Math.abs(dx * dy) === 2;
  const bend = knight ? (Math.abs(dx) > Math.abs(dy) ? [z[0], a[1]] : [a[0], z[1]]) : null, unit = (p, q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; };
  const u = unit(a, bend ?? z), v = unit(bend ?? a, z), n = [-v[1], v[0]], neck = [z[0] - v[0] * 0.36, z[1] - v[1] * 0.36], c = INK[brush];
  return `<g opacity=".82"><path d="M${a[0] + u[0] * 0.36} ${a[1] + u[1] * 0.36}${bend ? `L${bend}` : ''}L${neck}" fill="none" stroke="${c}" stroke-width=".22"/><path d="M${z}L${neck[0] + n[0] * 0.26} ${neck[1] + n[1] * 0.26}L${neck[0] - n[0] * 0.26} ${neck[1] - n[1] * 0.26}Z" fill="${c}"/></g>`;
}
export class Board {
  constructor(el, onMove = () => {}) {
    this.el = el; this.chess = new Chess(); this.onMove = onMove; this.free = false; this.last = undefined;
    this.cg = Chessground(el, {
      animation: { duration: 220 }, highlight: { lastMove: true, check: true }, premovable: { enabled: false }, coordinates: true,
      movable: { free: false, showDests: true, events: { after: (from, to) => this.user(from, to) } }, drawable: { enabled: false, visible: true, brushes: { green: b('g', INK.green), red: b('r', '#D13A1E'), blue: b('b', '#2457D6'), yellow: b('y', INK.orange) } },
    });
    el.addEventListener('pointerdown', () => this.cg.state.dom.bounds.clear(), true); // text above can push the board down; measure again before each tap
    el.insertAdjacentHTML('beforeend', '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>');
    this.svg = el.querySelector('.arrows'); this.shown = []; this.mine = [];
    let from = null;
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('mousedown', e => {
      if (e.button === 2) { from = this.square(e); return; }
      if (e.button === 1) e.preventDefault(); // no scroll wheel mode
      from = null; this.wipe();
    }, true);
    this.up = e => {
      if (!el.isConnected) return removeEventListener('mouseup', this.up); // this board is gone
      const to = e.button === 2 && from && this.square(e), o = from; if (e.button === 2) from = null; if (!to) return;
      const one = o === to ? { orig: o, brush: pen(e, true) } : { orig: o, dest: to, brush: pen(e) }, same = x => x.orig === one.orig && x.dest === one.dest, old = this.mine.find(same);
      this.mine = this.mine.filter(x => !same(x)); if (old?.brush !== one.brush) this.mine.push(one); // the same one again takes it away
      this.ink();
    };
    addEventListener('mouseup', this.up);
  }
  load(fen, { view, free = true, last } = {}) {
    this.mine = []; this.chess.load(fen); this.free = free; this.last = last;
    if (view) this.view = view, this.cg.set({ orientation: side(view) });
    this.cg.state.dom.bounds.clear(); this.draw();
  }
  square(e) {
    const r = this.el.getBoundingClientRect(), f = Math.floor((e.clientX - r.left) / r.width * 8), k = Math.floor((e.clientY - r.top) / r.height * 8);
    if (f < 0 || f > 7 || k < 0 || k > 7) return null;
    return this.cg.state.orientation === 'white' ? 'abcdefgh'[f] + (8 - k) : 'abcdefgh'[7 - f] + (k + 1);
  }
  wipe() { if (this.mine.length) { this.mine = []; this.ink(); } }
  ink() {
    const all = [...this.shown, ...this.mine], white = this.cg.state.orientation === 'white';
    if (!this.svg.isConnected) this.el.append(this.svg); // turning the board empties it
    this.svg.innerHTML = all.filter(x => x.dest).map(x => arrowSvg(x, white)).join('');
    this.cg.state.highlight.custom = new Map(this.mine.filter(x => !x.dest).map(x => [x.orig, 'pen-' + x.brush])); this.cg.state.dom.redraw();
  }
  draw() {
    const c = this.chess, turn = side(c.turn()), dests = new Map();
    if (this.free) for (const m of c.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    this.cg.set({ fen: c.fen(), turnColor: turn, check: c.inCheck() ? turn : false, lastMove: this.last, movable: { color: this.free ? turn : undefined, dests } });
    this.marks([]);
  }
  // shortcut: pawns always become queens; add a picker if a drill ever needs another piece
  user(from, to) { let m; try { m = this.chess.move({ from, to, promotion: 'q' }); } catch { return this.draw(); } this.after(m); this.onMove(m); }
  play(mv) { const m = this.chess.move(toMoveArg(mv)); this.after(m); return m; }
  after(m) { this.mine = []; this.last = [m.from, m.to]; this.draw(); snd(this.chess.isCheckmate() ? 'mate' : m.captured ? 'capture' : 'move'); }
  undo() { this.mine = []; this.chess.undo(); const h = this.chess.history({ verbose: true }).at(-1); this.last = h && [h.from, h.to]; this.draw(); }
  lock(on = true) { this.free = !on; this.draw(); }
  // the coach's own arrows, rings and grades
  marks(list) {
    this.list = list;
    this.shown = list.filter(x => x.dest); this.cg.setAutoShapes(list.filter(x => !x.dest));
    const g = list.find(x => x.grade)?.grade; this.el.classList.toggle('tint', !!g); if (g) this.el.style.setProperty('--grade', CLASSES[g].color); // colour the move's squares like its grade
    this.ink();
  }
  // where a square is on the screen, so the Eyes can look at it
  at(sq) {
    const r = this.el.getBoundingClientRect(), f = sq.charCodeAt(0) - 97, k = +sq[1] - 1, w = this.cg.state.orientation === 'white';
    return { x: r.left + r.width * ((w ? f : 7 - f) + 0.5) / 8, y: r.top + r.height * ((w ? 7 - k : k) + 0.5) / 8 };
  }
}
export const arrow = (uci, brush = 'blue') => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush });
export const ring = (sq, brush = 'red') => ({ orig: sq, brush });

// The grade symbols, drawn here in white on a 24x24 field.
const GLYPH = {
  star: '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 3 1.1-6.1-4.5-4.3 6.1-.8z"/>',
  thumb: '<path d="M3 10.5h4V21H3zM8.5 10.8 12.3 3c1.7 0 2.7 1.1 2.4 2.8L14 9.3h5.4c1.3 0 2.1 1.1 1.8 2.4l-1.7 7.5c-.3 1.1-1.1 1.8-2.3 1.8H8.5z"/>',
  check: '<path d="M4.5 12.8l5 5L19.8 6.6" fill="none" stroke="#fff" stroke-width="4"/>',
  book: '<path d="M2.5 5.2c3-1.3 6-1.3 8.7.4v14c-2.7-1.6-5.7-1.6-8.7-.4zM21.500 5.200c-3-1.300-6-1.300-8.700.4v14c2.700-1.600 5.700-1.600 8.700-.4z"/>',
  arrow: '<path d="M3 9.600h9V4.800l9 7.200-9 7.200v-4.800H3z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="#fff" stroke-width="4.400"/>',
};
const face = c => (c.icon ? `<g fill="#fff">${GLYPH[c.icon]}</g>` : `<text x="12" y="21" text-anchor="middle" font-size="${c.sym.length > 1 ? 25 : 27}" font-weight="900" font-family="Gabarito, Arial Black, sans-serif" fill="#fff">${c.sym}</text>`);
export const gradeIcon = cls => `<svg class="grade" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="${CLASSES[cls].color}"/><svg x="6.500" y="6.500" width="27" height="27" viewBox="0 0 24 24" overflow="visible">${face(CLASSES[cls])}</svg></svg>`;
// The grade of a move, in the corner of its square.
export const badge = (sq, cls) => ({ orig: sq, grade: cls, customSvg: { html: `<svg x="62" y="-6" width="44" height="44" viewBox="0 0 40 40" overflow="visible">${gradeIcon(cls)}</svg>` } });
// Their answer in red, and rings on what it hits. played = the answer is already on the board.
const BIG = { n: 3, b: 3, r: 5, q: 9, k: 99 };
export function danger(fen, uci, played = false) {
  const c = new Chess(fen), m = c.move(toMoveArg(uci)), hit = c.board().flat().filter(x => x && x.color !== m.color && BIG[x.type] && c.attackers(x.square, m.color).includes(m.to));
  const fork = !BIG[m.captured] && hit.length > 1 ? hit : [];
  return [...(played ? [] : [arrow(uci, 'red')]), ...(m.captured && !fork.length ? [ring(m.to)] : []), ...fork.map(x => (played ? arrow(m.to + x.square, 'red') : ring(x.square)))];
}

// ---- sounds ----
let ac = null; const buf = {};
function ctx() {
  ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume();
  for (const k of ['move', 'capture']) buf[k] ??= fetch(`snd/${k}.mp3`).then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).then(b => (buf[k] = b)).catch(() => { delete buf[k]; });
  return ac;
}
addEventListener('pointerdown', () => { try { ctx(); } catch { /* no sound on this device */ } }, { once: true });
function tone(f, at, len, type = 'triangle', vol = 0.12) {
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + 0.02);
}
export function snd(k) {
  if (!get('sound', true) || !ac) return; // nothing before the first tap: browsers block it
  if (k === 'move' || k === 'capture') { if (buf[k] instanceof AudioBuffer) { const s = ac.createBufferSource(); s.buffer = buf[k]; s.connect(ac.destination); s.start(); } }
  else if (k === 'yes') [660, 990].forEach((f, i) => tone(f, i * 0.08, 0.2));
  else if (k === 'no') [233, 175].forEach((f, i) => tone(f, i * 0.13, 0.25, 'square', 0.05));
  else if (k === 'mate' || k === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.4));
}

// ---- the Eyes ---- moods: '' (watching), wide (danger!), happy, shut (thinking), low (not impressed)
export const eyes = (cls = '') => `<svg class="eyes ${cls}" viewBox="0 0 120 70" aria-hidden="true">
  <g class="lid"><ellipse class="ball" cx="34" cy="38" rx="23" ry="28"/><ellipse class="ball" cx="86" cy="38" rx="23" ry="28"/>
  <g class="look"><circle cx="34" cy="40" r="11"/><circle cx="86" cy="40" r="11"/><circle class="glint" cx="38" cy="35" r="3.4"/><circle class="glint" cx="90" cy="35" r="3.4"/></g></g>
  <path class="smile" d="M13 44q21-30 42 0M65 44q21-30 42 0"/><path class="brow" d="M14 9q20-9 38-1"/><path class="brow r" d="M68 8q18-8 38 1"/></svg>`;
export function lookAt(p, root = document) { // p = { x, y } on screen, or null for straight ahead
  for (const e of root.querySelectorAll('.eyes')) {
    const r = e.getBoundingClientRect(); if (!r.width) continue;
    const dx = p ? p.x - (r.left + r.width / 2) : 0, dy = p ? p.y - (r.top + r.height / 2) : 0, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 90);
    e.style.setProperty('--x', `${(dx / d) * 10 * k}px`); e.style.setProperty('--y', `${(dy / d) * (dy > 0 ? 5 : 13) * k}px`);
  }
}
export const mood = (m, root = document) => root.querySelectorAll('.eyes').forEach(e => { e.dataset.mood = m; });
