// Runs training: one position at a time. Every drill is a function (stage, item) => Promise<right on the first try?>.
import { Board, arrow, ring, badge, danger, eyes, lookAt, mood, snd } from './board.js';
import { speak, prepare, hush, spoken, toggle, settings as voice } from '../js/coach.js';
import { GUIDE } from './guide.js';
import * as store from './store.js';
import { plain } from './study.js';
import { Chess } from '../vendor/chess.js';
import { analyse, winPct } from '../js/engine.js';
import { uciOf } from '../js/chessutil.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
const say = (S, title, text = '', m = '', { quiet = false } = {}) => { S.q('.say h2').textContent = title; S.q('.say p').textContent = text; mood(m, S.el); if (quiet) hush(); else speak(`${title} ${text}`); };
const line1 = (title, text) => `${title} ${text}`; // what say() will read out, to get it ready early
const cap = s => s[0].toUpperCase() + s.slice(1);
const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const NAV = { first: 'To the start', prev: 'One move back', step: 'One move forward', last: 'To the end' };

// Board, Eyes and speech, shared by every training screen. ask([[label, value, look]]) shows buttons and waits for one.
export function stage(view, head = '') {
  view.innerHTML = `<section class="stage"><div class="peek">${eyes()}<div class="board"></div></div>
    <div class="panel"><div class="top">${head}<button class="talk" aria-pressed="${voice.voice}">Voice ${voice.voice ? 'on' : 'off'}</button></div><div class="say" aria-live="polite"><h2></h2><p></p></div><div class="acts"></div><p class="src"></p><small class="vstatus" role="status"></small></div></section>`;
  const keys = e => { const v = { ArrowRight: 'step', ArrowLeft: 'prev' }[e.key]; if (v) view.querySelector(`.acts [data-v=${v}]`)?.click(); };
  addEventListener('keydown', keys);
  const S = { el: view, q: s => view.querySelector(s), alive: true, gone: null, move: null };
  S.gone = new Promise(r => { S.leave = () => { S.alive = false; removeEventListener('keydown', keys); hush(); r(null); }; });
  S.q('.talk').onclick = e => { const on = toggle('voice'); e.target.textContent = `Voice ${on ? 'on' : 'off'}`; e.target.setAttribute('aria-pressed', on); if (on) speak(line1(S.q('.say h2').textContent, S.q('.say p').textContent)); };
  S.board = new Board(S.q('.board'), m => { lookAt(S.board.at(m.to), view); S.move?.(m); });
  S.say = (...a) => say(S, ...a);
  S.look = sq => lookAt(sq ? S.board.at(sq) : null, view);
  S.ask = acts => Promise.race([S.gone, new Promise(res => {
    S.q('.acts').innerHTML = acts.map(([t, v, c = '']) => `<button data-v="${v}" class="${c}"${NAV[v] ? ` aria-label="${NAV[v]}"` : ''}>${t}</button>`).join('');
    S.q('.acts').onclick = e => { const b = e.target.closest('button'); if (b) res(b.dataset.v); };
  })]);
  S.clear = () => { S.q('.acts').innerHTML = ''; };
  // waits for a move on the board or a button
  S.turn = acts => Promise.race([S.ask(acts), new Promise(res => { S.move = m => { S.move = null; res(m); }; })]).then(x => { S.move = null; return x; });
  return S;
}
const NEXT = [['Next', 'next', 'go']];
const from = p => (p.u ? `From your game against ${p.opp}, move ${p.n}.` : p.src ?? '');

// "You want to play this. Safe, or does it lose something?" If it loses something you have to show how.
async function safe(S, p) {
  const b = S.board, me = p.fen.split(' ')[1], san = new Chess(p.fen).move({ from: p.mv.slice(0, 2), to: p.mv.slice(2, 4), promotion: p.mv[4] });
  b.load(p.fen, { view: me, free: false }); b.marks([arrow(p.mv)]); S.look(p.mv.slice(2, 4));
  S.say(`${san.san[0] === 'O' ? 'Castling' : `${cap(names[san.piece])}${san.captured ? ` takes ${names[san.captured]} on` : ' to'} ${san.to}`}: safe or not?`, 'What can they take, check or attack after it?', '', { quiet: true });
  if (p.bad) prepare(line1('That is what goes wrong.', words(p.note))), prepare(line1('It loses something.', words(p.note)));
  const a = await S.ask([['Safe', 'safe', 'go alt'], ['Not safe', 'bad', 'go alt']]); if (!S.alive) return;
  const right = (a === 'bad') === !!p.bad;
  S.clear(); b.play(p.mv); await wait(450);
  if (!p.bad) { snd(right ? 'yes' : 'no'); S.say(right ? 'Right, it was safe.' : 'This one was safe.', right ? 'You looked and nothing was hanging. Play it with confidence.' : 'Nothing gets lost here. Being careful is good, but check for a real threat before you say no.', right ? 'happy' : 'low'); }
  else {
    const re = { from: p.re.slice(0, 2), to: p.re.slice(2, 4) };
    if (right) {
      S.say('Good eye. Now show me.', 'Play their best answer.', '', { quiet: true }); b.lock(false);
      for (;;) {
        const m = await S.turn([['Show me', 'show']]); if (!S.alive) return;
        if (m === 'show') { b.play(p.re); break; }
        if (m.to === re.to && (m.from === re.from || m.captured)) break;
        if (b.chess.isCheckmate()) break;
        await wait(350); b.undo(); snd('no'); S.look(re.to); S.say('Not that one.', 'Follow my eyes.', 'wide');
      }
    } else { mood('wide', S.el); S.look(re.to); await wait(500); b.play(p.re); }
    b.lock(); snd(right ? 'yes' : 'no'); b.marks(danger(san.after, p.re, true)); S.look(re.to);
    S.say(right ? 'That is what goes wrong.' : 'It loses something.', words(p.note), right ? 'happy' : 'wide');
  }
  await S.ask(NEXT); return right;
}

// Find the move. p.best = one move, p.sol = a whole solution (Lichess), otherwise any checkmate.
export async function find(S, p) {
  const b = S.board, me = p.fen.split(' ')[1], mate = !p.best && !p.sol; let right = true, k = 0;
  const line = p.sol ?? (p.best ? [p.best] : null), good = mate ? new Chess(p.fen).moves({ verbose: true }).filter(m => m.san.endsWith('#')).map(uciOf) : null;
  b.load(p.fen, { view: me }); S.look(null);
  const ask = () => S.say(p.ask ?? (mate ? 'Checkmate in one. Find it.' : 'They left something free. Take it.'), `You are ${me === 'w' ? 'White' : 'Black'}.${mate ? ' Look at every check.' : ''}`, '', { quiet: true });
  ask();
  for (let miss = 0; ;) {
    const m = await S.turn([['Hint', 'hint'], ['Show me', 'show']]); if (!S.alive) return;
    const goal = mate ? good[0] : line[k];
    if (m === 'hint') { right = false; S.look(goal.slice(0, 2)); b.marks([ring(goal.slice(0, 2), 'blue')]); S.say('Follow my eyes.', 'That piece does it.', ''); continue; }
    if (m === 'show') { right = false; b.play(goal); }
    const u = m === 'show' ? goal : uciOf(m);
    let ok = mate ? good.includes(u) : u === goal || b.chess.isCheckmate();
    if (!ok && p.best) { // another capture can be just as good: ask the engine instead of saying no
      S.say('Hmm.', 'Checking that one.', 'shut', { quiet: true }); b.lock();
      const [x, y] = [await analyse(p.fen, { depth: 12 }), await analyse(b.chess.fen(), { depth: 12 })]; if (!S.alive) return;
      const w = r => { const v = winPct(r?.lines[0]); return me === 'w' ? v : 100 - v; };
      ok = w(x) - w(y) < 4;
    }
    if (!ok) { right = false; miss++; snd('no'); await wait(350); b.undo(); b.lock(false); if (miss > 1) S.look(goal.slice(0, 2)); S.say('Not that one.', miss > 1 ? 'Follow my eyes.' : mate ? 'The king can still get out. Try another check.' : 'Look again.', 'low'); continue; }
    k++;
    if (!mate && line[k] && !b.chess.isGameOver()) { b.lock(); await wait(500); if (!S.alive) return; b.play(line[k++]); if (line[k]) { b.lock(false); S.say('Keep going.', 'Find the next move.'); continue; } }
    b.lock(); snd('yes'); const to = b.last[1]; S.look(to); b.marks([badge(to, 'best')]);
    S.say(mate || b.chess.isCheckmate() ? 'Checkmate.' : p.done ? 'Yes, that is better.' : 'Yes, take it.', p.done ? p.done : right ? (p.u ? 'You missed this in the real game. Not this time.' : 'First try.') : p.u ? 'Got there. You will see this one again tomorrow.' : 'Got there.', 'happy');
    await S.ask(NEXT); return right;
  }
}

// Win a winning position against the engine.
async function win(S, p) {
  const b = S.board, me = p.fen.split(' ')[1]; let right = true, moves = 0;
  const intro = () => S.say(p.name ? `${p.name}: win it.` : 'You were winning this. Finish it.', p.name ? 'Make their king’s box smaller, bring your own king closer, then mate. Before each move ask: can their king still move?' : `You were way ahead here and didn’t win. This time you will.`);
  b.load(p.fen, { view: me }); S.look(null); intro();
  for (;;) {
    const m = await S.turn([['Hint', 'hint'], ['Start again', 'again'], ['Skip', 'skip']]); if (!S.alive) return;
    if (m === 'skip') return false;
    if (m === 'again') { right = false; moves = 0; b.load(p.fen, { view: me }); intro(); continue; }
    if (m === 'hint') { right = false; const r = await analyse(b.chess.fen(), { depth: 14 }); if (!S.alive) return; if (r?.best) { b.marks([arrow(r.best)]); S.look(r.best.slice(2, 4)); S.say('Try this.', '', ''); } continue; }
    moves++;
    if (b.chess.isCheckmate()) { b.lock(); snd('win'); S.say(`Checkmate in ${moves} moves.`, right ? 'Clean. That is a full point instead of half.' : 'Done. Next time without help.', 'happy'); await S.ask(NEXT); return right; }
    if (b.chess.isStalemate()) { right = false; snd('no'); mood('wide', S.el); S.say('Stalemate. That is a draw.', 'Their king is not in check and has nowhere to go. Take it back and leave him one square.', 'wide'); b.lock(); await S.ask([['Take it back', 'x', 'go']]); if (!S.alive) return; b.undo(); b.lock(false); S.say('Look again.', 'Which moves leave their king a square, or give check?'); continue; }
    b.lock(); const r = await analyse(b.chess.fen(), { depth: 12 }); if (!S.alive) return;
    await wait(250); if (!S.alive) return;
    if (r?.best) b.play(r.best);
    S.look(b.last[1]);
    if (b.chess.isGameOver()) { right = false; snd('no'); S.say('The win is gone.', b.chess.isCheckmate() ? 'They mated you.' : 'That is a draw now. Start again.', 'wide'); await S.ask([['Start again', 'x', 'go']]); if (!S.alive) return; moves = 0; b.load(p.fen, { view: me }); intro(); continue; }
    b.lock(false);
    if (moves === 20) S.say('Taking a while?', 'Bring your king closer. The queen can’t do it alone.');
  }
}

// An opening line: arrows and reasons the first time, from memory after that. p.box > 0 means you've done it before.
async function line(S, p) {
  const b = S.board, L = p.moves.split(' '), first = !p.box; let right = true;
  b.load(new Chess().fen(), { view: p.side, free: false }); S.look(null);
  S.say(p.name, first ? 'Follow the arrows. I’ll tell you why each move is there.' : 'From memory this time.');
  for (let k = 0; k < L.length; k++) {
    if (b.chess.turn() !== p.side) { b.lock(); await wait(k ? 700 : 900); if (!S.alive) return; b.play(L[k]); S.look(b.last[1]); continue; }
    b.lock(false); const goal = new Chess(b.chess.fen()).move(L[k]);
    if (first) { b.marks([arrow(uciOf(goal))]); S.look(goal.to); }
    for (let miss = 0; ;) {
      const m = await S.turn(first ? [] : [['Show me', 'show']]); if (!S.alive) return;
      if (m === 'show') { right = false; b.play(L[k]); break; }
      if (m.san === goal.san) break;
      right = false; miss++; snd('no'); await wait(300); b.undo(); b.marks([miss > 1 || first ? arrow(uciOf(goal)) : ring(goal.from, 'blue')]); S.look(goal.from); S.say('Not in this line.', miss > 1 || first ? 'Follow the arrow.' : 'This piece moves.', 'low');
    }
    if (k === L.length - 1) break; // its reason goes into the closing words
    S.say(moveName(goal.san), p.notes[k] ?? '');
    if (first) await wait(p.notes[k] ? 900 : 0); // time to read why
  }
  b.lock(); snd('yes'); S.say(first ? 'That is the line.' : right ? 'You know this one.' : 'Nearly there.', first ? `${p.notes[L.length - 1] ?? ''} You’ll play it from memory next time.`.trim() : right ? 'It comes back in a few days.' : 'It comes back tomorrow.', 'happy');
  await S.ask(NEXT); return right;
}

const DRILL = { safe, mate: find, free: find, win, line };

// Plays through [{ id, name, why, items }] and reports each answer. Resolves to { right, total } or null if you left.
export async function run(view, parts, { onAnswer, onLeave }) {
  const total = parts.reduce((a, s) => a + s.items.length, 0); let n = 0, right = 0;
  const S = stage(view, `<span class="part"></span><div class="track"><i></i></div>`); onLeave(S.leave);
  const met = store.get('met', []);
  for (const s of parts) {
    S.q('.part').textContent = s.name;
    const k0 = s.items[0]?.k;
    if (!met.includes(k0)) { // first time with this drill: show how it works
      S.q('.src').textContent = '';
      for (const g of GUIDE[k0]) {
        S.board.load(g.fen, { view: 'w', free: false }); S.board.marks([...g.arrows.map(a => (a[0] === '!' ? arrow(a.slice(1), 'red') : arrow(a))), ...(g.rings ?? []).map(q => ring(q))]);
        S.look(g.arrows[0]?.slice(-2) ?? g.rings?.[0]); S.say(g.title, g.text);
        const a = await S.ask([['Got it', 'next', 'go'], ['Skip', 'skip']]); if (!S.alive) return null;
        if (a === 'skip') break;
      }
      met.push(k0); store.set('met', met);
    }
    for (const p of s.items) {
      S.q('.part').textContent = s.name; S.q('.track i').style.width = `${100 * n / total}%`; S.q('.src').textContent = from(p);
      const ok = await DRILL[p.k](S, p); if (!S.alive) return null;
      n++; if (ok) right++; onAnswer(p, !!ok);
    }
  }
  return { right, total };
}
export const words = t => plain(t ?? '', spoken);
export const moveName = san => words(/^[a-h][1-8]/.test(san) ? `pawn to ${san}` : san); // "d6" -> "Pawn to d6"
export { esc, wait };

