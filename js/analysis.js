// Game review logic: turns Stockfish evaluations into chess.com-style move classifications
// and plain-English coach explanations. DOM-free (tested by tools/check-analysis.mjs).
import { Chess } from '../vendor/chess.js';
import { winPct } from './engine.js';
import { uciOf, toMoveArg, epd } from './chessutil.js';

export const CLASSES = {
  // The familiar grade colours; `ink` keeps the symbol readable on each, `icon` names an icons.js icon used instead of text.
  brilliant: { label: 'Brilliant', sym: '!!', color: '#26C2A3', ink: '#0B2B24' },
  great: { label: 'Great', sym: '!', color: '#749BBF', ink: '#0F1B26' },
  best: { label: 'Best', sym: 'best', icon: 'star', color: '#81B64C', ink: '#13200A' },
  excellent: { label: 'Excellent', sym: 'ok', icon: 'check', color: '#96BC4B', ink: '#13200A' },
  good: { label: 'Good', sym: 'ok', icon: 'check', color: '#96AF8B', ink: '#13200A' },
  book: { label: 'Book', sym: 'book', icon: 'book', color: '#A88865', ink: '#1E150B' },
  inaccuracy: { label: 'Inaccuracy', sym: '?!', color: '#F7C045', ink: '#2A1F05' },
  mistake: { label: 'Mistake', sym: '?', color: '#FFA459', ink: '#2B1605' },
  miss: { label: 'Miss', sym: 'miss', icon: 'close', color: '#FF7769', ink: '#2B0B07' },
  blunder: { label: 'Blunder', sym: '??', color: '#CA3431', ink: '#FFFFFF' },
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
const sanOf = (fen, uci) => { try { return new Chess(fen).move(toMoveArg(uci)).san; } catch { return null; } };

// The plainest reason a move is useful ("it takes the bishop"), or '' when nothing simple stands out.
export function idea(fen, uci, ply = 99) {
  const c = new Chess(fen);
  let m;
  try { m = c.move(toMoveArg(uci)); } catch { return ''; }
  if (c.isCheckmate()) return "it's checkmate";
  const hit = attackedBy(c, m.to).sort((a, b) => (VAL[b.type] || 99) - (VAL[a.type] || 99)); // king, queen, rook...
  if (hit.length >= 2 && m.piece !== 'k' && !exchange(c, m.to)) return `it attacks the ${hit.slice(0, 2).map(x => NAME[x.type]).join(' and the ')} at once`;
  if (m.captured && VAL[m.captured] >= 3) return `it takes the ${NAME[m.captured]}`;
  if (m.promotion) return `it makes a new ${NAME[m.promotion]}`;
  if (/[kq]/.test(m.flags)) return 'it castles the king to safety';
  if (c.inCheck()) return 'it gives check';
  const loose = hit.filter(x => x.type !== 'k' && (VAL[x.type] > VAL[m.piece] || !c.attackers(x.square, x.color).length));
  if (loose.length) return `it attacks the ${NAME[loose[0].type]} on ${loose[0].square}`;
  if (m.captured) return `it takes the pawn on ${m.to}`;
  if ('nb'.includes(m.piece) && ply < 24 && /[18]/.test(m.from[1])) return `it develops the ${NAME[m.piece]}`;
  if (m.piece === 'p' && ply < 20 && ['c4', 'd4', 'e4', 'c5', 'd5', 'e5'].includes(m.to)) return 'it takes space in the center';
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
  const flip = m.before.split(' '); // the same position with the opponent to move: what was hanging already?
  flip[1] = flip[1] === 'w' ? 'b' : 'w'; flip[3] = '-';
  let was = null;
  try { was = new Chess(flip.join(' ')); } catch { return moved; } // not a legal position with the turn swapped
  if (new Chess(m.before).inCheck()) return moved; // they had to answer the check, so nothing else was left on purpose
  for (const row of c.board()) for (const x of row)
    if (x && x.color === m.color && VAL[x.type] >= 5 && x.square !== m.to && got - exchange(c, x.square) <= -3 && !exchange(was, x.square)) return x;
  return moved;
}

// Why was this move bad? { tag, text, fix }: `tag` feeds the coach's weakness tracker, `text` explains the problem without
// giving away the better move (so you can still try to find it), `fix` names it.
function reason(m, fenBefore, E0, E1, bestSan, P, before, after, ply, moves) {
  const sg = m.color === 'w' ? 1 : -1, start = material(fenBefore);
  const t0 = E0.lines[0], t1 = E1.lines[0];
  const why = t0?.pv?.length ? idea(fenBefore, t0.pv[0], ply) : '';
  const fix = `Better was ${bestSan}${why ? `: ${why}` : ''}.`;
  if (t0?.mate != null && Math.sign(t0.mate) === sg && !(t1?.mate != null && Math.sign(t1.mate) === sg)) {
    const l = playLine(fenBefore, t0.pv, Math.min(5, 2 * Math.abs(t0.mate) - 1));
    return { tag: 'missed-mate', text: `${P.You} had checkmate in ${Math.abs(t0.mate)} here!`, fix: `It was ${l.sans.join(' ')}.` };
  }
  if (t1?.mate != null && Math.sign(t1.mate) === -sg) {
    const l = playLine(m.after, t1.pv, Math.min(5, 2 * Math.abs(t1.mate) - 1));
    return { tag: 'allowed-mate', text: `This walks into checkmate in ${Math.abs(t1.mate)}: ${l.sans.join(' ')}.`, fix };
  }
  if (t1?.pv?.length) {
    const l = playLine(m.after, t1.pv, evenPlies(t1.pv));
    const lost = sg * (start - material(l.fen));
    if (lost >= 2) {
      const c = new Chess(m.after);
      const reply = c.move(toMoveArg(t1.pv[0]));
      if (reply.captured && VAL[reply.captured] >= 3)
        return { tag: 'hung', text: reply.to === m.to ? `That square isn't safe. ${reply.san} just takes ${P.your} ${NAME[reply.captured]}.`
          : `This leaves ${P.your} ${NAME[reply.captured]} on ${reply.to} hanging, and ${reply.san} takes it.`, fix };
      const hit = attackedBy(c, reply.to);
      if (hit.length >= 2 && reply.piece !== 'k')
        return { tag: 'allowed-fork', text: `This allows a fork! ${reply.san} attacks ${P.your} ${hit.map(x => NAME[x.type]).join(' and ')} at the same time.`, fix };
    }
    const o = outcome(m.after, t1.pv, m.color, { start });
    if (o.net <= -2) return { tag: 'allowed-tactic', text: `After ${o.sans.join(' ')}, ${P.you} lose ${amount(-o.net)}.`, fix };
  }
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
    if (o.net >= 2) return { tag: 'missed-win', text: `There was a way to win ${amount(o.net)} here.`, fix: `${bestSan} was the move. After ${o.sans.join(' ')}, ${P.you} win ${amount(o.net)}.` };
  }
  return { tag: 'positional', text: (habit(m, ply, moves, why, P) ?? harm(P, before, after)) + answer(m, t1, P, ply), fix };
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
  if (m.piece === 'k') return `The king loses the right to castle, so it's stuck in the middle.`;
  if (m.piece === 'p' && m.from[0] === 'f') return `Pushing the f-pawn opens the door to ${P.your} own king.`;
  return null;
}
const harm = (P, before, after) => (before >= 60 && after < 55 ? `This lets ${P.your} advantage slip away.`
    : before >= 45 && after < 40 ? `This hands ${P.other} the better game.` : after < 25 ? `${P.You} were already in trouble, and this makes it harder.` : `This gives ${P.other} an easier game.`);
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
    const acc = Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    let bestSan = null;
    if (best) { try { bestSan = new Chess(fens[i]).move(toMoveArg(best)).san; } catch { /* engine gave an odd move */ } }

    const name = inBook && openings[epd(m.after)];
    let cls, sac = null;
    if (name) { cls = 'book'; opening = name; }
    else {
      inBook = false;
      if (uci === best) cls = 'best';
      else if (loss < 2) cls = 'excellent';
      else if (loss < 5) cls = 'good';
      else if (loss < 10) cls = 'inaccuracy';
      else if (loss < 20) cls = 'mistake';
      else cls = 'blunder';

      const prev = plies[i - 1];
      if (['mistake', 'blunder'].includes(cls) && prev && ['mistake', 'blunder', 'miss'].includes(prev.cls) && before > 55)
        cls = 'miss'; // opponent just slipped and this move didn't punish it
      // a sound sacrifice; when you're winning anyway only if it forces mate
      const mates = E1.lines[0]?.mate != null && after > 99;
      if ((cls === 'best' || cls === 'excellent') && after > 35 && (before < 95 || mates) && (sac = sacrifice(m))) cls = 'brilliant';
      else if (cls === 'best' && E0.lines[1] && after < 90) {
        const second = wpMe(E0.lines[1]);
        const recapture = moves[i - 1]?.captured && moves[i - 1].to === m.to;
        if (before - second >= 20 && !recapture && !new Chess(fens[i]).inCheck()) cls = 'great';
      }
    }

    // note = why, in one or two short sentences (the screen already shows "Nxe5 is a mistake" above it); fix = the better move
    let note = '', fix = '', tag = null;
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
    else if (cls === 'good') { note = why ? `${cap(why)}.` : 'Perfectly playable.'; fix = `${bestSan ?? 'Another move'} was a little stronger${bestWhy && bestWhy !== why ? `: ${bestWhy}` : ''}.`; }
    else if (FINE[cls]) note = why ? `${cap(why)}.` : FINE[cls][i % 3];
    else {
      const r = reason(m, fens[i], E0, E1, bestSan ?? 'another move', P, before, after, i, moves);
      ({ tag, fix } = r);
      if (tag === 'allowed-mate' && cls !== 'miss') cls = 'blunder'; // walking into mate is always a blunder
      note = `${cls === 'miss' ? `${mine ? 'Your opponent' : 'You'} had just slipped, and this lets it slide. ` : ''}${r.text}`;
    }

    plies.push({ san: m.san, uci, color: me, cls, loss, acc, best, bestSan, note, fix, tag, opening: name || opening, wpBefore: before, line: E1.lines[0]?.pv?.slice(0, 8) ?? [] });
  }

  // shortcut: plain average of per-move accuracy; Lichess/chess.com use weighted formulas, close enough for coaching
  const accOf = c => { const a = plies.filter(p => p.color === c).map(p => p.acc); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; };
  const counts = { w: {}, b: {} };
  for (const p of plies) counts[p.color][p.cls] = (counts[p.color][p.cls] ?? 0) + 1;
  return { plies, accuracy: { w: accOf('w'), b: accOf('b') }, counts, opening };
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
    out[c][name] = !ms.length ? null : ms.every(p => p.cls === 'book') ? 'book' : gradeOf(ms.reduce((a, p) => a + p.acc, 0) / ms.length);
  }
  return out;
}
// How well someone played in this game, as an Elo. shortcut: anchored on their real rating, about 40 points per
// accuracy point above or below what's typical at that rating (chess.com's own model isn't public); refine if one is.
export function gameRating(acc, rating) {
  if (!rating) return null;
  const typical = 55 + rating * 0.013;
  const r = rating + Math.max(-600, Math.min(600, (acc - typical) * 40));
  return Math.round(Math.max(100, Math.min(3200, r)) / 10) * 10;
}
