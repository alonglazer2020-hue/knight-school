// The board, the sounds and the Eyes (the character that watches the board with you).
import { Chessground } from '../vendor/chessground.js';
import { Chess } from '../vendor/chess.js';
import { toMoveArg } from '../js/chessutil.js';
import { CLASSES } from '../js/analysis.js';
import { iconPaths } from '../js/icons.js';
import { get } from './store.js';

const b = (key, color) => ({ key, color, opacity: 0.9, lineWidth: 11 });
const side = c => (c === 'w' ? 'white' : 'black');
export class Board {
  constructor(el, onMove = () => {}) {
    this.el = el; this.chess = new Chess(); this.onMove = onMove; this.free = false; this.last = undefined;
    this.cg = Chessground(el, {
      animation: { duration: 220 }, highlight: { lastMove: true, check: true }, premovable: { enabled: false }, coordinates: true,
      movable: { free: false, showDests: true, events: { after: (from, to) => this.user(from, to) } }, drawable: { enabled: true, brushes: { green: b('g', '#1B1606'), red: b('r', '#D13A1E'), blue: b('b', '#2457D6'), yellow: b('y', '#1B1606') } },
    });
    el.addEventListener('pointerdown', () => this.cg.state.dom.bounds.clear(), true); // text above can push the board down; measure again before each tap
  }
  load(fen, { view, free = true, last } = {}) {
    this.chess.load(fen); this.free = free; this.last = last;
    if (view) this.cg.set({ orientation: side(view) });
    this.cg.state.dom.bounds.clear(); this.draw();
  }
  draw() {
    const c = this.chess, turn = side(c.turn()), dests = new Map();
    if (this.free) for (const m of c.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    this.cg.set({ fen: c.fen(), turnColor: turn, check: c.inCheck() ? turn : false, lastMove: this.last, movable: { color: this.free ? turn : undefined, dests } });
    this.cg.setAutoShapes([]);
  }
  // shortcut: pawns always become queens; add a picker if a drill ever needs another piece
  user(from, to) { let m; try { m = this.chess.move({ from, to, promotion: 'q' }); } catch { return this.draw(); } this.after(m); this.onMove(m); }
  play(mv) { const m = this.chess.move(toMoveArg(mv)); this.after(m); return m; }
  after(m) { this.last = [m.from, m.to]; this.draw(); snd(this.chess.isCheckmate() ? 'mate' : m.captured ? 'capture' : 'move'); }
  undo() { this.chess.undo(); const h = this.chess.history({ verbose: true }).at(-1); this.last = h && [h.from, h.to]; this.draw(); }
  lock(on = true) { this.free = !on; this.draw(); }
  marks(list) { this.cg.setAutoShapes(list); }
  // where a square is on the screen, so the Eyes can look at it
  at(sq) {
    const r = this.el.getBoundingClientRect(), f = sq.charCodeAt(0) - 97, k = +sq[1] - 1, w = this.cg.state.orientation === 'white';
    return { x: r.left + r.width * ((w ? f : 7 - f) + 0.5) / 8, y: r.top + r.height * ((w ? 7 - k : k) + 0.5) / 8 };
  }
}
export const arrow = (uci, brush = 'blue') => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush });
export const ring = (sq, brush = 'red') => ({ orig: sq, brush });

// The grade of a move, in the corner of its square.
export const badge = (sq, cls) => { const c = CLASSES[cls]; return { orig: sq, customSvg: { html: `<circle cx="84" cy="16" r="19" fill="${c.color}" stroke="#fff" stroke-width="3"/>${c.icon ? `<svg x="71" y="3" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="${c.ink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${iconPaths(c.icon)}</svg>` : `<text x="84" y="24" text-anchor="middle" font-size="24" font-weight="800" font-family="Gabarito, sans-serif" fill="${c.ink}">${c.sym}</text>`}` } }; };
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
