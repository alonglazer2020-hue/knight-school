// Game Review: import from chess.com / Lichess / PGN, analyse with Stockfish, and walk through it with the coach.
import { Board, arrow, circle, uciOf } from './board.js';
import { coachBox, say, sfx, hush, prepare } from './coach.js';
import { analyse, analyseMany, winPct } from './engine.js';
import { parseGame, buildReview, evaluateGame, CLASSES, BAD, materialOf, phaseGrades, gameRating, PHASES } from './analysis.js';
import { Chess } from '../vendor/chess.js';
import * as store from './store.js';
import { setPage, openChat, sanLine } from './ai-coach.js';
import { bumpToday } from './levels.js';
import { account, games as ccGames, pgnOf } from './chesscom.js';
import { icon, iconPaths } from './icons.js';
import { WEAK } from './home.js';

const badge = c => `<i class="sym" style="background:${c.color};color:${c.ink}">${c.icon ? icon(c.icon) : c.sym}</i>`;

const MAX_SAVED = 30;
const RV = 6; // review format: 6 = also says when a good move still loses a piece, 5 = explanations that know what was already lost, 4 = chess.com's grades and accuracy, 3 = deeper check of key moments, note (why) and fix (the better move) kept apart
let pending = null; // game picked from the list, waiting to be analysed
let openingsP = null;
const openings = () => (openingsP ??= fetch('vendor/openings.json').then(r => r.json()).catch(() => ({})));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const resultOf = pgn => pgn.match(/\[Result "([^"]+)"\]/)?.[1] ?? '*';

async function chesscomGames(user) {
  const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  if (!r.ok) throw new Error(`chess.com doesn't know the username "${user}".`);
  const { archives = [] } = await r.json();
  const games = [];
  for (const url of archives.slice(-3).reverse()) {
    const a = await (await fetch(url)).json();
    games.push(...(a.games ?? []).reverse());
    if (games.length >= 25) break;
  }
  return games.filter(g => g.rules === 'chess' && g.pgn).slice(0, 25).map(g => ({
    key: g.url, pgn: g.pgn, white: g.white.username, black: g.black.username,
    wr: g.white.rating, br: g.black.rating, speed: g.time_class, date: g.end_time * 1000,
  }));
}
async function lichessGames(user) {
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=25&pgnInJson=true&clocks=false&evals=false`, { headers: { Accept: 'application/x-ndjson' } });
  if (!r.ok) throw new Error(`Lichess doesn't know the username "${user}".`);
  return (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.variant === 'standard').map(g => ({
    key: 'https://lichess.org/' + g.id, pgn: g.pgn, white: g.players.white.user?.name ?? 'Computer', black: g.players.black.user?.name ?? 'Computer',
    wr: g.players.white.rating, br: g.players.black.rating, speed: g.speed, date: g.createdAt,
  }));
}
const fetchGames = (src, u) => (src === 'lichess' ? lichessGames(u) : chesscomGames(u));

function myColorIn(g) {
  const u = (store.get('username', '') || '').toLowerCase();
  if (g.black && g.black.toLowerCase() === u) return 'b';
  return 'w';
}

function openGame(g) {
  pending = g;
  location.hash = '#/review/' + encodeURIComponent(g.key);
}

// Open one of your synced chess.com games (by its URL) for review; already-reviewed games open instantly.
export async function reviewChesscom(key) {
  if (store.get('rv.' + key, null)?.v >= RV) { location.hash = '#/review/' + encodeURIComponent(key); return; }
  const g = ccGames().find(x => x.key === key), pgn = await pgnOf(key);
  if (!g || !pgn) throw new Error("Couldn't load that game from chess.com.");
  const h = k => pgn.match(new RegExp('\\[' + k + ' "([^"]*)"\\]'))?.[1];
  openGame({ key, pgn, white: h('White'), black: h('Black'), wr: +h('WhiteElo') || undefined, br: +h('BlackElo') || undefined, myColor: g.c, date: g.t });
}

// The graph of White's winning chances; used live while analysing (positions not checked yet are skipped).
const graphArea = (evals, n) => {
  const pts = Array.from({ length: n + 1 }, (_, i) => (evals[i] ? `L${i} ${100 - winPct(evals[i])}` : '')).filter(Boolean);
  return `<rect width="${n}" height="100" class="gbg"/><path class="garea" d="M0 100 ${pts.join(' ')} V100 Z"/><line x1="0" x2="${n}" y1="50" y2="50" class="gmid"/>`;
};

// Used by the Coach page's one-click button.
export async function reviewLatest() {
  if (account() && ccGames()[0]) return reviewChesscom(ccGames()[0].key);
  const g = (await fetchGames(store.get('source', 'chesscom'), store.get('username', '')))[0];
  if (!g) throw new Error('No games found.');
  openGame(g);
}

// Rows for synced chess.com games (Coach page and Review page share them).
const RES = { W: 'Won', L: 'Lost', D: 'Draw' };
const ctlText = c => { const [base, inc] = String(c ?? '').split('+'); return base.includes('/') ? 'Daily' : `${Math.round(+base / 60) || base}${inc ? '|' + inc : ''}`; };
// "Nov 22", or "Feb 13, 2025" for an earlier year
const dateOf = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
export function gameRows(list) {
  const all = ccGames();
  return list.map(g => {
    const prev = all.find(x => x.tc === g.tc && x.t < g.t), d = prev && g.me ? g.me - prev.me : null;
    const rv = store.get('rv.' + g.key, null);
    return `<li class="grow"><span class="res ${g.res}" title="${RES[g.res]}">${g.res}</span>
      <span class="who"><b>${esc(g.opp)}</b> <small>(${g.oppR ?? '?'})</small><small class="open">${dateOf(g.t)} · ${esc(g.open || g.tc)}</small></span>
      <span class="tc">${g.tc === 'daily' ? 'Daily' : `${g.tc[0].toUpperCase() + g.tc.slice(1)} ${ctlText(g.ctl)}`}</span>
      <span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d == null ? '' : d > 0 ? '+' + d : d < 0 ? '−' + -d : '±0'}</span>
      <span class="acc" title="${rv ? 'Your accuracy' : 'Not reviewed yet'}">${rv ? Math.round(rv.accuracy[rv.myColor]) + '%' : ''}</span>
      <button class="link rv" data-key="${esc(g.key)}">Review</button></li>`;
  }).join('');
}
export function bindGameRows(root, onError) {
  root.querySelectorAll('.rv').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Loading…';
    try { await reviewChesscom(b.dataset.key); } catch (e) { b.disabled = false; b.textContent = 'Review'; onError?.(e.message); }
  });
}

export function reviewIndex(view) {
  if (account()) return reviewMine(view);
  reviewImport(view);
}
function reviewMine(view, tc = 'all') {
  const all = ccGames(), saved = store.get('reviews', []);
  const tcs = ['rapid', 'blitz', 'bullet', 'daily'].filter(t => all.some(g => g.tc === t));
  const list = all.filter(g => tc === 'all' || g.tc === tc).slice(0, 30);
  view.innerHTML = `<div class="page"><h1>Game Review</h1>
    <p class="sub">Your newest chess.com games. Pick one: Stockfish 17 grades every move, Coach Knox explains your mistakes, and they become puzzles.</p>
    <section class="card"><div class="card-head"><h2>Your games</h2><span class="m">${account().username} · chess.com</span></div>
      ${tcs.length > 1 ? `<div class="seg tcs">${['all', ...tcs].map(t => `<button type="button" data-tc="${t}" class="${t === tc ? 'active' : ''}">${t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>` : ''}
      ${list.length ? `<ol class="gamelist">${gameRows(list)}</ol>` : '<p class="sub">No games yet. Play one on chess.com, then come back.</p>'}<p class="err" role="status"></p></section>
    <details class="card"><summary>Review a game from somewhere else (Lichess or a PGN)</summary><div class="importbox"></div></details>
    ${saved.length ? `<h2>Past reviews</h2><div class="games">${saved.map(x => `<a class="game" href="#/review/${encodeURIComponent(x.key)}"><span>${esc(x.title)}</span><span class="m">${x.acc != null ? Math.round(x.acc) + '% accuracy' : ''}</span></a>`).join('')}</div>` : ''}
  </div>`;
  bindGameRows(view, m => { view.querySelector('.err').textContent = m; });
  view.querySelectorAll('[data-tc]').forEach(b => b.onclick = () => reviewMine(view, b.dataset.tc));
  reviewImport(view.querySelector('.importbox'), true);
}
function reviewImport(view, embedded = false) {
  let src = store.get('source', 'chesscom');
  const saved = store.get('reviews', []);
  view.innerHTML = `${embedded ? '' : `<div class="page"><h1>Game Review</h1>
    <p class="sub">Free, unlimited reviews with Stockfish 17. Every move gets a grade and an explanation, and your mistakes become puzzles. Tip: connect your chess.com account in Settings and your games show up here by themselves.</p>`}
    <div class="panel">
      <div class="seg"><button data-src="chesscom">chess.com</button><button data-src="lichess">Lichess</button></div>
      <form class="row user"><input name="u" placeholder="Your username" autocomplete="username" value="${esc(store.get('username', ''))}"><button class="primary">Load my games</button></form>
      <div class="games"></div>
      <details><summary>Or paste a PGN</summary><textarea placeholder="[Event ...] 1. e4 e5 ..."></textarea>
        <div class="row"><label><input type="checkbox" class="asblack"> I played Black</label><button class="b-pgn primary">Review</button></div></details>
    </div>
    ${!embedded && saved.length ? `<h2>Past reviews</h2><div class="games">${saved.map(s => `<a class="game" href="#/review/${encodeURIComponent(s.key)}">
      <span>${esc(s.title)}</span><span class="m">${s.acc != null ? Math.round(s.acc) + '% accuracy' : ''}</span></a>`).join('')}</div>` : ''}
  ${embedded ? '' : '</div>'}`;
  const $ = s => view.querySelector(s);
  const paint = () => view.querySelectorAll('.seg button').forEach(b => b.classList.toggle('active', b.dataset.src === src));
  view.querySelectorAll('.seg button').forEach(b => b.onclick = () => { src = b.dataset.src; store.set('source', src); paint(); });
  paint();

  $('form.user').onsubmit = async e => {
    e.preventDefault();
    const u = e.target.u.value.trim();
    if (!u) return;
    store.set('username', u);
    const box = $('.games');
    box.innerHTML = '<p class="sub">Loading games...</p>';
    try {
      const games = await fetchGames(src, u);
      if (!games.length) { box.innerHTML = '<p class="sub">No games found.</p>'; return; }
      box.innerHTML = games.map((g, i) => {
        const me = myColorIn(g), res = resultOf(g.pgn);
        const outcome = res === '1/2-1/2' ? 'Draw' : (res === '1-0') === (me === 'w') ? 'Won' : res === '*' ? '' : 'Lost';
        const opp = me === 'w' ? `${g.black} (${g.br ?? '?'})` : `${g.white} (${g.wr ?? '?'})`;
        return `<button class="game" data-i="${i}"><span><i class="dot ${me}"></i>vs ${esc(opp)}</span>
          <span class="m"><b class="${outcome.toLowerCase()}">${outcome}</b> · ${esc(g.speed)} · ${new Date(g.date).toLocaleDateString()}</span></button>`;
      }).join('');
      box.querySelectorAll('.game').forEach(b => b.onclick = () => openGame(games[+b.dataset.i]));
    } catch (err) {
      box.innerHTML = `<p class="err">${esc(err.message || 'Could not load games. Check the username and your connection.')}</p>`;
    }
  };

  $('.b-pgn').onclick = () => {
    const pgn = $('textarea').value.trim();
    try { parseGame(pgn); } catch { return alert('That PGN could not be read. Copy it from chess.com: Share → PGN.'); }
    let h = 0; for (const ch of pgn) h = (h * 31 + ch.charCodeAt(0)) | 0;
    const hd = new Chess(); hd.loadPgn(pgn);
    const H = hd.getHeaders();
    const asBlack = $('.asblack').checked;
    openGame({ key: 'pgn-' + (h >>> 0).toString(36), pgn, white: H.White ?? 'White', black: H.Black ?? 'Black', myColor: asBlack ? 'b' : 'w' });
  };
}

export async function reviewGame(view, key) {
  const cached = store.get('rv.' + key, null);
  if (cached && (cached.v >= RV || pending?.key !== key)) return renderReview(view, cached); // old ones too, unless re-analysing
  if (!pending || pending.key !== key) { location.hash = '#/review'; return; }
  const g = pending;

  view.innerHTML = `<div class="play review analysing"><div class="boardcol"><div class="evalwrap"><div class="evalbar"><div class="fill"></div></div><div class="board"></div></div></div>
    <aside class="side"><div class="coachslot"></div><svg class="graph" preserveAspectRatio="none"></svg>
    <div class="progress"><div></div></div><p class="sub ptext" role="status"></p></aside></div>`;
  const $ = s => view.querySelector(s);
  $('.coachslot').append(coachBox());
  const board = new Board($('.board'));
  let game;
  try { game = parseGame(g.pgn); } catch { say("I couldn't read that game's moves."); return; }
  const myColor = g.myColor ?? myColorIn(g), n = game.moves.length;
  board.load(game.fens[0], { orientation: myColor === 'w' ? 'white' : 'black', interactive: false });
  $('.evalbar').classList.toggle('flipped', myColor === 'b');
  $('.graph').setAttribute('viewBox', `0 0 ${n} 100`);
  say("Ooh, a new game! Give me a few seconds, I'm checking every move.", 'think');

  // Live preview: the board and the graph follow the engine, and the coach reacts when something big happens.
  let at = -1, spoke = performance.now(), deep = false;
  const onEach = (evals, share, second) => {
    if (!view.isConnected) return;
    $('.progress div').style.width = `${100 * share}%`;
    $('.graph').innerHTML = graphArea(evals.map(e => e?.lines[0]), n);
    if (second) {
      $('.ptext').textContent = 'Taking a closer look at the big moments';
      if (!deep) { deep = true; say("I've seen it all. Now let me look deeper at the big moments.", 'think', { quiet: true }); }
      return;
    }
    let i = at; while (i < n && evals[i + 1]) i++; // as far as everything is checked
    if (i === at) return;
    const before = at < 0 ? 50 : winPct(evals[at].lines[0]), now = winPct(evals[i].lines[0]);
    at = i;
    if (i > 0) board.load(game.fens[i], { interactive: false, lastMove: [game.moves[i - 1].from, game.moves[i - 1].to] });
    $('.fill').style.height = `${now}%`;
    $('.ptext').textContent = `Move ${Math.ceil(i / 2)} of ${Math.ceil(n / 2)}`;
    if (Math.abs(now - before) >= 20 && performance.now() - spoke > 2200) {
      spoke = performance.now();
      say(`Whoa, something happened around move ${Math.ceil(i / 2)}! We'll talk about that.`, 'wow', { quiet: true });
    }
  };
  let evals;
  try { evals = await evaluateGame(game, analyseMany, onEach); } catch (e) { console.error(e); return say('My chess engine stopped working. Close other tabs, reload the page and try again.', 'sad'); }
  if (!evals || !view.isConnected) return; // user left the page
  const rv = buildReview(game, evals, myColor, await openings());
  const R = {
    v: RV, key, myColor, white: g.white, black: g.black, wr: g.wr, br: g.br, result: resultOf(g.pgn), date: g.date ?? Date.now(),
    fens: game.fens, moves: game.moves.map(m => ({ from: m.from, to: m.to })),
    evals: evals.map(e => e.lines[0] ? { cp: e.lines[0].cp, mate: e.lines[0].mate } : { cp: 0, mate: null }),
    ...rv,
  };
  saveReview(R);
  renderReview(view, R, true);
}

function saveReview(R) {
  const mine = R.plies.map((p, i) => ({ ...p, i })).filter(p => p.color === R.myColor);
  const title = `${R.white} vs ${R.black} · ${R.result}`;
  // index + full data, keeping only the newest MAX_SAVED
  let list = store.get('reviews', []).filter(x => x.key !== R.key);
  list.unshift({ key: R.key, title, acc: R.accuracy[R.myColor], date: R.date });
  for (const old of list.slice(MAX_SAVED)) store.del('rv.' + old.key);
  list = list.slice(0, MAX_SAVED);
  store.set('reviews', list);
  store.set('rv.' + R.key, R);
  bumpToday('reviewed', true);

  // coach stats
  const tags = {};
  for (const p of mine) if (p.tag && p.cls !== 'inaccuracy') tags[p.tag] = (tags[p.tag] ?? 0) + 1;
  const early = mine.filter(p => ['mistake', 'blunder'].includes(p.cls) && p.i < 20).length;
  const games = store.get('games', []).filter(x => x.key !== R.key);
  games.unshift({ key: R.key, date: R.date, acc: R.accuracy[R.myColor], tags, early, opening: R.opening, counts: R.counts[R.myColor] });
  store.set('games', games.slice(0, 50));

  // your mistakes become puzzles
  const ms = store.get('mistakes', []);
  for (const p of mine) {
    if (!['mistake', 'blunder', 'miss'].includes(p.cls) || !p.best || ms.some(x => x.fen === R.fens[p.i])) continue;
    ms.push({ fen: R.fens[p.i], best: p.best, bestWp: p.wpBefore, played: p.san, note: `In the game you played ${p.san}. ${p.bestSan} was the move.`, themes: p.tag ? [p.tag] : [], game: R.key });
  }
  store.set('mistakes', ms.slice(-200));
}

// ---- Coach Knox's reactions (picked by move number, so a move always gets the same line and its voice can be prepared) ----
const REACT = {
  brilliant: ['WOW!', 'Are you serious?!', 'Stop it. That is beautiful!', 'Frame this one!'],
  great: ['What a find!', 'Great eye!', 'You saw it!', "That's the one!"],
  best: ['Nice!', 'Clean.', 'Yes!', 'Love it.'],
  excellent: ['Good stuff.', 'Solid.', 'Nice.'],
  blunder: ['Oof.', 'Ouch.', 'Oh no, no, no.', 'My heart!'],
  mistake: ['Hmm.', 'Not quite.', 'Careful!', 'Ah, wait.'],
  miss: ['So close!', 'You had them!', 'Aw, you let them go.'],
  inaccuracy: ['Meh.', 'A bit off.', 'Could be better.'],
};
const THEIRS = {
  brilliant: ['Okay, wow. Respect.'],
  great: ['Good move by them.', 'They found it.'],
  blunder: ['Ooh, they messed up!', 'Gift time!', 'Look at this!'],
  mistake: ['They slipped here.', 'Your chance!'],
};
const VERDICT = {
  tricky: 'is tricky.', forced: 'is forced.', brilliant: 'is brilliant!', great: 'is a great move!', best: 'is the best move.', excellent: 'is excellent.', good: 'is good.', book: 'is a book move.',
  inaccuracy: 'is an inaccuracy.', mistake: 'is a mistake.', miss: 'is a miss.', blunder: 'is a blunder.',
};
const TRY = ['mistake', 'miss', 'blunder']; // yours get a "find the better move" before the answer is shown
const resOf = R => (R.result === '1/2-1/2' ? 'D' : R.result === '*' ? '' : R.result === (R.myColor === 'w' ? '1-0' : '0-1') ? 'W' : 'L');

function summary(R) {
  const c = R.counts[R.myColor], res = resOf(R), br = c.brilliant ?? 0, bad = (c.blunder ?? 0) + (c.mistake ?? 0) + (c.miss ?? 0);
  const title = { W: 'You won!', L: 'Tough one.', D: "It's a draw." }[res] ?? 'Game over.';
  const worst = R.plies.reduce((k, p, i) => (p.color === R.myColor && p.loss > (R.plies[k]?.loss ?? 9) ? i : k), -1);
  const text = [
    br ? `And you played ${br > 1 ? br + ' brilliant moves' : 'a brilliant move'}! I need to show you that.` : c.great ? `You found ${c.great > 1 ? c.great + ' great moves' : 'a great move'}.` : '',
    worst >= 0 ? `${res === 'L' ? 'The game turned on' : 'Your shakiest moment was'} move ${Math.floor(worst / 2) + 1}.` : 'No real mistakes from you. Super clean!',
    bad ? "Let's go fix it." : "Let's look at the highlights.",
  ].filter(Boolean).join(' ');
  return { head: { html: title, text: title }, text, mood: res === 'W' || br ? 'happy' : res === 'L' ? 'sad' : '' };
}

function renderReview(view, R, fresh = false) {
  const N = R.plies.length, me = R.myColor, flipped = me === 'b';
  const nameOf = c => (c === 'w' ? R.white : R.black), ratingOf = c => (c === 'w' ? R.wr : R.br);
  const grades = phaseGrades(R), both = f => ['w', 'b'].map(f);
  const row = (label, w, mid, b, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${w}</td><td>${mid}</td><td>${b}</td></tr>`;
  const always = ['brilliant', 'great', 'best', ...TRY];
  view.innerHTML = `<div class="play review">
    <div class="boardcol">
      <div class="pbar top"></div>
      <div class="evalwrap"><div class="evalbar ${flipped ? 'flipped' : ''}"><div class="fill"></div><span class="evtxt"></span></div><div class="board"></div></div>
      <div class="pbar bot"></div>
      <div class="nav"><button data-n="first" aria-label="First move">${icon('first')}</button><button data-n="prev" aria-label="Previous move">${icon('prev')}</button><button data-n="next" aria-label="Next move">${icon('next')}</button><button data-n="last" aria-label="Last move">${icon('last')}</button></div>
    </div>
    <aside class="side">
      <div class="crumb"><a href="#/review">${icon('back')} Games</a><span class="fixed m"></span></div>
      <div class="coachslot"></div>
      <svg class="graph" viewBox="0 0 ${Math.max(N, 1)} 100" preserveAspectRatio="none"></svg>
      <table class="tally overview">
        <tr><th></th>${both(c => `<th>${esc(nameOf(c))}<small>${ratingOf(c) ?? ''}</small></th>`).join('<th></th>')}</tr>
        ${row('Accuracy', ...both(c => `<span class="accbox ${c}" data-to="${R.accuracy[c].toFixed(1)}">${R.accuracy[c].toFixed(1)}</span>`).flatMap((x, i) => (i ? ['', x] : [x])), 'bigrow')}
        ${Object.entries(CLASSES).filter(([k]) => always.includes(k) || R.counts.w[k] || R.counts.b[k]).map(([k, c]) => row(c.label, `<b style="color:${c.color}">${R.counts.w[k] ?? 0}</b>`, badge(c), `<b style="color:${c.color}">${R.counts.b[k] ?? 0}</b>`)).join('')}
        ${ratingOf('w') || ratingOf('b') ? row('Game rating', gameRating(R.accuracy.w, R.wr) ?? '–', '', gameRating(R.accuracy.b, R.br) ?? '–', 'bigrow gap') : ''}
        ${PHASES.map((ph, n) => row(ph[0].toUpperCase() + ph.slice(1), grades.w[ph] ? badge(CLASSES[grades.w[ph]]) : '–', '', grades.b[ph] ? badge(CLASSES[grades.b[ph]]) : '–', n ? '' : 'gap')).join('')}
      </table>
      <div class="moves"></div>
      <div class="wrapup"></div>
      <div class="actions"><div class="btns"><button class="b-retry"></button><button class="b-line">${icon('star')} <span></span></button><button class="b-why">${icon('eye')} <span></span></button><button class="b-ask">${icon('chat')} Ask</button></div>
        <button class="b-next primary bignext"></button></div>
    </aside></div>`;
  const $ = s => view.querySelector(s), root = $('.review');
  $('.coachslot').append(coachBox());
  const board = new Board($('.board'), { onMove: tryMove });
  let idx = -1, run = 0, line = '', done = false; // run: bumped to stop any move animation in progress; line: which line is playing ('best' | 'why')
  let trying = -1, tries = 0; // the move being replayed: your own (Retry) or your answer to their blunder (Punish it)
  const solved = new Set(), shown = new Set(); // your mistakes: fixed on the board / answer already seen
  const lastBook = R.plies.reduce((k, p, i) => (p.cls === 'book' ? i : k), -1);
  const mineBad = i => R.plies[i]?.color === me && TRY.includes(R.plies[i].cls) && !!R.plies[i].best;
  const toFix = R.plies.map((p, i) => i).filter(mineBad);
  const isKey = i => { // where Next stops: the end of the opening, your key moves, and the opponent's brilliant/great moves and blunders
    const p = R.plies[i];
    return (i === lastBook && i > 0) || (p.color === me ? ['brilliant', 'great', ...TRY] : ['brilliant', 'great', 'blunder']).includes(p.cls);
  };
  const nextKey = () => { for (let j = idx + 1; j < N; j++) if (isKey(j)) return j; return N - 1; }; // else the last move
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const jump = (i, speak = true) => { run++; go(i, speak); };
  const lastMoveAt = i => (i >= 0 ? [R.moves[i].from, R.moves[i].to] : undefined);

  // move list
  $('.moves').innerHTML = R.plies.map((p, i) => `${i % 2 === 0 ? `<span class="num">${i / 2 + 1}.</span>` : ''}
    <button class="mv" data-i="${i}">${badge(CLASSES[p.cls])}${esc(p.san)}</button>`).join('');
  $('.moves').onclick = e => { const b = e.target.closest('.mv'); if (b) jump(+b.dataset.i); };

  // eval graph (white's win chance) with a dot on every key move
  $('.graph').innerHTML = graphArea(R.evals, N) + R.plies.map((p, i) => [...TRY, 'brilliant', 'great'].includes(p.cls)
    ? `<line x1="${i + 1}" x2="${i + 1}" y1="${100 - winPct(R.evals[i + 1])}" y2="${100 - winPct(R.evals[i + 1])}" class="gdot" stroke="${CLASSES[p.cls].color}"/>` : '').join('')
    + '<line class="gcur" x1="0" x2="0" y1="0" y2="100"/>';
  $('.graph').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); jump(Math.round(((e.clientX - r.left) / r.width) * N) - 1); };

  const hidden = i => mineBad(i) && !solved.has(i) && !shown.has(i); // your mistake, and you haven't seen the answer yet
  const hasBetter = p => p && p.best && p.uci !== p.best && !['book', 'best', 'brilliant', 'great'].includes(p.cls);
  // only when their slip really hands you something: at least 60% winning chances on your reply
  const canPunish = i => R.plies[i]?.color !== me && ['blunder', 'mistake'].includes(R.plies[i]?.cls) && R.plies[i + 1]?.best && R.plies[i + 1].wpBefore >= 60;

  function shapesFor(i) {
    if (i < 0) return [];
    const p = R.plies[i], c = CLASSES[p.cls];
    const s = [{ orig: R.moves[i].to, customSvg: { html: `<g class="clssize"><g class="clsbadge"><circle cx="82" cy="18" r="19" fill="${c.color}" stroke="#fff" stroke-width="2.5"/>${c.icon
      ? `<g transform="translate(70.5 6.5) scale(.96)" fill="none" stroke="${c.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${iconPaths(c.icon)}</g>`
      : `<text x="82" y="25" font-size="${c.sym.length > 1 ? 17 : 21}" font-weight="800" text-anchor="middle" fill="${c.ink}" font-family="sans-serif">${c.sym}</text>`}</g></g>` } }];
    if (hasBetter(p) && p.color === me && !hidden(i)) s.push(arrow(p.best, 'green'));
    if (['hung', 'allowed-fork', 'allowed-mate', 'allowed-tactic', 'positional'].includes(p.tag) && p.line?.[0]) s.push(arrow(p.line[0], 'red')); // the reply that punishes it
    return s;
  }

  const evalText = e => (e.mate != null ? `M${Math.abs(e.mate)}` : Math.abs(e.cp) >= 9000 ? (e.cp > 0 ? '1-0' : '0-1') : (e.cp > 0 ? '+' : e.cp < 0 ? '−' : '') + (Math.abs(e.cp) / 100).toFixed(1));
  const headline = (cls, san, end, e) => ({ text: `${san} ${end}`,
    html: `${badge(CLASSES[cls])}<span><b>${esc(san)}</b> ${end.replace(/[.]$/, '')}</span>${e ? `<i class="ev ${winPct(e) >= 50 ? 'w' : 'b'}">${evalText(e)}</i>` : ''}` });

  // What the coach says at a move: a headline, a quick reaction, why, and a challenge when there's something to find.
  function talk(i) {
    if (i < 0) return summary(R);
    const p = R.plies[i], mine = p.color === me, bank = (mine ? REACT : THEIRS)[p.cls], head = headline(p.cls, p.san, VERDICT[p.cls], R.evals[i + 1]);
    if (i === lastBook && R.opening) return { head, mood: '', text: `That's the ${R.opening.slice(4)}. The opening book ends here, so now it's just you two.` };
    const text = [bank?.[i % bank.length], p.note, mine && !hidden(i) ? p.fix : '',
      canPunish(i) ? 'Can you punish it?' : hidden(i) ? 'Can you find something better?' : ''].filter(Boolean).join(' ');
    const mood = mine ? { brilliant: 'wow', great: 'happy', best: 'happy', blunder: 'sad', mistake: 'sad', miss: 'sad', inaccuracy: 'think' }[p.cls] : { brilliant: 'wow', great: 'think', blunder: 'happy', mistake: 'happy' }[p.cls];
    return { head, text, mood: mood ?? '' };
  }

  // Colour the move's squares like its grade; big moments get sparks or a shake.
  const tint = c => { root.classList.toggle('tint', !!c); if (c) root.style.setProperty('--cls', c.color); };
  function celebrate(i, cls) {
    const wrap = $('.evalwrap');
    if (cls === 'blunder') { wrap.classList.remove('quake'); void wrap.offsetWidth; wrap.classList.add('quake'); return; }
    const sq = R.moves[i].to, white = board.cg.state.orientation === 'white', b = $('.board');
    const col = 'abcdefgh'.indexOf(sq[0]), r = +sq[1] - 1, el = document.createElement('div');
    el.className = 'burst';
    el.style.cssText = `left:${b.offsetLeft + ((white ? col : 7 - col) + 0.5) * b.offsetWidth / 8}px;top:${b.offsetTop + ((white ? 7 - r : r) + 0.5) * b.offsetWidth / 8}px`;
    el.innerHTML = Array.from({ length: cls === 'brilliant' ? 18 : 10 }, (_, k, n = cls === 'brilliant' ? 18 : 10) => `<i style="--a:${(360 / n) * k}deg;--d:${60 + (k % 3) * 28}px"></i>`).join('');
    wrap.append(el);
    setTimeout(() => el.remove(), 1000);
  }

  function go(i, speak = true) {
    i = Math.max(-1, Math.min(N - 1, i));
    trying = -1; line = ''; done = false;
    root.classList.toggle('started', i >= 0); // first: phones hide the board until the review starts
    root.classList.remove('finished');
    const stepping = i === idx + 1 && i >= 0;
    if (stepping) {
      board.load(R.fens[i], { interactive: false, lastMove: lastMoveAt(i - 1) });
      board.play(R.plies[i].uci);
    } else board.load(R.fens[i + 1], { interactive: false, lastMove: lastMoveAt(i) });
    idx = i;
    const e = R.evals[i + 1], p = R.plies[i];
    board.shapes(shapesFor(i));
    tint(p && CLASSES[p.cls]);
    $('.fill').style.height = `${winPct(e)}%`;
    $('.evtxt').textContent = evalText(e).replace(/^[+−]/, '');
    view.querySelectorAll('.mv').forEach(b => b.classList.toggle('cur', +b.dataset.i === i));
    const cur = view.querySelector(`.mv[data-i="${i}"]`), list = $('.moves');
    if (cur) list.scrollTop = cur.offsetTop - list.clientHeight / 2; // scroll only the list, never the page
    $('.gcur').setAttribute('x1', i + 1); $('.gcur').setAttribute('x2', i + 1);
    const adv = materialOf(R.fens[i + 1]).diff; // who is up material, shown on their name bar
    for (const [sel, c] of [['.pbar.top', flipped ? 'w' : 'b'], ['.pbar.bot', flipped ? 'b' : 'w']]) {
      const up = c === 'w' ? adv : -adv;
      $(sel).innerHTML = `<i class="dot ${c}"></i><b>${esc(nameOf(c))}</b><span class="m">${ratingOf(c) ?? ''}</span><span class="adv">${up > 0 ? '+' + up : ''}</span>`;
    }
    buttons();
    if (!speak) return;
    if (stepping && p.color === me && ['brilliant', 'great', ...TRY].includes(p.cls)) {
      sfx[p.cls === 'miss' ? 'mistake' : p.cls]();
      if (['brilliant', 'great', 'blunder'].includes(p.cls)) celebrate(i, p.cls);
    }
    const t = talk(i);
    say(t.text, t.mood, { head: t.head });
    const k = nextKey();
    if (k > i) { const nx = talk(k); prepare(`${nx.head.text} ${nx.text}`); } // the voice for the next stop is ready by the time Next is pressed
  }

  function buttons() {
    const p = R.plies[idx], punish = canPunish(idx), key = p && (BAD.includes(p.cls) || ['brilliant', 'great'].includes(p.cls));
    const retry = $('.b-retry');
    retry.hidden = !(punish || (p?.color === me && BAD.includes(p.cls) && p.best));
    retry.innerHTML = punish ? `${icon('target')} Punish it` : `${icon('retry')} ${solved.has(idx) ? 'Again' : 'Retry'}`;
    retry.classList.toggle('hot', punish || hidden(idx));
    $('.b-line').hidden = !hasBetter(p) || punish;
    $('.b-line span').textContent = line === 'best' ? 'Back' : 'Best';
    $('.b-why').hidden = !(key && p.line?.length);
    $('.b-why span').textContent = line === 'why' ? 'Back' : 'Why';
    $('.b-next').innerHTML = done ? 'Review another game' : idx < 0 ? 'Start review' : idx >= N - 1 ? `Finish ${icon('check')}` : `Next ${icon('next')}`;
    $('.fixed').textContent = toFix.length && idx >= 0 ? `${solved.size} of ${toFix.length} fixed` : '';
  }

  // Next: play the game forward (animated, with sound) to the next key move, then the coach explains it.
  async function next() {
    if (done) { location.hash = '#/review'; return; }
    if (idx >= N - 1) return finish();
    const my = ++run, j = nextKey(), step = Math.max(160, Math.min(450, 5000 / (j - idx)));
    hush();
    while (idx < j - 1) {
      go(idx + 1, false);
      await wait(step);
      if (my !== run) return; // another button was pressed meanwhile
    }
    go(j);
  }

  // The end of the review: how many mistakes you fixed, and the one habit to take away.
  function finish() {
    jump(-1, false);
    done = true;
    root.classList.add('finished');
    const tags = {};
    for (const i of toFix) if (R.plies[i].tag) tags[R.plies[i].tag] = (tags[R.plies[i].tag] ?? 0) + 1;
    const [tag, times] = Object.entries(tags).sort((a, b) => b[1] - a[1])[0] ?? [], w = WEAK[tag], n = toFix.length, all = solved.size === n;
    const text = !n ? "That was a super clean game. Play another one and show me it wasn't luck!"
      : `${all ? `You fixed ${n > 1 ? `all ${n} mistakes` : 'your mistake'}. That's how you get better!` : `You fixed ${solved.size} of ${n}. The rest are waiting for you in Puzzles.`}${w ? ` One thing to remember: ${w.advice}` : ''}`;
    $('.wrapup').innerHTML = `${n ? `<div class="stars">${toFix.map(i => `<button type="button" class="${solved.has(i) ? 'on' : ''}" data-i="${i}" title="Move ${Math.floor(i / 2) + 1}: ${esc(R.plies[i].san)}">${icon(solved.has(i) ? 'check' : 'retry')}<small>${Math.floor(i / 2) + 1}. ${esc(R.plies[i].san)}</small></button>`).join('')}</div>` : ''}
      ${w ? `<a class="game" href="#/learn/${w.lesson}"><span><small class="m">Biggest lesson${times > 1 ? ` · ${times} times this game` : ''}</small><br>${w.label}</span><span class="m">Lesson ${icon('next')}</span></a>` : ''}
      ${n ? `<a class="game" href="#/puzzles?mode=mistakes"><span><small class="m">Practice</small><br>Your mistakes as puzzles</span><span class="m">Train ${icon('next')}</span></a>` : ''}`;
    $('.wrapup').querySelectorAll('[data-i]').forEach(b => b.onclick = () => jump(+b.dataset.i));
    buttons();
    if (all) sfx.win();
    const title = all ? 'Great session!' : 'Review done.';
    say(text, all ? 'wow' : 'happy', { head: { html: title, text: title } });
  }

  async function playLine(kind, moves, my) {
    line = kind; tint(null); buttons();
    for (const mv of moves) {
      await wait(800);
      if (my !== run) return;
      try { board.play(mv); } catch { return; }
    }
  }
  // Why: from the position after the move, Stockfish's best play shows what the move allows (or what it wins).
  function showWhy() {
    if (line === 'why') return jump(idx);
    const p = R.plies[idx], my = ++run;
    trying = -1;
    board.load(R.fens[idx + 1], { interactive: false, lastMove: lastMoveAt(idx) });
    say(BAD.includes(p.cls) ? `Watch what happens after ${p.san}.` : `Watch why ${p.san} works.`, 'think');
    playLine('why', p.line, my);
  }
  // Best: back to the position before the move, then Stockfish's best line plays out on the board.
  async function showLine() {
    if (line === 'best') return jump(idx);
    const p = R.plies[idx], my = ++run;
    trying = -1; shown.add(idx);
    board.load(R.fens[idx], { interactive: false, lastMove: lastMoveAt(idx - 1) });
    board.shapes([arrow(p.best, 'green')]);
    say(p.fix.split(': ')[1]?.replace(/^./, c => c.toUpperCase()) ?? 'Watch how it goes.', '', { head: headline('best', p.bestSan, 'was the best move.') });
    line = 'best'; tint(null); buttons();
    const r = await analyse(R.fens[idx], { depth: 14, multipv: 3 });
    if (my !== run) return;
    playLine('best', ((r?.lines.find(l => l.pv[0] === p.best))?.pv ?? [p.best]).slice(0, 6), my);
  }

  function startTry() {
    const punish = canPunish(idx), p = R.plies[idx];
    run++; line = ''; tries = 0; trying = punish ? idx + 1 : idx;
    board.load(R.fens[trying], { interactive: true, lastMove: lastMoveAt(trying - 1) });
    tint(null); buttons();
    say(punish ? 'Your move. Make them pay!' : `You played ${p.san} here. Find something better!`, 'think');
  }
  async function tryMove(m) {
    const at = trying, my = run;
    if (at < 0) return;
    const p = R.plies[at], punish = at !== idx;
    board.setInteractive(false);
    const win = (san, text) => {
      if (!punish) solved.add(at);
      sfx.correct(); trying = -1; buttons();
      say(text, 'happy', { head: headline(san === p.bestSan ? 'best' : 'excellent', san, san === p.bestSan ? 'is the best move!' : 'works!') });
    };
    if (uciOf(m) === p.best) return win(p.bestSan, punish ? (p.uci === p.best ? 'And you found it in the game too!' : `In the game you played ${p.san}. Now you know!`) : `That's the one you missed. ${p.fix.split(': ')[1] ? `Remember: ${p.fix.split(': ')[1]}` : 'Next time you see it!'}`);
    say('Let me check that...', 'think', { quiet: true });
    const r = await analyse(board.chess.fen(), { depth: 14 });
    if (!r || my !== run) return;
    const wp = p.color === 'w' ? winPct(r.lines[0]) : 100 - winPct(r.lines[0]);
    if (board.chess.isCheckmate() || wp >= p.wpBefore - 4) return win(m.san, punish ? 'That punishes it.' : `Much better than ${p.san}.`);
    sfx.wrong();
    say(++tries < 2 ? "That's not it. Try again!" : `Still not it. Hint: use the ${{ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[new Chess(R.fens[at]).get(p.best.slice(0, 2)).type]} in the circle.`, 'sad');
    setTimeout(() => {
      if (my !== run) return; // they moved on meanwhile
      board.undo(); board.setInteractive(true);
      if (tries >= 2) board.shapes([circle(p.best.slice(0, 2))]);
    }, 600);
  }

  $('.b-retry').onclick = startTry;
  $('.b-line').onclick = showLine;
  $('.b-why').onclick = showWhy;
  $('.b-next').onclick = next;
  const nav = { first: () => jump(-1), prev: () => jump(idx - 1), next: () => jump(idx + 1), last: () => jump(N - 1) };
  view.querySelectorAll('.nav button').forEach(b => b.onclick = () => nav[b.dataset.n]());
  window.onkeydown = e => {
    if (e.target.closest('input,textarea')) return;
    if (e.key === 'ArrowLeft') nav.prev(); else if (e.key === 'ArrowRight') nav.next();
    else if (e.key === 'Home') nav.first(); else if (e.key === 'End') nav.last(); else return;
    e.preventDefault();
  };
  // What the AI coach sees: the whole graded game, plus fresh Stockfish lines for the move on screen.
  const pov = e => {
    const s = R.myColor === 'w' ? 1 : -1;
    if (e.mate != null) return e.mate === 0 ? 'checkmate' : `mate in ${Math.abs(e.mate)} ${e.mate * s > 0 ? 'for' : 'against'} the player`;
    return `${e.cp * s > 0 ? '+' : ''}${((e.cp * s) / 100).toFixed(1)}`;
  };
  $('.b-ask').onclick = () => openChat(idx >= 0 ? 'Explain this move' : 'What did you think of this game?');
  setPage({
    chips: ['Explain this move', 'What did you think of this game?', 'What should I learn from this game?'],
    async info() {
      const me = R.myColor, opp = me === 'w' ? 'b' : 'w';
      const graded = R.plies.map((p, i) => `${i % 2 ? '' : Math.floor(i / 2) + 1 + '. '}${p.san}(${p.cls})`).join(' ');
      let s = `Game Review page. ${R.white} (${R.wr ?? '?'}) vs ${R.black} (${R.br ?? '?'}), result ${R.result}. The player was ${me === 'w' ? 'White' : 'Black'}. Accuracy: player ${Math.round(R.accuracy[me])}%, opponent ${Math.round(R.accuracy[opp])}%.${R.opening ? ` Opening: ${R.opening.slice(4)}.` : ''}
Whole game with Stockfish grades: ${graded}
`;
      if (idx < 0) return s + 'They are looking at the game overview (before move 1).';
      const p = R.plies[idx];
      const [before, after] = await Promise.all([analyse(R.fens[idx], { depth: 12, multipv: 3 }), analyse(R.fens[idx + 1], { depth: 12 })]);
      const bestLine = before?.lines.find(l => l.pv[0] === p.best); // only a line that starts with the review's best move
      s += `They are looking at move ${Math.floor(idx / 2) + 1}${idx % 2 ? '...' : '.'} ${p.san}, played by ${p.color === me ? 'the player' : 'the opponent'}, graded "${p.cls}". Review note: "${p.note} ${p.fix ?? ''}"
Evaluation before the move: ${pov(R.evals[idx])}; after it: ${pov(R.evals[idx + 1])}.
`;
      if (p.bestSan && p.uci !== p.best) s += `Stockfish's best move there was ${p.bestSan}${bestLine ? `; best line: ${sanLine(R.fens[idx], bestLine.pv)}` : ''}.
`;
      if (after?.lines[0]?.pv) s += `Stockfish's best continuation after ${p.san}: ${sanLine(R.fens[idx + 1], after.lines[0].pv)}.
`;
      return s + `Position after the move (FEN): ${R.fens[idx + 1]}`;
    },
  });
  if (flipped) board.flip();
  go(-1);
  if (fresh) {
    sfx.win();
    view.querySelectorAll('.accbox').forEach(el => { // count up to the score
      const to = +el.dataset.to, t0 = performance.now();
      const tick = t => { const k = Math.min(1, (t - t0) / 900); el.textContent = (to * (1 - (1 - k) ** 3)).toFixed(1); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  }
}
