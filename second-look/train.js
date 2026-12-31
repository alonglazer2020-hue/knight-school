// Runs training: one position at a time. Every drill is a function (stage, item) => Promise<right on the first try?>.
import { Board, arrow, ring, badge, danger, eyes, gradeIcon, lookAt, mood, snd } from './board.js';
import { speak, prepare, hush, spoken, toggle, settings as voice } from '../js/coach.js';
import { GUIDE } from './guide.js';
import * as store from './store.js';
import { plain } from './study.js';
import { Chess } from '../vendor/chess.js';
import { analyse, winPct } from '../js/engine.js';
import { judge, threat, tempting, terminalEval } from '../js/analysis.js';
import { uciOf, toMoveArg } from '../js/chessutil.js';
import { icon } from '../js/icons.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
// fix = the better move, on its own line with a green star
const say = (S, title, text = '', m = '', { quiet = false, fix = '' } = {}) => {
  S.said = [title, text, m, { fix }]; S.q('.say h2').textContent = title;
  S.q('.say p').innerHTML = `${esc(text)}${fix ? ` <span class="fix">${gradeIcon('best')}<span>${esc(fix)}</span></span>` : ''}`;
  mood(m, S.el); if (quiet) hush(); else speak([title, text, fix].filter(Boolean).join(' '));
};
const line1 = (title, text) => `${title} ${text}`; // what say() will read out, to get it ready early
const cap = s => s.charAt(0).toUpperCase() + s.slice(1); // '' stays ''
const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const NAV = { first: 'To the start', prev: 'One move back', step: 'One move forward', last: 'To the end' };

// Board, Eyes and speech, shared by every training screen. ask([[label, value, look]]) shows buttons and waits for one.
export function stage(view, head = '') {
  view.innerHTML = `<section class="stage"><div class="peek">${eyes()}<div class="board"></div></div>
    <div class="panel"><div class="top">${head}<button class="talk" aria-pressed="${voice.voice}">Voice ${voice.voice ? 'on' : 'off'}</button></div><div class="say" aria-live="polite"><h2></h2><p></p></div><div class="acts"></div><button class="prevq" hidden>${icon('prev')} Previous question</button><p class="src"></p><small class="vstatus" role="status"></small></div></section>`;
  const keys = e => { const v = { ArrowRight: 'step', ArrowLeft: 'prev' }[e.key]; if (v) view.querySelector(`.acts [data-v=${v}]`)?.click(); };
  addEventListener('keydown', keys);
  const S = { el: view, q: s => view.querySelector(s), move: null }; let go;
  S.arm = () => { S.alive = true; S.gone = new Promise(r => { go = r; }); }; S.arm();
  S.stop = () => { S.alive = false; hush(); go(null); }; // ends the question on screen; S.arm() starts a new one
  S.leave = () => { S.left = true; removeEventListener('keydown', keys); S.stop(); };
  S.done = async right => { await S.ask(NEXT); return right; }; // how a question ends; run() replaces it
  S.q('.prevq').onclick = () => S.prev?.();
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

const look = fen => terminalEval(fen) ?? analyse(fen, { depth: 16, ms: 1500 });
const tail = e => ({ lines: [{ ...e.lines[0], pv: e.lines[0].pv.slice(1) }] }); // the same line, one move later

// Plays the best move, and what it was for when the reason comes later. fix = the coach's words about it.
export async function showBest(S, { fen, best, name, fix, pv }, onPlay) {
  const b = S.board; S.clear(); b.load(fen, { view: b.view, free: false }); b.marks([arrow(best, 'green')]); await wait(700); if (!S.alive) return;
  b.play(best); b.marks([badge(best.slice(2, 4), 'best')]); S.look(best.slice(2, 4));
  S.say(`${name} is best.`, cap(words((fix ?? '').replace(/^.*?(Better was|The very best was) [^:.]*[:.]\s*/, '')))); onPlay?.();
  if (/gets ready|few moves/.test(fix)) for (const u of pv.slice(1, /few moves/.test(fix) ? 5 : 3)) { await wait(1100); if (!S.alive) return; b.play(u); b.marks([arrow(u, 'green')]); S.look(u.slice(2, 4)); }
}

// "You want to play this. Safe, or does it lose something?" If you say it isn't, you show what worries you and the engine plays it out,
// so any answer that really wins something counts, and a worry that doesn't gets a real reason.
async function safe(S, p) {
  const b = S.board, me = p.fen.split(' ')[1], san = new Chess(p.fen).move(toMoveArg(p.mv));
  const looked = Promise.all([look(p.fen), look(san.after)]).catch(() => []).then(([e0, e1]) => { // think while you do
    const J = e0?.best && e1 ? judge(p.fen, p.mv, e0, e1, !!p.bad) : null, bad = !!(p.bad || J?.bad), re = p.re ?? e1?.best;
    const note = !bad ? '' : words(p.bad ? p.note.replace(/(checkmate in (?:[3-9]|\d\d)):.*$/, '$1.') : `${threat(p.fen, p.mv, re, tail(e1)).text} ${J.still}`), fix = words(J?.fix);
    if (bad && S.alive) for (const t of ['Not safe.', 'That is what goes wrong.']) prepare([t, note, fix].filter(Boolean).join(' ')); // the voice is ready when you answer
    return { e0, e1, J, bad, re, note, fix };
  });
  b.load(p.fen, { view: me, free: false }); b.marks([arrow(p.mv)]); S.look(p.mv.slice(2, 4));
  S.say(`${san.san[0] === 'O' ? 'Castling' : `${cap(names[san.piece])}${san.captured ? ` takes ${names[san.captured]} on` : ' to'} ${san.to}`}: safe or not?`, 'Safe means they can’t win a piece or checkmate you.', '', { quiet: true });
  const a = await S.ask([['Safe', 'safe', 'go alt'], ['Not safe', 'bad', 'go alt']]); if (!S.alive) return;
  S.clear(); b.play(p.mv); mood('shut', S.el);
  const [{ e0, e1, J, bad, re, note, fix }] = await Promise.all([looked, wait(450)]); if (!S.alive) return;
  const best = J?.best && J.best !== p.mv ? { fen: p.fen, best: J.best, name: moveName(J.bestSan), fix: J.fix, pv: e0.lines[0].pv } : null;
  const end = (right, title, text) => { snd(right ? 'yes' : 'no'); S.say(title, text, right ? 'happy' : bad ? 'wide' : 'low', { fix }); return S.done(right, best); };
  // their reply is on the board: play it out
  const test = async u => { b.lock(); S.clear(); S.say('Let me check that.', '', 'shut', { quiet: true }); const e = await look(b.chess.fen()).catch(() => null); return e && { ...threat(p.fen, p.mv, u, e), e }; };
  const answer = async e => { const u = e.best; if (!u) return; await wait(700); if (!S.alive) return; b.play(u); b.marks([arrow(u, 'green')]); S.look(u.slice(2, 4)); };

  if (!bad) {
    let m = 'none';
    if (a === 'bad') { S.say('What worries you?', 'Play their move on the board. I’ll show you what happens.', '', { quiet: true }); b.lock(false); m = await S.turn([['I’m not sure', 'none']]); if (!S.alive) return; S.clear(); }
    const u = m === 'none' ? e1 && tempting(p.fen, p.mv) : uciOf(m); let T = null;
    if (u) { if (m === 'none') { await wait(300); if (!S.alive) return; b.play(u); } T = await test(u); if (!S.alive) return; }
    if (T?.wins) return end(a === 'bad', a === 'bad' ? 'You are right.' : 'Not quite.', words(T.text));
    if (T) { b.marks([arrow(u, 'red')]); await answer(T.e); if (!S.alive) return; }
    return end(a === 'safe', a === 'safe' ? 'Right, it is safe.' : 'This one is safe.', T ? words(T.text) : 'Nothing they can take, check or attack wins anything here.');
  }
  if (a === 'safe') { mood('wide', S.el); S.look(re.slice(2, 4)); await wait(500); b.play(re); b.marks(danger(san.after, re, true)); return end(false, 'Not safe.', note); }
  S.say('Right, not safe. Now show me why.', 'Play their move.', 'happy', { quiet: true }); b.lock(false);
  for (;;) {
    const m = await S.turn([['Show me', 'show']]); if (!S.alive) return; b.lock(); S.clear();
    const u = m === 'show' ? re : uciOf(m);
    if (m === 'show') b.play(re);
    if (u === re) { b.marks(danger(san.after, re, true)); S.look(re.slice(2, 4)); return end(true, 'That is what goes wrong.', note); }
    const T = await test(u); if (!S.alive) return;
    const sees = l => (me === 'w' ? winPct(l) : 100 - winPct(l)), hurt = T && e0 ? sees(e0.lines[0]) - sees(T.e.lines[0]) : 0; // win chance this reply takes from you
    if (T?.wins || hurt >= 10) {
      const same = T.e && e1 && sees(T.e.lines[0]) - sees(e1.lines[0]) < 5, top = moveName(new Chess(san.after).move(toMoveArg(re)).san);
      b.marks(danger(san.after, u, true)); S.look(u.slice(2, 4));
      return end(true, 'Yes, that hurts.', `${words(T.wins ? T.text : `${m.san} gives them a much better game.`)}${same ? '' : ` Even stronger was ${top[0].toLowerCase() + top.slice(1)}. ${note}`}`);
    }
    if (T) { await answer(T.e); if (!S.alive) return; await wait(1200); if (!S.alive) return; if (T.e.best) b.undo(); }
    b.undo(); b.lock(false); snd('no'); S.look(re.slice(2, 4)); S.say('You are right that it’s not safe, but look for something stronger.', T ? words(T.text) : '', '');
  }
}

// Find the move. p.best = one move, p.sol = a whole solution (Lichess), otherwise any checkmate.
export async function find(S, p) {
  const b = S.board, me = p.fen.split(' ')[1], mate = !p.best && !p.sol; let right = true, k = 0;
  const line = p.sol ?? (p.best ? [p.best] : null), good = mate ? new Chess(p.fen).moves({ verbose: true }).filter(m => m.san.endsWith('#')).map(uciOf) : null;
  b.load(p.fen, { view: me }); S.look(null);
  const ask = () => S.say(p.ask ?? (mate ? 'Checkmate in one. Find it.' : 'They left something free. Take it.'), `You are ${me === 'w' ? 'White' : 'Black'}.${mate ? ' Look at every check.' : ''}`, '', { quiet: true });
  ask();
  for (let miss = 0; ;) {
    const m = await S.turn([['Hint', 'hint'], ['Best move', 'show']]); if (!S.alive) return;
    const goal = mate ? good[0] : line[k];
    if (m === 'hint') { right = false; S.look(goal.slice(0, 2)); b.marks([ring(goal.slice(0, 2), 'blue')]); S.say('Follow my eyes.', 'That piece does it.', ''); continue; }
    if (m === 'show') { right = false; b.play(goal); }
    const u = m === 'show' ? goal : uciOf(m);
    let ok = mate ? good.includes(u) : u === goal || b.chess.isCheckmate(), fair = false, why = '';
    if (!ok && p.best) { // another capture can be just as good: ask the engine instead of saying no
      S.say('Hmm.', 'Checking that one.', 'shut', { quiet: true }); b.lock();
      const [x, y] = [await analyse(p.fen, { depth: 12 }), terminalEval(b.chess.fen()) ?? await analyse(b.chess.fen(), { depth: 12 })]; if (!S.alive) return;
      const w = r => { const v = winPct(r?.lines[0]); return me === 'w' ? v : 100 - v; }, d = w(x) - w(y), T = y?.best && threat(p.fen, u, y.best, tail(y));
      ok = d < 4; fair = !T?.wins && d < 12; why = T?.wins ? words(T.text) : fair ? 'It loses nothing, but another move does more.' : '';
    }
    if (!ok) {
      if (mate) why = m.san.includes('+') ? 'The king can still get out. Try another check.' : 'That isn’t check. Look at every check you have.';
      if (!fair) right = false; miss++; snd(fair ? 'move' : 'no'); await wait(350); if (!S.alive) return; b.undo(); b.lock(false); if (miss > 1) S.look(goal.slice(0, 2));
      S.say(fair ? 'Good move, but there is a better one.' : 'Not that one.', `${why || 'Look again.'}${miss > 1 ? ' Follow my eyes.' : ''}`, fair ? '' : 'low'); continue;
    }
    k++;
    if (!mate && line[k] && !b.chess.isGameOver()) { b.lock(); await wait(500); if (!S.alive) return; b.play(line[k++]); if (line[k]) { b.lock(false); S.say('Keep going.', 'Find the next move.'); continue; } }
    b.lock(); snd('yes'); const to = b.last[1]; S.look(to); b.marks([badge(to, 'best')]);
    S.say(mate || b.chess.isCheckmate() ? 'Checkmate.' : p.done ? 'Yes, that is better.' : 'Yes, take it.', p.done ? p.done : right ? (p.u ? 'You missed this in the real game. Not this time.' : 'First try.') : p.u ? 'Got there. You will see this one again tomorrow.' : 'Got there.', 'happy');
    return S.done(right);
  }
}

// Win a winning position against the engine.
async function win(S, p) {
  const b = S.board, me = p.fen.split(' ')[1]; let right = true, moves = 0;
  const intro = () => S.say(p.name ? `${p.name}: win it.` : 'You were winning this. Finish it.', p.name ? 'Make their king’s box smaller, bring your own king closer, then mate. Before each move ask: can their king still move?' : `You were way ahead here and didn’t win. This time you will.`);
  b.load(p.fen, { view: me }); S.look(null); intro();
  for (;;) {
    const m = await S.turn([['Best move', 'hint'], ...(moves ? [['Take back', 'undo']] : []), ['Start again', 'again'], ['Skip', 'skip']]); if (!S.alive) return;
    if (m === 'skip') return false;
    if (m === 'again') { right = false; moves = 0; b.load(p.fen, { view: me }); intro(); continue; }
    if (m === 'undo') { right = false; moves--; b.undo(); b.undo(); S.say('One move back.', 'Try something else.', '', { quiet: true }); continue; }
    if (m === 'hint') { right = false; const r = await analyse(b.chess.fen(), { depth: 14 }); if (!S.alive) return; if (r?.best) { b.marks([arrow(r.best, 'green')]); S.look(r.best.slice(2, 4)); S.say('Try this.', 'Follow the green arrow.', '', { quiet: true }); } continue; }
    moves++;
    if (b.chess.isCheckmate()) { b.lock(); snd('win'); S.say(`Checkmate in ${moves} moves.`, right ? 'Clean. That is a full point instead of half.' : 'Done. Next time without help.', 'happy'); return S.done(right); }
    if (b.chess.isStalemate()) { right = false; moves--; snd('no'); mood('wide', S.el); S.say('Stalemate. That is a draw.', 'Their king is not in check and has nowhere to go. Take it back and leave him one square.', 'wide'); b.lock(); await S.ask([['Take it back', 'x', 'go']]); if (!S.alive) return; b.undo(); b.lock(false); S.say('Look again.', 'Which moves leave their king a square, or give check?'); continue; }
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
  return S.done(right);
}

const DRILL = { safe, mate: find, free: find, win, line };

// Plays through [{ id, name, why, items }] and reports each answer. Resolves to { right, total } or null if you left.
export async function run(view, parts, { onAnswer, onLeave }) {
  const total = parts.reduce((a, s) => a + s.items.length, 0); let n = 0, right = 0;
  const S = stage(view, `<span class="part"></span><div class="track"><i></i></div>`); onLeave(S.leave);
  const met = store.get('met', []), log = []; // log = what you answered, so you can go back to it
  const history = f => { S.prev = f; S.q('.prevq').hidden = !f; };
  S.done = async (right, best = null) => { // remember how the question ended
    const h = S.board.chess.history({ verbose: true });
    S.entry = { fen: h[0]?.before ?? S.board.chess.fen(), ucis: h.map(uciOf), view: S.board.view, marks: S.board.list, said: S.said, best }; return right;
  };
  const head = (p, part) => { S.q('.part').textContent = part; S.q('.src').textContent = from(p); };
  // Shows answered question j. You can step through its moves, see the best move, try it again, or walk back through earlier questions.
  const recap = async (j, last) => {
    for (let fresh = last === 'Next'; ; fresh = false) {
      const e = log[j], n = e.ucis.length; let k = n; head(e.p, e.part);
      const show = () => { const c = new Chess(e.fen); let m; for (const u of e.ucis.slice(0, k)) m = c.move(toMoveArg(u)); S.board.load(c.fen(), { view: e.view, free: false, last: m && [m.from, m.to] }); S.board.marks(k === n ? e.marks : k ? [] : e.p.mv ? [arrow(e.p.mv)] : []); S.look(m?.to); };
      const tell = () => S.say(...e.said.slice(0, 3), { ...e.said[3], quiet: true });
      if (!fresh) { show(); tell(); }
      for (;;) {
        const back = new Promise(r => history(j ? () => r('prevq') : null));
        const a = await Promise.race([back, S.ask([...(e.best ? [['Best move', 'best']] : []), ['Try again', 'again'], [j < log.length - 1 ? 'Next' : last, 'next', 'go'], ...(n ? [[icon('prev'), 'prev', 'step'], [icon('next'), 'step', 'step']] : [])])]); if (!S.alive) return;
        if (a === 'prev') { k = Math.max(0, k - 1); show(); continue; }
        if (a === 'step') { k = Math.min(n, k + 1); show(); continue; }
        if (a === 'best') { history(null); await showBest(S, e.best); if (!S.alive) return; await S.ask([['Back to the question', 'back', 'go']]); if (!S.alive) return; k = n; show(); tell(); continue; }
        if (a === 'prevq') { j--; break; }
        if (a === 'again') { history(null); S.entry = null; await DRILL[e.p.k](S, e.p); if (!S.alive) return; if (S.entry) log[j] = { ...S.entry, p: e.p, part: e.part }; break; }
        if (j === log.length - 1) return; j++; break;
      }
    }
  };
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
      S.q('.track i').style.width = `${100 * n / total}%`;
      let ok;
      for (;;) {
        let back = false; head(p, s.name); S.entry = null; history(log.length ? () => { back = true; S.stop(); } : null);
        ok = await DRILL[p.k](S, p); if (S.left) return null;
        if (!back) break;
        S.arm(); await recap(log.length - 1, 'Back to my question'); if (S.left) return null; // then this question starts over
      }
      n++; if (ok) right++; onAnswer(p, !!ok); S.q('.track i').style.width = `${100 * n / total}%`;
      if (S.entry) { log.push({ ...S.entry, p, part: s.name }); await recap(log.length - 1, 'Next'); if (S.left) return null; }
    }
    history(null);
  }
  return { right, total };
}
export const words = t => plain(t ?? '', spoken);
export const moveName = san => words(/^[a-h][1-8]/.test(san) ? `pawn to ${san}` : san); // "d6" -> "Pawn to d6"
export { esc, wait };

