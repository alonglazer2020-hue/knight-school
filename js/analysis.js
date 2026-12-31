// Game review logic: turns Stockfish evaluations into chess.com-style move classifications
// and plain-English coach explanations. DOM-free (tested by tools/check-analysis.mjs).
import { Chess } from '../vendor/chess.js';
import { winPct } from './engine.js';
import { uciOf, toMoveArg, epd } from './chessutil.js';

export const CLASSES = {
  // chess.com's names, colours and symbols, in chess.com's order. `icon` names an icons.js drawing used instead of text.
  brilliant: { label: 'Brilliant', sym: '!!', color: '#26C2A3', ink: '#fff' },
  great: { label: 'Great', sym: '!', color: '#749BBF', ink: '#fff' },
  tricky: { label: 'Tricky', sym: '!?', color: '#7B61F5', ink: '#fff' },
  best: { label: 'Best', sym: 'best', icon: 'star', color: '#81B64C', ink: '#fff' },
  excellent: { label: 'Excellent', sym: 'ok', icon: 'thumb', color: '#81B64C', ink: '#fff' },
  good: { label: 'Good', sym: 'ok', icon: 'check', color: '#95B776', ink: '#fff' },
  book: { label: 'Book', sym: 'book', icon: 'book', color: '#D5A47D', ink: '#fff' },
  forced: { label: 'Forced', sym: 'forced', icon: 'arrow', color: '#97AFA0', ink: '#fff' },
  inaccuracy: { label: 'Inaccuracy', sym: '?!', color: '#F7C631', ink: '#fff' },
  mistake: { label: 'Mistake', sym: '?', color: '#FFA459', ink: '#fff' },
  miss: { label: 'Miss', sym: 'miss', icon: 'close', color: '#FF7769', ink: '#fff' },
  blunder: { label: 'Blunder', sym: '??', color: '#FA412D', ink: '#fff' },
};
export const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export function parseGame(pgn) {
  const c = new Chess();
  c.loadPgn(pgn);
  const headers = c.getHeaders();
  const moves = c.history({ verbose: true });
  if (!moves.length) throw new Error('That game has no moves.');
  return { headers, moves, fens: [moves[0].before, ...moves.map(m => m.after)] };
}

// Engine result for positions where the game is already over (Stockfish has no move to give).
export function terminalEval(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { best: null, lines: [{ cp: c.turn() === 'w' ? -10000 : 10000, mate: null, pv: [] }] };
  if (c.isDraw() || c.isStalemate()) return { best: null, lines: [{ cp: 0, mate: null, pv: [] }] };
  return null;
}

const material = fen => { // white minus black
  let s = 0;
  for (const ch of fen.split(' ')[0]) { const v = VAL[ch.toLowerCase()]; if (v) s += ch === ch.toUpperCase() ? v : -v; }
  return s;
};
function playLine(fen, pv, n) {
  const c = new Chess(fen), sans = [];
  for (const u of pv.slice(0, n)) { try { sans.push(c.move(toMoveArg(u)).san); } catch { break; } }
  return { fen: c.fen(), sans };
}
const evenPlies = pv => { const n = Math.min(6, pv.length); return n - (n % 2); };
const amount = v => (v >= 8 ? 'the queen' : v >= 5 ? 'a rook' : v >= 3 ? 'a piece' : v >= 2 ? 'two pawns' : 'a pawn');
const both = (hit, the) => (hit.length === 2 && hit[0].type === hit[1].type ? `both ${the === 'the' ? '' : the + ' '}${NAME[hit[0].type]}s` : `${the} ${hit.map(x => NAME[x.type]).join(` and ${the === 'the' ? 'the ' : ''}`)}`);
const cap = s => s[0].toUpperCase() + s.slice(1);

// Play an engine line and sum it up for `color`: net material won (+) or lost (-), cut at the first even
// ply that already shows the final result (so trades finish but the line stays short), or at checkmate.
// `start` = the material to compare with: pass the count from before a capture, so a trade isn't mistaken for a loss.
function outcome(fen, pv, color, { n = 8, start = material(fen) } = {}) {
  const c = new Chess(fen), sans = [], sg = color === 'w' ? 1 : -1, nets = [];
  for (const u of pv.slice(0, n)) {
    try { sans.push(c.move(toMoveArg(u)).san); } catch { break; }
    if (c.isCheckmate()) return { sans, net: 0, mate: true };
    nets.push(sg * (material(c.fen()) - start));
  }
  const last = nets.length - (nets.length % 2 || 0) - 1; // last even-length prefix
  if (last < 0) return { sans, net: 0, mate: false };
  const net = nets[last];
  let k = 1;
  while (k < last && Math.abs(nets[k] - net) > 1) k += 2; // within a pawn of the end result is the point
  return { sans: sans.slice(0, k + 1), net: nets[k], mate: false }; // the amount matches the moves shown
}
// Play a line and keep track of the pieces: `net` = material won or lost by `color` once the last trade is over, `lost` = its
// pieces (knight or bigger) that got taken, each known by the square it stands on in `fen`, so two lines can be compared.
function follow(fen, ucis, color) {
  const c = new Chess(fen), start = material(fen), home = {}, lost = [];
  for (const [k, u] of ucis.entries()) {
    let m; try { m = c.move(toMoveArg(u)); } catch { break; }
    if (k >= 8 && !m.captured) { c.undo(); break; }
    const at = home[m.to] ?? m.to, from = home[m.from] ?? m.from;
    if (m.captured && m.color !== color && VAL[m.captured] >= 3) lost.push({ type: m.captured, home: at, by: from, k });
    delete home[m.from]; home[m.to] = from;
    if (/[kq]/.test(m.flags)) { const r = m.from[1], k0 = m.flags.includes('k'); home[(k0 ? 'f' : 'd') + r] = (k0 ? 'h' : 'a') + r; }
  }
  return { net: (color === 'w' ? 1 : -1) * (material(c.fen()) - start), lost };
}
// The same position with the other side to move, or null when that isn't legal (someone is in check).
function flipped(fen) {
  const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-';
  try { const c = new Chess(f.join(' ')); return new Chess(fen).inCheck() ? null : c; } catch { return null; }
}
const pieces = (c, color) => c.board().flat().filter(x => x && x.color === color);
// A line piece on `sq` that hits something big with something else behind it: { front, back }, or null.
function skewer(c, sq) {
  const p = c.get(sq), dirs = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] }; dirs.q = [...dirs.b, ...dirs.r];
  for (const [dx, dy] of dirs[p?.type] ?? []) {
    let front = null;
    for (let x = sq.charCodeAt(0) + dx, y = +sq[1] + dy; x > 96 && x < 105 && y > 0 && y < 9; x += dx, y += dy) {
      const q = String.fromCharCode(x) + y, t = c.get(q); if (!t) continue;
      if (t.color === p.color) break;
      if (!front) { front = { ...t, square: q }; continue; }
      if (VAL[t.type] >= 3 && (front.type === 'k' || VAL[front.type] > VAL[t.type])) return { front, back: { ...t, square: q } };
      break;
    }
  }
  return null;
}
const sanOf = (fen, uci) => { try { return new Chess(fen).move(toMoveArg(uci)).san; } catch { return null; } };

// The plainest reason a move is useful ("it takes the bishop"), or '' when nothing simple stands out.
export function idea(fen, uci, ply = 99) {
  const c = new Chess(fen);
  let m;
  try { m = c.move(toMoveArg(uci)); } catch { return ''; }
  if (c.isCheckmate()) return "it's checkmate";
  const hit = attackedBy(c, m.to).sort((a, b) => (VAL[b.type] || 99) - (VAL[a.type] || 99)); // king, queen, rook...
  if (hit.length >= 2 && m.piece !== 'k' && !exchange(c, m.to)) return `it attacks ${both(hit.slice(0, 2), 'the')} at once`;
  if (m.captured && VAL[m.captured] >= 3) return `it takes the ${NAME[m.captured]}`;
  const sk = !exchange(c, m.to) && skewer(c, m.to);
  if (sk && (VAL[sk.back.type] > VAL[m.piece] || !c.attackers(sk.back.square, sk.back.color).length)) return `it skewers the ${NAME[sk.front.type]} and the ${NAME[sk.back.type]} behind it`;
  if (m.promotion) return `it makes a new ${NAME[m.promotion]}`;
  const other = flipped(fen), saved = other && pieces(other, m.color).filter(x => VAL[x.type] >= 3 && exchange(other, x.square) > 0)
    .sort((a, b) => VAL[b.type] - VAL[a.type]).find(x => (x.square === m.from ? !exchange(c, m.to) : !exchange(c, x.square)));
  if (saved) return saved.square === m.from ? `it moves the ${NAME[m.piece]} out of danger` : `it protects the ${NAME[saved.type]} on ${saved.square}`;
  if (/[kq]/.test(m.flags)) return 'it castles the king to safety';
  if (c.inCheck()) return 'it gives check';
  const loose = hit.filter(x => x.type !== 'k' && (VAL[x.type] > VAL[m.piece] || !c.attackers(x.square, x.color).length));
  if (loose.length) return `it attacks the ${NAME[loose[0].type]} on ${loose[0].square}`;
  if (m.captured) return `it takes the pawn on ${m.to}`;
  if ('nb'.includes(m.piece) && ply < 24 && /[18]/.test(m.from[1])) return `it develops the ${NAME[m.piece]}`;
  if (m.piece === 'p' && ply < 20 && ['c4', 'd4', 'e4', 'c5', 'd5', 'e5'].includes(m.to)) return 'it takes space in the center';
  const file = pieces(c, 'w').concat(pieces(c, 'b')).filter(x => x.type === 'p' && x.square[0] === m.to[0]);
  if (m.piece === 'r' && m.to[0] !== m.from[0] && !file.length) return 'it puts the rook on an open file';
  const up = sq => (m.color === 'w' ? +sq[1] : 9 - sq[1]);
  if (m.piece === 'p' && up(m.to) >= 5 && !pieces(c, m.color === 'w' ? 'b' : 'w').some(x => x.type === 'p' && Math.abs(x.square.charCodeAt(0) - m.to.charCodeAt(0)) < 2 && up(x.square) > up(m.to)))
    return 'no pawn can stop this one, and it gets closer to becoming a queen';
  return '';
}

// Enemy pieces worth 3+ (or the king) attacked by the piece standing on `sq`.
function attackedBy(chess, sq) {
  const p = chess.get(sq);
  if (!p) return [];
  const out = [];
  for (const row of chess.board()) for (const x of row)
    if (x && x.color !== p.color && (VAL[x.type] >= 3 || x.type === 'k') && chess.attackers(x.square, p.color).includes(sq)) out.push(x);
  return out;
}

// What the side to move wins by starting captures on `sq` (each side may stop when it stops paying off).
function exchange(chess, sq) {
  const caps = chess.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  if (!caps.length) return 0;
  const m = caps.reduce((a, b) => ((VAL[b.piece] || 99) < (VAL[a.piece] || 99) ? b : a)); // cheapest attacker first
  chess.move(m);
  const gain = VAL[m.captured] - exchange(chess, sq);
  chess.undo();
  return Math.max(0, gain);
}
// The piece this move gives up on purpose ({ type, square }), or null: the moved piece can be won for less than it took,
// or moving it leaves a bigger piece to be taken that was safe before (Legal's mate gives up the queen that way).
export function sacrifice(m) {
  const c = new Chess(m.after), got = m.captured ? VAL[m.captured] : 0;
  const moved = VAL[m.piece] >= 3 && got - exchange(c, m.to) <= -1 ? { type: m.piece, square: m.to } : null;
  const was = flipped(m.before); // what was hanging already?
  if (!was) return moved; // they had to answer a check, so nothing else was left on purpose
  for (const row of c.board()) for (const x of row)
    if (x && x.color === m.color && VAL[x.type] >= 5 && x.square !== m.to && got - exchange(c, x.square) <= -3 && !exchange(was, x.square)) return x;
  return moved;
}

// Why was this move bad? { tag, text, fix }: `tag` feeds the coach's weakness tracker, `text` explains the problem without
// giving away the better move (so you can still try to find it), `fix` names it.
function reason(m, fenBefore, E0, E1, bestSan, P, before, after, ply, moves, plies) {
  const sg = m.color === 'w' ? 1 : -1, start = material(fenBefore);
  const t0 = E0.lines[0], t1 = E1.lines[0];
  const A = follow(fenBefore, [uciOf(m), ...(t1?.pv ?? [])], m.color), B = follow(fenBefore, t0?.pv ?? [], m.color);
  const rescue = t0?.pv?.[0] && A.lost.find(x => x.k === 1 && (x.home === t0.pv[0].slice(0, 2) || guards(fenBefore, t0.pv[0], x.home, m.color))); // the best move looks after the piece they take next
  const cost = Math.max(B.net - A.net, rescue ? 2 : 0); // what this move really threw away: a piece that falls after the best move too is not its fault
  const why = t0?.pv?.length ? better(fenBefore, t0, t1, A, B, cost, m, ply, P) : '';
  const fix = `Better was ${bestSan}${why ? `: ${why}` : ''}.`;
  if (t0?.mate != null && Math.sign(t0.mate) === sg && !(t1?.mate != null && Math.sign(t1.mate) === sg)) {
    const l = playLine(fenBefore, t0.pv, Math.min(5, 2 * Math.abs(t0.mate) - 1));
    return { tag: 'missed-mate', text: `${P.You} had checkmate in ${Math.abs(t0.mate)} here!`, fix: `It was ${l.sans.join(' ')}.` };
  }
  if (t1?.mate != null && Math.sign(t1.mate) === -sg) {
    const l = playLine(m.after, t1.pv, Math.min(5, 2 * Math.abs(t1.mate) - 1));
    return { tag: 'allowed-mate', text: `This walks into checkmate in ${Math.abs(t1.mate)}${Math.abs(t1.mate) < 3 ? `: ${l.sans.join(' ')}` : ''}.`, fix };
  }
  if (t1?.pv?.length && A.net <= -2 && cost >= 2) {
    const c = new Chess(m.after), reply = c.move(toMoveArg(t1.pv[0]));
    if (reply.captured && VAL[reply.captured] >= 3) {
      const it = NAME[reply.captured], old = reply.to !== m.to && new Chess(fenBefore).attackers(reply.to, reply.color).length;
      return { tag: 'hung', text: reply.to !== m.to ? (old ? `${cap(P.your)} ${it} on ${reply.to} was under attack, and this leaves it there. ${reply.san} takes it.` : `This leaves ${P.your} ${it} on ${reply.to} hanging, and ${reply.san} takes it.`)
        : m.captured ? `${P.You} took a ${NAME[m.captured]}, but ${reply.san} takes ${P.your} ${it}, which is worth more.` : `That square isn't safe. ${reply.san} just takes ${P.your} ${it}.`, fix };
    }
    const hit = attackedBy(c, reply.to);
    if (hit.length >= 2 && reply.piece !== 'k')
      return { tag: 'allowed-fork', text: `This allows a fork! ${reply.san} attacks ${both(hit, P.your)} at the same time.`, fix };
    const sk = skewer(c, reply.to);
    if (sk && A.lost.some(x => x.home === (sk.back.square === m.to ? m.from : sk.back.square)))
      return { tag: 'allowed-tactic', n: 3, text: `This allows a skewer! ${reply.san} attacks ${P.your} ${NAME[sk.front.type]}. When it moves away, the ${NAME[sk.back.type]} behind it on ${sk.back.square} falls.`, fix };
    const x = A.lost.find(a => !B.lost.some(b => b.home === a.home)), on = x && (x.home === uciOf(m).slice(0, 2) ? m.to : x.home);
    return { tag: 'allowed-tactic', text: x ? `After ${reply.san}, ${P.you} lose the ${NAME[x.type]} on ${on}${x.k > 4 ? ' a few moves later' : ''}.` : `After ${reply.san}, ${P.you} lose ${amount(-A.net)} in a few moves.`, fix, n: x ? x.k : 6 };
  }
  const gone = cost < 2 && lostAnyway(fenBefore, t0?.pv?.[0], A, B, m.color, ply, plies, P);
  if (gone) return { tag: 'already-lost', text: `${gone.text}${gone.slip ? '' : ' Still, there was a better way out.'}`, fix };
  if (t0?.pv?.length) {
    const l = playLine(fenBefore, t0.pv, evenPlies(t0.pv));
    const gain = sg * (material(l.fen) - start);
    if (gain >= 2) {
      const c = new Chess(fenBefore);
      const bm = c.move(toMoveArg(t0.pv[0]));
      const hit = attackedBy(c, bm.to);
      if (hit.length >= 2 && bm.piece !== 'k') return { tag: 'missed-fork', text: `${P.You} missed a fork that wins material!`, fix };
      if (bm.captured && VAL[bm.captured] >= 3) return { tag: 'missed-win', text: `There was a free ${NAME[bm.captured]} to take.`, fix };
    }
    const o = outcome(fenBefore, t0.pv, m.color);
    if (o.net >= 2) return { tag: 'missed-win', text: `There was a way to win ${amount(o.net)} here.`, fix: `Better was ${bestSan}: ${/^it (?!gets|gives)/.test(why) ? `${why}, and` : 'it'} wins ${amount(o.net)} in a few moves.` };
  }
  return { tag: 'positional', text: (habit(m, ply, moves, why, P) ?? harm(P, before, after)) + answer(m, t1, P, ply), fix };
}
// A piece that falls soon even after the best move: this move isn't to blame, so look for the one that really lost it.
function lostAnyway(fen, best, A, B, color, ply, plies, P) {
  if (A.net > -2 || B.net > -2 || !best) return null;
  const x = A.lost.filter(a => a.k <= 4 && a.home !== best.slice(0, 2) && B.lost.some(b => b.home === a.home)).sort((a, b) => VAL[b.type] - VAL[a.type])[0];
  if (!x) return null;
  if (guards(fen, best, x.home, color)) return null; // the best move guards it, so it isn't simply lost
  const k = [2, 4, 6].find(n => ['mistake', 'miss', 'blunder'].includes(plies[ply - n]?.cls) && plies[ply - n].line.some(u => u.slice(2, 4) === x.home));
  return { slip: k, text: `${cap(P.your)} ${NAME[x.type]} on ${x.home} was lost already${new Chess(fen).inCheck() ? `, because ${P.you} had to answer the check` : ''}.${
    k ? ` The real slip was ${k === 2 ? 'one move' : `${k / 2} moves`} earlier, with ${plies[ply - k].san}.` : ''}` };
}
// Does this move newly protect the piece on `sq`?
function guards(fen, uci, sq, color) {
  const c = new Chess(fen); if (c.attackers(sq, color).includes(uci.slice(0, 2))) return false;
  c.move(toMoveArg(uci)); return !!c.get(sq) && c.attackers(sq, color).includes(uci.slice(2, 4));
}
// Why the best move is better than the one played, in a few words.
function better(fen, t0, t1, A, B, cost, played, ply, P) {
  const color = played.color, uci = t0.pv[0], m = new Chess(fen).move(toMoveArg(uci)), first = idea(fen, uci, ply), sg = color === 'w' ? 1 : -1;
  if (/checkmate|at once|skewers|takes the (queen|rook|bishop|knight)|makes a new/.test(first)) return first;
  if (t1?.mate != null && Math.sign(t1.mate) === -sg && !(t0.mate != null && Math.sign(t0.mate) === -sg)) return 'it stops the checkmate';
  const x = cost >= 2 && A.lost.find(a => !B.lost.some(b => b.home === a.home));
  if (x && x.home === played.from) return first || 'it keeps every piece safe'; // the played move walked into it
  if (x) {
    const it = `the ${NAME[x.type]}${x.home === m.from ? '' : ` on ${x.home}`}`;
    if (x.home === m.from) return `it moves ${it} out of danger`;
    if (m.captured && m.to === x.by) return `it takes the piece that wins ${it}`;
    if (guards(fen, uci, x.home, color)) return `it protects ${it}`;
    return `it keeps ${it} safe`;
  }
  if (first) return first;
  if (cost >= 1 && B.net < 0) return `${P.you} lose less that way`;
  const l = playLine(fen, t0.pv, 3); // a quiet move: say what it gets ready for
  if (l.sans.length < 3) return '';
  const next = idea(playLine(fen, t0.pv, 2).fen, t0.pv[2], ply + 2);
  return `it gets ready for ${l.sans[2]}${/^it/.test(next) && !/gives check/.test(next) ? `, which ${next.replace(/^it('s)? ?/, (_, is) => (is ? 'is ' : ''))}` : ''}`;
}
// Classic beginner habits, in plain words.
function habit(m, ply, moves, bestWhy, P) {
  if (m.captured) return null;
  if (m.piece === 'n' && /[ah]/.test(m.to[0])) return 'A knight on the edge of the board has few squares to go to.';
  const back = (m.to[1] - m.from[1]) * (m.color === 'w' ? 1 : -1) < 0;
  if (back && 'nbrq'.includes(m.piece) && !new Chess(m.before).attackers(m.from, m.color === 'w' ? 'b' : 'w').length) return `The ${NAME[m.piece]} goes backwards when nothing was chasing it.`;
  if (ply >= 20) return null;
  const home = m.color === 'w' ? '1' : '8';
  if (m.piece === 'q' && ply < 12) return `The queen is out early, so she'll get chased around while ${P.your} other pieces sit at home.`;
  if (m.piece !== 'p' && m.from[1] !== home && moves.slice(0, ply).some(x => x.color === m.color && x.to === m.from) && /develops|castles/.test(bestWhy))
    return `${P.You} moved the same ${NAME[m.piece]} again while other pieces are still at home.`;
  if (m.piece === 'k' && !m.san.startsWith('O') && (m.color === 'w' ? /[KQ]/ : /[kq]/).test(m.before.split(' ')[2])) return `The king loses the right to castle, so it's stuck in the middle.`;
  if (m.piece === 'p' && m.from[0] === 'f') return `Pushing the f-pawn opens the door to ${P.your} own king.`;
  return null;
}
const harm = (P, before, after) => (before >= 60 && after < 55 ? `This lets ${P.your} advantage slip away.`
    : before >= 45 && after < 40 ? `This hands ${P.other} the better game.` : after < 25 ? `${P.You} ${P.you === 'you' ? 'were' : 'was'} already in trouble, and this makes it harder.` : `This gives ${P.other} an easier game.`);
// The reply that makes the most of it.
function answer(m, t1, P, ply) {
  const san = t1?.pv?.[0] && sanOf(m.after, t1.pv[0]), next = san && idea(m.after, t1.pv[0], ply + 1);
  return san ? ` The strong reply is ${san}${next ? `: ${next}` : ''}.` : '';
}

// Which positions deserve a second, deeper look: around every slip, every "only move", and wherever two
// neighbouring evaluations disagree (the played move was called best, yet the score jumped).
export function suspects(game, evals) {
  const out = new Set();
  game.moves.forEach((m, i) => {
    const wp = l => (m.color === 'w' ? winPct(l) : 100 - winPct(l)), [a, b] = evals[i].lines;
    const swing = wp(a) - wp(evals[i + 1].lines[0]);
    if (Math.abs(swing) >= 7) out.add(i).add(i + 1);
    else if (uciOf(m) === evals[i].best && b && wp(a) - wp(b) >= 15) out.add(i);
  });
  return [...out].filter(i => evals[i].best);
}
// Evaluate every position: a quick pass over all of them, then a deep one where it matters.
// many(fens, opts, onEach) runs the engine(s) and resolves to false if cancelled; onEach(evals, share done, deep pass?) shows progress.
export async function evaluateGame(game, many, onEach = () => {}) {
  const evals = game.fens.map(terminalEval), n = evals.length;
  const pass = async (idx, opts, from, to) => {
    let k = 0;
    return many(idx.map(i => game.fens[i]), opts, (j, r) => { evals[idx[j]] = r; onEach(evals, from + (to - from) * (++k / idx.length), from > 0); });
  };
  if (!await pass([...Array(n).keys()].filter(i => !evals[i]), { depth: 12, multipv: 2 }, 0, 0.6)) return null;
  if (!await pass(suspects(game, evals), { depth: 18, multipv: 2, ms: 2500 }, 0.6, 1)) return null;
  return evals;
}

// One number for how well a side played. The two constants are fitted to chess.com's own accuracy on 82 real scores
// from players rated 100 to 1000 (average miss 6 points; the plain Lichess formula was 19 points too high).
export function accuracyOf(plies) {
  const a = plies.filter(p => p.cls !== 'forced').map(p => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.09 * p.loss) - 3.1669)));
  if (!a.length) return 0;
  const mean = a.reduce((x, y) => x + y, 0) / a.length, harmonic = a.length / a.reduce((x, y) => x + 1 / Math.max(y, 5), 0);
  return 0.75 * mean + 0.25 * harmonic;
}

// What a move sets up: a piece offered, two big pieces hit at once, or mate next move. For "Tricky" moves.
function trap(m) {
  if (sacrifice(m)) return 'sacrifice';
  const c = new Chess(m.after);
  if (m.piece !== 'k' && attackedBy(c, m.to).length >= 2 && !exchange(c, m.to)) return 'fork';
  if (c.inCheck()) return null;
  const f = m.after.split(' '); f[1] = m.color; f[3] = '-'; // the same position with this side to move again
  try { return new Chess(f.join(' ')).moves().some(x => x.endsWith('#')) ? 'mate threat' : null; } catch { return null; }
}

const FINE = { best: ['Exactly what the engine would play.', "Can't do better than that.", 'Simple and strong.'], excellent: ['Almost as good as the top move.', 'A strong, healthy move.', 'Nothing wrong with this one.'] };

// game = parseGame(...); evals[i] = engine result for game.fens[i] (white POV); openings = { epd: "ECO Name" }
export function buildReview(game, evals, myColor, openings = {}) {
  const { moves, fens } = game;
  const plies = [];
  let inBook = true, opening = null;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i], me = m.color, mine = me === myColor;
    const P = mine ? { You: 'You', you: 'you', your: 'your', other: 'your opponent' } : { You: 'Your opponent', you: 'they', your: 'their', other: 'you' };
    const E0 = evals[i], E1 = evals[i + 1];
    const wpMe = line => (me === 'w' ? winPct(line) : 100 - winPct(line));
    const before = wpMe(E0.lines[0]), after = wpMe(E1.lines[0]);
    const uci = uciOf(m), best = E0.best;
    const loss = uci === best ? 0 : Math.max(0, before - after); // the best move never costs anything
    let bestSan = null;
    if (best) { try { bestSan = new Chess(fens[i]).move(toMoveArg(best)).san; } catch { /* engine gave an odd move */ } }

    const name = inBook && openings[epd(m.after)];
    let cls, sac = null, setup = null;
    if (name) { cls = 'book'; opening = name; }
    else {
      inBook = false;
      if (new Chess(fens[i]).moves().length === 1) cls = 'forced';
      else if (uci === best) cls = 'best';
      else if (loss < 2) cls = 'excellent';
      else if (loss < 5) cls = 'good';
      else if (loss < 10) cls = 'inaccuracy';
      else if (loss < 20) cls = 'mistake';
      else cls = 'blunder';

      const prev = plies[i - 1];
      if (['mistake', 'blunder'].includes(cls) && prev && ['mistake', 'blunder', 'miss'].includes(prev.cls) && before >= 65)
        cls = 'miss'; // they slipped, you could have been winning, and this move didn't punish it
      // a sound sacrifice; when you're winning anyway only if it forces mate
      const mates = E1.lines[0]?.mate != null && after > 99, second = E0.lines[1] ? wpMe(E0.lines[1]) : 0;
      if ((cls === 'best' || cls === 'excellent') && after > 35 && (second < 95 || mates) && (sac = sacrifice(m))) cls = 'brilliant';
      else if (cls === 'best' && E0.lines[1] && (after < 90 || second < 60)) { // it saved you, or it turned an even game into a win
        const plain = (moves[i - 1]?.captured && moves[i - 1].to === m.to) || (m.captured && VAL[m.captured] >= VAL[m.piece]); // taking back, or taking what's there
        if (before - second >= 20 && !plain && !new Chess(fens[i]).inCheck()) cls = 'great';
      } else if ((cls === 'good' || cls === 'inaccuracy') && after >= 35 && after < 90 && !(moves[i - 1]?.captured && moves[i - 1].to === m.to)) {
        setup = trap(m);
        if (setup && setup !== trap(new Chess(fens[i]).move(toMoveArg(best)))) cls = 'tricky';
      }
    }

    // note = why, in one or two short sentences (the screen already shows "Nxe5 is a mistake" above it); fix = the better move
    let note = '', fix = '', tag = null, n; // n = how many moves of the line show the problem
    const back = m.captured && moves[i - 1]?.captured && moves[i - 1].to === m.to;
    const why = back ? 'it takes back' : idea(fens[i], uci, i), bestWhy = best ? idea(fens[i], best, i) : '';
    if (cls === 'book') note = name !== plies.at(-1)?.opening ? `This is the ${name.slice(4)}.` : 'Still a well-known opening move.';
    else if (cls === 'brilliant') {
      let pv = E1.lines[0]?.pv ?? [];
      if (pv[0]?.slice(2, 4) !== sac.square && moves[i + 1]?.to === sac.square) pv = [uciOf(moves[i + 1]), ...(evals[i + 2].lines[0]?.pv ?? [])]; // they took it in the game: show why that failed
      const o = outcome(m.after, pv, me, { start: material(fens[i]) }), takes = pv[0]?.slice(2, 4) === sac.square;
      const mateIn = E1.lines[0]?.mate;
      const end = o.mate || mateIn != null ? "it's checkmate" : o.net > 0 ? `${P.you} come out ${amount(o.net)} ahead` : `${P.you} get a crushing attack`;
      note = `${P.You} gave up the ${NAME[sac.type]} on purpose! ` + (takes && o.sans.length > 1
        ? `If ${o.sans[0]}, then ${o.sans.slice(1, 4).join(' ')} and ${end}.` : `Taking it doesn't work for ${P.other}.`);
    } else if (cls === 'great') note = `The only good move in the position${why ? `: ${why}` : ''}.`;
    else if (cls === 'forced') note = 'The only move you can make here.'.replace('you', P.you);
    else if (cls === 'tricky') { note = `Not the best move, but hard to answer: ${{ sacrifice: 'it offers a piece', fork: 'it attacks two pieces at once', 'mate threat': 'it threatens checkmate next move' }[setup]}.`; fix = `${bestSan} was a little stronger.`; }
    else if (cls === 'good') { note = why ? `${cap(why)}.` : 'Perfectly playable.'; fix = `${bestSan ?? 'Another move'} was a little stronger${bestWhy && bestWhy !== why ? `: ${bestWhy}` : ''}.`; }
    else if (FINE[cls]) note = why ? `${cap(why)}.` : FINE[cls][i % 3];
    if (['best', 'excellent', 'good', 'forced'].includes(cls) && best) { // a fine move that still loses something: say that it isn't to blame
      const B = follow(fens[i], E0.lines[0]?.pv ?? [], me), l = lostAnyway(fens[i], best, follow(fens[i], [uci, ...(E1.lines[0]?.pv ?? [])], me), B, me, i, plies, P), g = !l && given(m, E1.lines[0]?.pv?.[0], E1.lines[0]?.pv?.[1]);
      if (l) note = `${cls === 'forced' ? note : cls === 'best' ? `The best ${P.you} can do here.` : 'A fine way out.'} ${l.text}`;
      if (g) note += ` ${sanOf(m.after, E1.lines[0].pv[0])} takes ${P.your} ${NAME[g.type]}, but ${B.lost.some(x => x.home === g.home) ? 'it could not be saved' : uci === best ? 'everything else was worse' : `it barely changes ${P.your} chances`}.`;
    }
    if (BAD.includes(cls)) {
      const r = reason(m, fens[i], E0, E1, bestSan ?? 'another move', P, before, after, i, moves, plies);
      ({ tag, fix, n } = r);
      if (tag === 'allowed-mate' && cls !== 'miss') cls = 'blunder'; // walking into mate is always a blunder
      note = `${cls === 'miss' ? `${mine ? 'Your opponent' : 'You'} had just slipped, and this lets it slide. ` : ''}${r.text}`;
    }

    plies.push({ san: m.san, uci, color: me, cls, loss, best, bestSan, note, fix, tag, n, opening: name || opening, wpBefore: before, line: E1.lines[0]?.pv?.slice(0, 8) ?? [] });
  }

  const accOf = c => accuracyOf(plies.filter(p => p.color === c));
  const counts = { w: {}, b: {} };
  for (const p of plies) counts[p.color][p.cls] = (counts[p.color][p.cls] ?? 0) + 1;
  return { plies, accuracy: { w: accOf('w'), b: accOf('b') }, counts, opening };
}

// ---- "Is this move safe?" ---- Safe means: they can't win a piece or mate you. That is a different question from "is it a good move?":
// the best move can still lose a piece that was lost anyway. e0 and e1 are the engine results before and after the move.
// They take a piece for less than it is worth. Only an answer that takes or checks right away makes up for it: the engine often shows
// "you win it back later" in a lost position, just because the other side has better things to do than save its piece.
function given(m, reply, next) {
  const c = new Chess(m.after), r = reply && new Chess(m.after).move(toMoveArg(reply)); if (!r?.captured || VAL[r.captured] < 3) return null;
  if (exchange(c, r.to) - (m.captured ? VAL[m.captured] : 0) < 2) return null;
  const d = new Chess(r.after), y = next && d.move(toMoveArg(next)); return y && (y.captured || d.inCheck()) ? null : { type: r.captured, home: r.to === m.to ? m.from : r.to, k: 1 };
}
export function judge(fen, uci, e0, e1, known = false) { // known = we already know it loses something
  const m = new Chess(fen).move(toMoveArg(uci)), c = new Chess(m.after), sg = m.color === 'w' ? 1 : -1, t1 = e1.lines[0];
  const p = buildReview({ moves: [m], fens: [fen, m.after] }, [e0, e1], m.color).plies[0], fine = !BAD.includes(p.cls);
  const A = follow(fen, [uci, ...(t1?.pv ?? [])], m.color), now = given(m, t1?.pv?.[0], t1?.pv?.[1]), x = now ?? A.lost.filter(a => a.k <= 5).sort((a, b) => VAL[b.type] - VAL[a.type])[0], got = m.captured ? VAL[m.captured] : 0;
  const mated = t1?.mate != null && Math.sign(t1.mate) === -sg, on = x && (x.home === m.from ? m.to : x.home);
  const bad = mated || !!now || !!x && (A.net <= -3 || (A.net <= -2 && c.get(on)?.color === m.color && exchange(c, on) - got >= 2));
  const too = x && follow(fen, e0.lines[0]?.pv ?? [], m.color).lost.some(b => b.home === x.home);
  const still = bad && fine ? `${uci === p.best ? 'It was still your best move' : 'It was still a good move'}: ${too ? `the ${NAME[x.type]} could not be saved` : uci === p.best ? 'everything else was worse' : 'it barely changes your chances'}.` : '';
  const why = p.best && idea(fen, p.best, 20), top = `${p.bestSan}${why ? `: ${why}` : ''}.`;
  return { bad, still, cls: p.cls, best: p.best, bestSan: p.bestSan, fix: !p.best ? '' : uci === p.best ? (known ? 'By then there was no better move.' : bad ? '' : 'This was also the best move.') : !fine ? p.fix : known ? `Better was ${top}` : `${bad ? '' : 'A good move. '}The very best was ${top}` };
}
// What really happens after a reply someone is worried about? { wins, text }, seen from the player who made the move `uci`. e2 = the engine after the reply.
export function threat(fen, uci, reply, e2) {
  const m = new Chess(fen).move(toMoveArg(uci)), c = new Chess(m.after), r = c.move(toMoveArg(reply)), sg = m.color === 'w' ? 1 : -1, t = e2.lines[0];
  if (c.isCheckmate()) return { wins: true, text: `${r.san} is checkmate.` };
  if (t?.mate != null && Math.sign(t.mate) === -sg) return { wins: true, text: `${r.san} leads to checkmate.` };
  const N = follow(fen, [uci, reply, ...(t?.pv ?? [])], m.color), big = r.captured && VAL[r.captured] >= 3, takes = r.captured && `${r.san} takes your ${NAME[r.captured]}`;
  if (N.net <= -2 || given(m, reply, t?.pv?.[0])) { const x = N.lost[0]; return { wins: true, text: big ? `${takes}.` : `After ${r.san}, you lose ${x ? `the ${NAME[x.type]}` : amount(-N.net)}.` }; }
  if (t?.mate != null) return { wins: false, text: `${takes || `They can play ${r.san}`}, but then you have checkmate.` };
  const y = t?.pv?.[0] && c.move(toMoveArg(t.pv[0])), why = y && idea(y.before, t.pv[0], 20);
  if (r.captured && y?.captured && y.to === r.to) return { wins: false, text: `${takes}, but then ${y.san} takes back.` };
  if (big && y?.captured && VAL[y.captured] >= 3) return { wins: false, text: `${takes}, but then ${y.san} takes their ${NAME[y.captured]}.` };
  if (big && m.captured) return { wins: false, text: `${takes}, but you just took their ${NAME[m.captured]}. So you come out fine.` };
  if (big) return { wins: false, text: `${takes}, but you win it back in a few moves${y ? `, starting with ${y.san}` : ''}.` };
  if (r.captured) return { wins: false, text: `${takes}. That is only one pawn, not a piece.` };
  return { wins: false, text: `They can play ${r.san}, but it wins nothing.${y ? ` You answer ${y.san}${why ? `: ${why}` : ''}.` : ''}` };
}
// The capture that makes a safe move look unsafe, or null.
export function tempting(fen, uci) {
  const m = new Chess(fen).move(toMoveArg(uci)), c = new Chess(m.after), x = pieces(c, m.color).filter(p => VAL[p.type] >= 3 && c.isAttacked(p.square, c.turn())).sort((a, b) => exchange(c, b.square) - exchange(c, a.square) || VAL[b.type] - VAL[a.type])[0];
  const by = x && c.moves({ verbose: true }).filter(k => k.to === x.square).sort((a, b) => (VAL[a.piece] || 99) - (VAL[b.piece] || 99))[0];
  return by ? uciOf(by) : null;
}

// ---- Overview numbers, like chess.com's review screen ----
// White's material minus Black's, and the non-pawn material still on the board (62 at the start).
export function materialOf(fen) {
  let diff = 0, pieces = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = VAL[ch.toLowerCase()];
    if (!v) continue; // kings count 0
    diff += ch === ch.toUpperCase() ? v : -v;
    if (v > 1) pieces += v;
  }
  return { diff, pieces };
}
// Opening until the book ends (at least move 10), endgame once 26 or less of non-pawn material is left.
function phases(R) {
  const lastBook = R.plies.reduce((k, p, i) => (p.cls === 'book' ? i : k), -1);
  return R.plies.map((p, i) => (materialOf(R.fens[i + 1]).pieces <= 26 ? 'endgame' : i <= Math.max(lastBook, 19) ? 'opening' : 'middlegame'));
}
export const PHASES = ['opening', 'middlegame', 'endgame'];
const gradeOf = acc => (acc >= 90 ? 'best' : acc >= 80 ? 'excellent' : acc >= 65 ? 'good' : acc >= 50 ? 'inaccuracy' : 'mistake');
// { w: { opening: 'best' | 'book' | ... | null }, b: {...} } from the average accuracy of each side's moves in each phase.
export function phaseGrades(R) {
  const ph = phases(R), out = { w: {}, b: {} };
  for (const c of ['w', 'b']) for (const name of PHASES) {
    const ms = R.plies.filter((p, i) => p.color === c && ph[i] === name);
    out[c][name] = !ms.length ? null : ms.every(p => p.cls === 'book') ? 'book' : gradeOf(accuracyOf(ms));
  }
  return out;
}
// How well someone played in this game, as an Elo. shortcut: anchored on their real rating, about 40 points per
// accuracy point above or below what's typical at that rating (chess.com's own model isn't public); refine if one is.
export function gameRating(acc, rating) {
  if (!rating) return null;
  const typical = Math.max(62, 55 + rating * 0.013); // chess.com's own scores average 62 all the way from 100 to 1000
  const r = rating + Math.max(-600, Math.min(600, (acc - typical) * 40));
  return Math.round(Math.max(100, Math.min(3200, r)) / 10) * 10;
}
