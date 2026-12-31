// Game review in the same order and with the same words as chess.com: a report (accuracy, grades, game rating), then the coach
// walks you through the key moves with Show, Best, Retry and Next.
import { stage, find, wait, words } from './train.js';
import { arrow, badge, danger, gradeIcon, snd } from './board.js';
import { analyseMany, winPct, cancel } from '../js/engine.js';
import { parseGame, evaluateGame, buildReview, phaseGrades, gameRating, CLASSES, PHASES } from '../js/analysis.js';
import { prepare } from '../js/coach.js';
import { icon } from '../js/icons.js';

const SLIP = ['mistake', 'miss', 'blunder'], KEY = ['brilliant', 'great', ...SLIP];
const VERDICT = { brilliant: 'is brilliant', great: 'is a great move', tricky: 'is tricky', best: 'is best', excellent: 'is excellent', good: 'is good', book: 'is a book move', forced: 'is forced', inaccuracy: 'is an inaccuracy', mistake: 'is a mistake', miss: 'is a miss', blunder: 'is a blunder' };
// What the Show button plays: [its name, how many moves of the line, whose idea it is]
const SHOW = { hung: ['Show lost piece', 1, 'red'], 'allowed-fork': ['Show fork', 3, 'red'], 'allowed-tactic': ['Show why', 4, 'red'], 'already-lost': ['Show why', 3, 'red'], 'allowed-mate': ['Show checkmate', 9, 'red'], positional: ['Show idea', 2, 'red'],
  'missed-mate': ['Show checkmate', 9, 'green'], 'missed-fork': ['Show fork', 3, 'green'], 'missed-win': ['Show miss', 3, 'green'] };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const score = (l, sign = true) => (l.mate != null ? `${sign && l.mate < 0 ? '-' : ''}M${Math.abs(l.mate)}` : Math.abs(l.cp) >= 9000 ? (l.cp > 0 ? '1-0' : '0-1') : `${sign ? (l.cp < 0 ? '-' : '+') : ''}${(Math.abs(l.cp) / 100).toFixed(sign ? 2 : 1)}`);
// Clock after each move and seconds spent on it, from chess.com's notes in the moves.
function clocks(pgn) {
  const [base, inc = 0] = (pgn.match(/\[TimeControl "([\d+]+)"/)?.[1] ?? '').split('+').map(Number);
  const left = [...pgn.matchAll(/%clk (\d+):(\d+):([\d.]+)/g)].map(m => m[1] * 3600 + m[2] * 60 + +m[3]);
  return left.map((t, i) => ({ left: `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, took: base ? Math.max(0, (left[i - 2] ?? base) + inc - t) : null }));
}
const done = new Map(); // games already looked at since the page opened

// g = a study record, pgn = its moves. fix = go and replay the mistakes. Resolves when you leave.
export async function review(view, g, pgn, { onLeave, onSeen, fix, back, book }) {
  const S = stage(view, '<button class="report" hidden>Report</button><span class="part"></span>'), b = S.board; onLeave(() => { cancel(); S.leave(); });
  const root = S.q('.stage'), sees = l => (g.c === 'w' ? winPct(l) : 100 - winPct(l)); // the win chance from your side
  root.classList.add('review'); S.q('.part').textContent = 'Game review';
  S.q('.board').insertAdjacentHTML('beforebegin', '<div class="bar" aria-hidden="true"><i></i><b></b></div>');
  S.q('.peek').insertAdjacentHTML('afterbegin', '<div class="side"></div>'); S.q('.peek').insertAdjacentHTML('beforeend', '<div class="side"></div>');
  S.q('.acts').insertAdjacentHTML('beforebegin', '<div class="sum"></div>');
  S.q('.acts').insertAdjacentHTML('afterend', '<div class="graph"></div><div class="moves"></div>');
  let X = done.get(g.u);
  if (!X) {
    const game = parseGame(pgn); b.load(game.fens.at(-1), { view: g.c, free: false });
    S.say('Let me look at this one.', '', 'shut', { quiet: true });
    const ev = await evaluateGame(game, analyseMany, (_, k) => { if (S.alive) S.q('.say p').textContent = `${Math.round(k * 100)}%`; });
    if (!ev || !S.alive) return;
    X = { game, ev, R: buildReview(game, ev, g.c, book) }; done.set(g.u, X);
  }
  const { game, R, ev } = X, P = R.plies, last = P.length - 1, H = game.headers, clk = clocks(pgn);
  const lastBook = P.reduce((k, p, i) => (p.cls === 'book' ? i : k), -1);
  const key = P.map((p, i) => i).filter(i => (i === lastBook && i > 0) || (P[i].color === g.c ? KEY : ['brilliant', 'great', 'blunder']).includes(P[i].cls));
  const mine = p => p?.color === g.c, notBest = p => p?.best && p.uci !== p.best && !['book', 'forced'].includes(p.cls);

  // ---- the graph (White's side is light, like the bar) and the move list; both jump to a move ----
  let i = -1, jump = null;
  const W = 300, T = 60, x = k => (W * k) / Math.max(1, last + 1), y = k => T - (T * winPct(ev[k].lines[0])) / 100;
  S.q('.graph').innerHTML = `<svg viewBox="0 0 ${W} ${T}" preserveAspectRatio="none" role="img" aria-label="Who was better during the game"><path d="M0 ${T}${ev.map((_, k) => `L${x(k)} ${y(k)}`).join('')}V${T}Z"/><line class="half" x1="0" x2="${W}" y1="${T / 2}" y2="${T / 2}"/>${
    P.map((p, k) => (KEY.includes(p.cls) ? `<line class="dot" x1="${x(k + 1)}" x2="${x(k + 1)}" y1="${y(k + 1)}" y2="${y(k + 1)}" stroke="${CLASSES[p.cls].color}"/>` : '')).join('')}<line class="here" x1="0" x2="0" y1="0" y2="${T}"/></svg>`;
  S.q('.graph svg').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); jump?.(Math.min(last, Math.max(-1, Math.round((e.clientX - r.left) / r.width * (last + 1)) - 1))); };
  S.q('.moves').innerHTML = P.map((p, k) => `${k % 2 ? '' : `<span>${k / 2 + 1}.</span>`}<button data-i="${k}">${[...KEY, 'tricky', 'inaccuracy'].includes(p.cls) ? gradeIcon(p.cls) : ''}${esc(p.san)}</button>`).join('');
  S.q('.moves').onclick = e => { const m = e.target.closest('button'); if (m) jump?.(+m.dataset.i); };
  S.q('.report').onclick = () => jump?.('report');

  // ---- the report ----
  const name = c => (c === 'w' ? H.White : H.Black), elo = c => +(c === 'w' ? H.WhiteElo : H.BlackElo) || null, ph = phaseGrades({ ...R, fens: game.fens });
  const row = (label, f, mid = '', cls = '') => `<tr class="${cls}"><th scope="row">${label}</th><td>${f('w')}</td><td>${mid}</td><td>${f('b')}</td></tr>`, always = ['brilliant', 'great', 'best', ...SLIP];
  S.q('.sum').innerHTML = `<table><tr><td></td>${['w', 'b'].map(c => `<th scope="col">${c === g.c ? 'You' : esc(name(c))}</th>`).join('<td></td>')}</tr>
    ${row('Accuracy', c => `<b class="num ${c}">${R.accuracy[c].toFixed(1)}</b>`)}
    ${Object.entries(CLASSES).map(([k, c]) => row(c.label, s => `<b style="--g:${c.color}">${R.counts[s][k] ?? 0}</b>`, gradeIcon(k), always.includes(k) ? '' : 'more')).join('')}
    <tr><td colspan="4"><button class="all">Show all grades</button></td></tr>
    ${row('Game rating', c => `<b class="num ${c}">${gameRating(R.accuracy[c], elo(c)) ?? '–'}</b>`)}
    ${PHASES.map(k => row(k[0].toUpperCase() + k.slice(1), c => (ph[c][k] ? `<span title="${CLASSES[ph[c][k]].label}">${gradeIcon(ph[c][k])}</span>` : '–'))).join('')}</table>`;
  S.q('.all').onclick = e => { const on = S.q('.sum').classList.toggle('open'); e.target.textContent = on ? 'Show fewer' : 'Show all grades'; };

  // ---- one position ----
  const bar = l => { const w = winPct(l), c = S.q('.bar').classList; c.toggle('flip', g.c === 'b'); c.toggle('up', (w >= 50) === (g.c === 'w')); c.toggle('white', w >= 50); S.q('.bar').style.setProperty('--w', `${w}%`); S.q('.bar b').textContent = score(l, false); };
  const busy = on => root.classList.toggle('busy', on); // a line is playing or you are trying a move: no jumping away
  const draw = () => {
    const m = game.moves[i], p = P[i]; busy(false); bar(ev[i + 1].lines[0]);
    b.load(game.fens[i + 1], { view: g.c, free: false, last: m && [m.from, m.to] });
    S.q('.here').setAttribute('x1', x(i + 1)); S.q('.here').setAttribute('x2', x(i + 1));
    const [top, bot] = view.querySelectorAll('.side'), strip = c => { const k = (i >= 0 && (i % 2 === 0) === (c === 'w')) ? i : i - 1, t = clk[k]; return `<b>${esc(name(c))}</b> (${elo(c) ?? '?'})${t ? `<span>${k === i && t.took != null ? `<small>${t.took.toFixed(t.took < 10 ? 1 : 0)}s</small>` : ''}${t.left}</span>` : ''}`; };
    top.innerHTML = strip(g.c === 'w' ? 'b' : 'w'); bot.innerHTML = strip(g.c);
    S.q('.moves .on')?.classList.remove('on'); const cell = S.q(`.moves [data-i="${i}"]`); if (cell) { cell.classList.add('on'); const box = S.q('.moves'); box.scrollTop = cell.offsetTop - box.offsetTop - box.clientHeight / 2 + cell.offsetHeight / 2; }
    if (!p) return b.marks([]);
    const slip = mine(p) && SLIP.includes(p.cls), better = mine(p) && notBest(p) && p.cls !== 'excellent';
    b.marks([badge(m.to, p.cls), ...(slip && /^(hung|allowed)/.test(p.tag) && p.line[0] ? danger(m.after, p.line[0]) : []), ...(better ? [arrow(p.best, 'green')] : [])]); S.look(m.to);
  };
  const lines = k => { // what the coach says at move k: [headline, text, better move]
    const p = P[k], t = clk[k]?.took;
    return [`${p.san} ${VERDICT[p.cls]}.`, k === lastBook && R.opening ? `That’s the ${R.opening.slice(4)}. The known opening moves end here.`
      : `${words(p.note)}${mine(p) && SLIP.includes(p.cls) && t != null && t < 5 ? ` You took ${Math.max(1, Math.round(t))} second${Math.round(t) > 1 ? 's' : ''}.` : ''}`, mine(p) && p.fix && p.cls !== 'good' ? words(p.fix) : ''].filter(Boolean); // always say the better move
  };
  const bubble = (cls, title, l) => { S.q('.say h2').innerHTML = `${gradeIcon(cls)}<span>${esc(title.replace(/\.$/, ''))}</span><i class="${winPct(l) >= 50 ? 'w' : 'b'}">${score(l)}</i>`; };
  const talk = (quiet = false) => {
    const p = P[i]; if (!p) return S.say('The start.', 'Press Next for the first key move.', '', { quiet: true });
    const [head, note, fix] = lines(i), text = [note, fix].filter(Boolean).join(' '), bad = SLIP.includes(p.cls);
    S.say(head, text, bad ? (mine(p) ? 'wide' : 'happy') : p.cls === 'inaccuracy' ? '' : 'happy', { quiet }); bubble(p.cls, head, ev[i + 1].lines[0]);
    if (fix) S.q('.say p').innerHTML = `${esc(note)}<span class="fix">${gradeIcon('best')}<span>${esc(fix)}</span></span>`;
    if (!quiet && mine(p)) { if (p.cls === 'blunder') snd('no'); else if (['brilliant', 'great'].includes(p.cls)) snd('yes'); }
  };
  const goTo = async j => { // play the moves in between, so nothing teleports
    const step = Math.max(110, Math.min(420, 2600 / Math.max(1, j - i)));
    view.querySelectorAll('.acts button').forEach(x => { x.disabled = true; });
    while (i < j) { i++; draw(); S.say(P[i].san, '', '', { quiet: true }); bubble(P[i].cls, P[i].san, ev[i + 1].lines[0]); snd(game.moves[i].captured ? 'capture' : 'move'); await wait(step); if (!S.alive) return; }
  };
  const showOf = p => { // the line behind the coach's words
    if (!p || p.cls === 'book') return null;
    const [name, max, brush] = SHOW[p.tag] ?? ['Show follow-up', 3, 'orange'], n = p.n ?? max, label = /skewer/.test(p.note) ? 'Show skewer' : name, from = brush === 'green' ? i : i + 1, pv = ev[from].lines[0]?.pv ?? [];
    return pv.length > (p.tag ? 0 : 1) ? { label, brush, fen: game.fens[from], pv: pv.slice(0, n) } : null;
  };
  const show = async s => {
    S.clear(); busy(true); b.load(s.fen, { view: g.c, free: false });
    for (const [k, u] of s.pv.entries()) {
      const color = k % 2 === 0 ? s.brush : s.brush === 'orange' ? 'orange' : 'blue';
      b.marks([arrow(u, color)]); S.look(u.slice(2, 4)); await wait(850); if (!S.alive) return;
      try { b.play(u); } catch { break; } await wait(650); if (!S.alive) return;
      if (b.chess.isGameOver()) break;
    }
  };
  const pick = acts => Promise.race([S.ask(acts), new Promise(r => { jump = r; })]);
  const nav = [['first', 'first'], ['prev', 'prev'], ['next', 'step'], ['last', 'last']].map(([n, v]) => [icon(n), v, 'step']);

  const res = { W: 'You won', D: 'A draw', L: 'You lost' }[g.r], peak = Math.round(Math.max(...ev.slice(0, -1).map(e => sees(e.lines[0]))));
  onSeen(g.u);
  review: for (;;) {
    root.dataset.view = 'report'; S.q('.report').hidden = true; i = last; draw(); b.marks([]);
    const slips = P.filter(p => mine(p) && SLIP.includes(p.cls)).length, stars = P.filter(p => mine(p) && ['brilliant', 'great'].includes(p.cls)).length;
    S.say(`${res} against ${g.opp}.`, `${peak >= 90 && g.r !== 'W' ? `You had a ${peak}% chance to win at one point. ` : ''}${stars ? `${stars} great find${stars > 1 ? 's' : ''}. ` : ''}${slips ? `${slips} move${slips > 1 ? 's' : ''} to fix.` : 'No big slips. Clean game.'}`, '');
    const a0 = await pick([['Start review', 'go', 'go']]); if (!S.alive) return;
    root.dataset.view = 'walk'; S.q('.report').hidden = false; i = -1; draw();
    let first = a0;
    for (;;) {
      const nk = key.find(k => k > i), p = P[i], s = showOf(p);
      if (nk != null) prepare(lines(nk).join(' '));
      if (first === 'go') talk(true);
      const a = first ?? await pick([...(s ? [[s.label, 'show']] : []), ...(notBest(p) ? [['Best move', 'best']] : []), ...(mine(p) && [...SLIP, 'inaccuracy'].includes(p.cls) && p.best ? [['Retry', 'retry']] : []),
        [nk != null ? 'Next' : i < last ? 'To the end' : 'Finish', 'next', 'go'], ...nav]);
      if (!S.alive) return; first = null;
      if (a === 'report') continue review;
      if (typeof a === 'number') { i = a; draw(); talk(true); }
      else if (a === 'first') { i = -1; draw(); talk(true); }
      else if (a === 'last') { i = last; draw(); talk(true); }
      else if (a === 'prev') { if (i >= 0) { i--; draw(); talk(true); } }
      else if (a === 'step') { if (i < last) { i++; draw(); snd(game.moves[i].captured ? 'capture' : 'move'); talk(true); } }
      else if (a === 'show') { await show(s); if (!S.alive) return; busy(false); const r = await pick([['Back to the game', 'back', 'go']]); if (!S.alive) return; if (r === 'report') continue review; if (typeof r === 'number') i = r; draw(); if (typeof r === 'number') talk(true); }
      else if (a === 'retry') { busy(true); bar(ev[i].lines[0]); await find(S, { fen: game.fens[i], best: p.best, ask: 'What was better here?', u: g.u, done: words(p.fix) }); if (!S.alive) return; draw(); first = 'next'; }
      else if (a === 'best') {
        S.clear(); bar(ev[i].lines[0]); b.load(game.fens[i], { view: g.c, free: false }); b.marks([arrow(p.best, 'green')]); await wait(700); if (!S.alive) return;
        b.play(p.best); b.marks([badge(p.best.slice(2, 4), 'best')]); S.look(p.best.slice(2, 4)); S.say(`${p.bestSan} is best.`, words((p.fix ?? '').replace(/^Better was [^:.]*[:.]\s*/, '')), ''); bubble('best', `${p.bestSan} is best`, ev[i].lines[0]);
        if (/gets ready|few moves/.test(p.fix)) for (const u of ev[i].lines[0].pv.slice(1, /few moves/.test(p.fix) ? 5 : 3)) { await wait(1100); if (!S.alive) return; b.play(u); b.marks([arrow(u, 'green')]); S.look(u.slice(2, 4)); } // the reason comes two moves later
        const r = await pick([['Back to the game', 'back', 'go']]); if (!S.alive) return; if (r === 'report') continue review; if (typeof r === 'number') i = r; draw(); talk(true);
      } else if (a === 'next') {
        if (nk != null) { await goTo(nk); if (!S.alive) return; talk(); }
        else if (i < last) { await goTo(last); if (!S.alive) return; talk(true); }
        else break;
      }
    }
    break;
  }
  const n = g.pos.filter(p => p.k !== 'safe' || p.bad).length, gave = P.filter(p => mine(p) && p.tag === 'hung' && p.cls !== 'inaccuracy').length;
  busy(true); S.say('What to remember', gave ? `You gave away ${gave} piece${gave > 1 ? 's' : ''} in this game. Before you let go of a piece, look at what they can take.`
    : g.m1 > g.m1f ? 'You missed a checkmate in one. When their king is stuck, look at every check.'
    : g.r !== 'W' && peak >= 90 ? 'You were winning. When you are ahead, trade pieces and keep your king safe.' : 'You kept your pieces safe. Keep taking that second look.', 'happy');
  const a = await S.ask([...(n ? [[`Replay my ${n} mistake${n > 1 ? 's' : ''}`, 'fix', 'go']] : []), ['Done', 'back', n ? '' : 'go']]);
  if (S.alive) (a === 'fix' ? fix : back)();
}
