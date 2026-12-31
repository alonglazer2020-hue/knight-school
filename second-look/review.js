// Walks you through one of your real games: stops at the moments that mattered, says why, draws it, and lets you try again.
import { stage, find, wait, words, moveName } from './train.js';
import { arrow, badge, danger, snd } from './board.js';
import { analyseMany, winPct, cancel } from '../js/engine.js';
import { parseGame, evaluateGame, buildReview, CLASSES } from '../js/analysis.js';
import { prepare } from '../js/coach.js';

const low = s => s[0].toLowerCase() + s.slice(1);
const done = new Map(); // games already looked at since the page opened

// g = a study record, pgn = its moves. fix = go and replay the mistakes. Resolves when you leave.
export async function review(view, g, pgn, { onLeave, onSeen, fix, back, book }) {
  const S = stage(view, '<span class="part"></span>'), b = S.board; onLeave(() => { cancel(); S.leave(); });
  S.q('.part').textContent = `Against ${g.opp}`;
  S.q('.board').insertAdjacentHTML('afterend', '<div class="odds"><i></i><b></b></div>');
  S.q('.acts').insertAdjacentHTML('afterend', '<div class="graph"></div>');
  let X = done.get(g.u);
  if (!X) {
    const game = parseGame(pgn); b.load(game.fens.at(-1), { view: g.c, free: false });
    S.say('Let me look at this one.', '', 'shut', { quiet: true });
    const ev = await evaluateGame(game, analyseMany, (_, k) => { if (S.alive) S.q('.say p').textContent = `${Math.round(k * 100)}%`; });
    if (!ev || !S.alive) return;
    X = { game, R: buildReview(game, ev, g.c, book), odds: ev.map(e => { const w = winPct(e.lines[0]); return g.c === 'w' ? w : 100 - w; }) }; done.set(g.u, X);
  }
  const { game, R, odds } = X, P = R.plies, last = P.length - 1;
  const key = P.map((p, i) => (p.color === g.c ? ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(p.cls) : p.cls === 'blunder') ? i : -1).filter(i => i >= 0);
  const title = p => `${p.color === g.c ? 'Your' : 'Their'} ${low(moveName(p.san))}: ${p.cls === 'miss' ? 'missed chance' : CLASSES[p.cls].label.toLowerCase()}.`;

  // your chance to win over the whole game; tap to jump
  const W = 300, H = 56, x = i => (W * i) / odds.length, y = v => H - (H * v) / 100;
  S.q('.graph').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Your chance to win during the game"><path d="M0 ${H}${odds.map((v, i) => `L${x(i)} ${y(v)}`).join('')}L${x(odds.length - 1)} ${H}Z"/><line class="half" x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/><line class="here" y1="0" y2="${H}"/></svg><small>Your chance to win during the game. Tap to jump.</small>`;

  let i = -1;
  const draw = () => {
    const m = game.moves[i], p = P[i], v = odds[i + 1];
    b.load(game.fens[i + 1], { view: g.c, free: false, last: m && [m.from, m.to] });
    S.q('.odds i').style.width = `${v}%`; S.q('.odds b').textContent = `Your chance to win: ${Math.round(v)}%`;
    for (const k of ['x1', 'x2']) S.q('.here').setAttribute(k, x(i + 1));
    if (!p) return;
    const mineBad = p.color === g.c && ['blunder', 'mistake', 'miss'].includes(p.cls);
    b.marks([badge(m.to, p.cls), ...(mineBad && p.line[0] ? danger(m.after, p.line[0]) : [])]); S.look(m.to);
  };
  const talk = quiet => { // quiet = stepping through by hand: words only
    const p = P[i]; if (!p) return S.say('The start.', '', '', { quiet: true });
    const bad = ['blunder', 'mistake', 'miss'].includes(p.cls);
    S.say(title(p), words(p.note), bad ? (p.color === g.c ? 'wide' : '') : p.cls === 'inaccuracy' ? '' : 'happy', { quiet });
  };
  const goTo = async j => { // play the moves in between, so nothing teleports
    const step = Math.max(110, Math.min(420, 2600 / Math.max(1, j - i)));
    while (i < j) { i++; draw(); snd(game.moves[i].captured ? 'capture' : 'move'); await wait(step); if (!S.alive) return; }
  };
  S.q('.graph svg').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); jump?.(Math.min(last, Math.max(-1, Math.round((e.clientX - r.left) / r.width * odds.length) - 1))); };
  let jump = null;

  const gave = P.filter(p => p.color === g.c && p.tag === 'hung' && p.cls !== 'inaccuracy').length, peak = Math.round(Math.max(...odds.slice(0, -1)));
  const res = { W: 'You won', D: 'A draw', L: 'You lost' }[g.r];
  draw();
  S.say(`${res} against ${g.opp}.`, `${peak >= 90 && g.r !== 'W' ? `But at one point you had a ${peak}% chance to win. Let’s find where it slipped. ` : ''}${key.length ? `${key.length} moments to look at.` : 'No big moments here. Clean game.'}`, '');
  onSeen(g.u);
  for (;;) {
    const nk = key.find(k => k > i), p = P[i], mineBad = p?.color === g.c && ['blunder', 'mistake', 'miss'].includes(p.cls) && p.best;
    if (nk != null) prepare(`${title(P[nk])} ${words(P[nk].note)}`);
    const a = await Promise.race([S.ask([[nk != null ? 'Next' : i < last ? 'To the end' : 'Finish', 'next', 'go'], ...(mineBad ? [['Try again', 'retry'], ['Show better', 'better']] : []), ['◀', 'prev', 'step'], ['▶', 'step', 'step']]),
      new Promise(r => { jump = r; })]);
    if (!S.alive) return;
    if (typeof a === 'number') { i = a; draw(); talk(true); }
    else if (a === 'prev') { if (i >= 0) { i--; draw(); talk(true); } }
    else if (a === 'step') { if (i < last) { i++; draw(); snd('move'); talk(true); } }
    else if (a === 'retry') { await find(S, { fen: game.fens[i], best: p.best, ask: 'What was better here?', u: g.u, done: words(p.fix) }); if (!S.alive) return; draw(); talk(true); }
    else if (a === 'better') {
      b.load(game.fens[i], { view: g.c, free: false }); await wait(350); if (!S.alive) return;
      b.play(p.best); b.marks([arrow(p.best), badge(p.best.slice(2, 4), 'best')]); S.look(p.best.slice(2, 4)); S.say(`Better: ${low(moveName(p.bestSan))}.`, words(p.fix.replace(/^Better was [^:.]*[:.]\s*/, '')), '');
    } else if (nk != null) { await goTo(nk); if (!S.alive) return; talk(); }
    else if (i < last) { await goTo(last); if (!S.alive) return; S.say(`${res}.`, 'That was the last move.', '', { quiet: true }); }
    else break;
  }
  const n = g.pos.filter(p => p.k !== 'safe' || p.bad).length;
  S.say('What to remember', gave ? `You gave away ${gave} piece${gave > 1 ? 's' : ''} in this game. Before you let go of a piece, look at what they can take.`
    : g.m1 > g.m1f ? 'You missed a checkmate in one. When their king is stuck, look at every check.'
    : g.r !== 'W' && peak >= 90 ? 'You were winning. When you are ahead, trade pieces and keep your king safe.' : 'You kept your pieces safe. Keep taking that second look.', 'happy');
  const a = await S.ask([...(n ? [[`Replay my ${n} mistake${n > 1 ? 's' : ''}`, 'fix', 'go']] : []), ['Done', 'back', n ? '' : 'go']]);
  if (S.alive) (a === 'fix' ? fix : back)();
}
