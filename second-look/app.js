// Second Look: pages, chess.com syncing and studying new games in the background.
import * as store from './store.js';
import { VERSION, record, totals, road, session, mark, openings, streak, DAY } from './study.js';
import { LINES, GROUPS, VIDEOS, FINISHES } from './lines.js';
import { Board, eyes, lookAt, arrow, ring } from './board.js';
import { run, esc, words } from './train.js';
import { play } from './play.js';
import { review } from './review.js';
import { settings as voice, toggle, setVoice, speak, voiceNow, AI_VOICES } from '../js/coach.js';
import { askView, hasKey } from './ask.js';
import { parseGame, evaluateGame, buildReview } from '../js/analysis.js';
import { analyseMany } from '../js/engine.js';
import { Chess } from '../vendor/chess.js';

const view = document.getElementById('view'), top = document.getElementById('top');
const user = () => store.get('user', null);
const games = () => Object.values(store.get('games', {})).sort((a, b) => b.t - a.t);
const prog = () => store.get('prog', {});
const day = (t = Date.now()) => new Date(t).toDateString();
const go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };
const pct = x => (x == null ? '–' : Math.round(x * 100) + '%');
const link = v => `https://www.youtube.com/watch?v=${v.id}`;

// ---- chess.com: fetch new games, study the newest ones first ----
const FIRST = 60; // how many games a new device studies; about 5 seconds each on a PC
const sync = { state: '', done: 0, todo: 0 };
let busy = null, book = null;
const api = async p => { const r = await fetch(p.startsWith('http') ? p : `https://api.chess.com/pub/player/${encodeURIComponent(user())}${p}`); if (!r.ok) throw Object.assign(new Error(r.status), { status: r.status }); return r.json(); };
function study() {
  if (busy) return busy;
  const me = user().toLowerCase();
  return busy = (async () => {
    sync.state = 'Looking for new games'; paint();
    const [s, { archives }] = await Promise.all([api('/stats'), api('/games/archives')]);
    store.set('stats', { rapid: s.chess_rapid?.last?.rating, blitz: s.chess_blitz?.last?.rating, bullet: s.chess_bullet?.last?.rating });
    const list = [];
    for (const a of archives.reverse()) { list.push(...(await api(a)).games); if (list.length >= FIRST) break; }
    const have = store.get('games', {}), todo = list.filter(g => g.rules === 'chess' && g.pgn).sort((a, b) => b.end_time - a.end_time).filter((g, i) => (have[g.url] ? have[g.url].v !== VERSION : i < FIRST));
    sync.todo = todo.length; sync.done = 0;
    book ??= await (await fetch('vendor/openings.json')).json();
    for (const g of todo) {
      sync.state = `Studying your games: ${sync.done + 1} of ${sync.todo}`; paint();
      let game; try { game = parseGame(g.pgn); } catch { sync.done++; continue; } // left before the first move
      const ev = await evaluateGame(game, analyseMany);
      if (!ev || user()?.toLowerCase() !== me) return;
      const all = store.get('games', {}); all[g.url] = record(g, me, game, buildReview(game, ev, g.white.username.toLowerCase() === me ? 'w' : 'b', book));
      if (!store.set('games', all)) { sync.state = 'This device is out of space for more games'; paint(); return; }
      sync.done++; if ((sync.done === 5 || sync.done % 10 === 0) && isHome()) today();
    }
    sync.state = ''; store.set('at', Date.now()); if (todo.length && isHome()) today();
  })().catch(e => { sync.state = e.status === 404 ? 'chess.com doesn’t know that name' : /engine/.test(e.message) ? e.message : 'Couldn’t reach chess.com. I’ll try again next time.'; }).finally(() => { busy = null; if (user() && user().toLowerCase() !== me) study(); else paint(); }); // name changed meanwhile: start over with the new one
}
const isHome = () => ['', '#today'].includes(location.hash);

// ---- frame ----
const TABS = [['today', 'Today'], ['play', 'Play'], ['games', 'Games'], ['ask', 'Ask']];
function paint() {
  const on = location.hash.slice(1) || 'today', s = store.get('stats', {});
  top.innerHTML = `<a class="mark" href="second-look/#today" aria-label="Second Look, home">Second L${eyes('tiny')}k</a>${user() ? `<nav>${TABS.map(([h, t]) => `<a href="second-look/#${h}"${h === on ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav><button class="who" title="Settings">${esc(user())}${s.rapid ? ` <b>${s.rapid}</b>` : ''}</button>` : ''}`;
  top.querySelector('.who')?.addEventListener('click', () => go('me'));
  const n = view.querySelector('.syncing'); if (n) n.textContent = sync.state;
}
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { lookAt({ x: e.clientX, y: e.clientY }, top); const h = view.querySelector('.hello'); if (h) lookAt({ x: e.clientX, y: e.clientY }, h); } });

// ---- pages ----
function welcome() {
  view.innerHTML = `<section class="hello first"><div>${eyes('huge')}<h1>You know the rules. You just need to look twice.</h1>
    <p>Second Look reads your chess.com games, finds what costs you the most, and trains exactly that.</p>
    <form class="row"><input name="u" aria-label="chess.com username" placeholder="Your chess.com username" autocomplete="username" autocapitalize="off" spellcheck="false" required pattern="[A-Za-z0-9_\\-]{3,25}" value="${esc(store.old('chesscom')?.username ?? '')}"><button class="go">Study my games</button></form><p class="err" role="alert"></p><small>Only the username. Never a password.</small></div></section>`;
  view.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector('button'), u = e.target.u.value.trim(); b.disabled = true;
    try { const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}`); if (!r.ok) throw new Error(r.status === 404 ? `chess.com has no player called ${u}.` : 'chess.com isn’t answering. Try again in a minute.'); store.set('user', (await r.json()).url.split('/').pop()); }
    catch (x) { view.querySelector('.err').textContent = x instanceof TypeError ? 'Can’t reach chess.com. Check your internet.' : x.message; b.disabled = false; return; }
    study(); go('today');
  };
}

function headline(R) {
  const T = R.T, id = R.steps[R.at].id;
  if (!R.ready) return ['Let me look at your games.', 'I’m going through them with a chess engine. Your first training is ready now, and it gets personal as I learn more.'];
  if (T.had >= 4 && T.winRate < 0.6) return [`You were winning ${T.had} of your last ${T.n} games. You won ${T.won}.`, `You already get good positions. You lose them by moving fast${T.secs ? ` (about ${Math.round(T.secs)} seconds a move)` : ''} and leaving pieces where they can be taken.`];
  if (id === 'keep') return [`You give away ${T.hungPer.toFixed(1)} pieces a game.`, 'Fix only this and you will win a lot more.'];
  if (id === 'finish') return [`You find ${pct(T.mateRate)} of your checkmates in one.`, 'Your pieces are safer now. Next: finishing games.'];
  if (id === 'tactics') return ['Now let’s hunt for tactics.', 'You keep your pieces and finish your games. Time to win more material.'];
  return ['Time to own your openings.', 'The basics are solid. Learn your lines by heart.'];
}
function today() {
  const G = games(), P = prog(), R = road(G, P, LINES), step = R.steps[R.at], [h, sub] = headline(R), d = store.get('days', {})[day()], S = session(G, P, LINES, FINISHES, Date.now());
  const before = G.length >= 40 ? totals(G.slice(20, 40)) : null, days = streak(store.get('days', {}), Date.now()), newest = G[0], seen = newest && store.get('seen', []).includes(newest.u);
  const show = G.flatMap(g => g.pos.map(p => ({ ...p, opp: g.opp }))).find(p => p.k === 'safe' && p.bad), real = G.filter(g => day(g.t) === day()).length;
  const mins = Math.round(S.reduce((a, s) => a + (s.id === 'win' ? 3 : s.id === 'line' ? 2 : (s.items.length + (s.fresh ?? 0)) * 0.45), 0));
  const O = openings(G), V = [VIDEOS[step.id === 'finish' ? 'finish' : 'keep'], VIDEOS[step.id === 'finish' ? 'keep' : 'finish'], VIDEOS.vienna, VIDEOS.kid];
  const bar = o => `<li class="${o.keep ? 'keep' : ''}"><span>${o.name}</span><span class="wdl" role="img" aria-label="${o.w} won, ${o.d} drawn, ${o.l} lost"><i style="flex:${o.w}">${o.w || ''}</i><i style="flex:${o.d}">${o.d || ''}</i><i style="flex:${o.l}">${o.l || ''}</i></span></li>`;
  view.innerHTML = `<section class="hello"><div class="words"><h1>${h}</h1><p>${sub}</p>
      <button class="go big start">${d?.done ? 'Train again' : `Start today’s training`}</button><p class="mins">${d?.done ? `Done for today: ${d.right} of ${d.total} right on the first try.` : `About ${mins} minutes`}${days > 1 ? ` ${days} days in a row.` : ''}</p><p class="syncing" role="status">${esc(sync.state)}</p></div>
    <div class="peek">${eyes()}<div class="board"></div><p class="cap"></p></div></section>
  <section class="plan"><h2>Today</h2><ol>${S.map(s => `<li class="${d?.done ? 'ok' : ''}"><b>${s.name}</b><span>${s.why}</span></li>`).join('')}
    <li class="${real ? 'ok' : ''}"><b>One real game</b><span>${real ? `Played ${real} today. ` : ''}On chess.com pick 10 min or 15 | 10, not blitz. Before every move, five seconds: what can they take?</span></li>
    ${newest ? `<li class="${seen ? 'ok' : ''}"><b>Review your last game</b><span>Against ${esc(newest.opp)}. I show you where it turned. <button class="rev">${seen ? 'Look again' : 'Review it'}</button></span></li>` : ''}</ol></section>
  <section class="road"><h2>Your road</h2><p>You move on when your last 20 games show it.${before && R.ready ? ` You give away ${R.T.hungPer.toFixed(1)} pieces a game. In the 20 games before that it was ${before.hungPer.toFixed(1)}.` : ''}</p><ol>${R.steps.map((s, i) => `<li class="${i < R.at ? 'ok' : i === R.at ? 'now' : ''}"><h3>${s.name}</h3><p>${s.rule}</p><dl><dt>${s.what}</dt><dd>${R.ready ? s.now : '–'}</dd><dt>goal</dt><dd>${s.goal}</dd></dl></li>`).join('')}</ol></section>
  <section class="opens"><h2>What to play</h2><div class="reps">${Object.entries(GROUPS).map(([k, g]) => `<article><h3>${g.name}</h3><p><b>${g.when}.</b> ${g.why}</p><button data-g="${k}">Practise the ${LINES.filter(l => l.group === k).length} lines</button></article>`).join('')}</div>
    ${O.length ? `<h3>How your openings score</h3><p class="key"><i></i>won <i></i>drawn <i></i>lost</p><ul class="bars">${O.map(bar).join('')}</ul>` : ''}</section>
  <section class="vids"><h2>Worth watching</h2><ul>${V.map(v => `<li><a href="${link(v)}" target="_blank" rel="noopener">${v.title}</a><span>${v.by}. ${v.why}</span></li>`).join('')}</ul></section>`;
  view.querySelector('.start').onclick = () => go('train');
  view.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => { store.set('pick', { g: b.dataset.g }); go('drill'); }; });
  view.querySelector('.rev')?.addEventListener('click', () => { store.set('pick', { u: newest.u }); go('review'); });
  const b = new Board(view.querySelector('.hello .board')), p = show ?? { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', mv: 'a1a8' };
  b.load(p.fen, { view: p.fen.split(' ')[1], free: false }); b.marks(show ? [arrow(p.mv), arrow(p.re, 'red'), ring(p.re.slice(2, 4))] : [arrow(p.mv)]);
  view.querySelector('.cap').textContent = show ? `Your game against ${p.opp}, move ${p.n}. ${words(p.note)}` : 'Checkmate in one.';
}

// Fresh puzzles from Lichess (free, public domain), matched to where you are on the road.
async function fresh(n, at) {
  const theme = at < 2 ? 'mateIn1' : ['fork', 'pin', 'mateIn2', 'discoveredAttack'][Math.floor(Date.now() / DAY) % 4], ask = { fork: 'Attack two things at once.', pin: 'Use a pin.', mateIn2: 'Checkmate in two.', discoveredAttack: 'Move one piece, attack with another.' }[theme];
  try {
    const { puzzles } = await (await fetch(`https://lichess.org/api/puzzle/batch/${theme}?nb=${n}&difficulty=easiest`)).json();
    return puzzles.map(({ game, puzzle }) => { const c = new Chess(); for (const m of game.pgn.split(' ')) c.move(m); return { k: 'mate', id: 'li-' + puzzle.id, fen: c.fen(), src: 'A real game from Lichess.', ...(ask && { sol: puzzle.solution, ask }) }; });
  } catch { return []; } // offline: the session just gets shorter
}
let leave = null;
const hooks = { onLeave: f => { leave = f; }, onAnswer: (p, ok) => { if (p.id && !p.id.startsWith('li-')) store.set('prog', mark(prog(), p.id, ok, Date.now())); } };
async function train() {
  const at = road(games(), prog(), LINES).at, parts = session(games(), prog(), LINES, FINISHES, Date.now()), m = parts.find(s => s.fresh), here = location.hash;
  view.innerHTML = '<p class="wait">Setting up your training…</p>';
  if (m) m.items.push(...await fresh(m.fresh, at));
  if (location.hash !== here) return;
  for (const s of parts) for (const p of s.items) if (p.k === 'line') p.box = prog()[p.id]?.box ?? 0;
  const r = await run(view, parts.filter(s => s.items.length), hooks); if (!r) return;
  const days = store.get('days', {}); days[day()] = { ...r, done: true }; store.set('days', days);
  finished(r, 'Now play one real game.', 'Pick 10 min or 15 | 10 on chess.com. Before every move, take five seconds: what can they take, check or attack? I’ll study it when you come back.', true);
}
function finished(r, title, text, real) {
  view.innerHTML = `<section class="hello first"><div>${eyes('huge')}<h1>${r.right} of ${r.total} right the first time.</h1><h2>${title}</h2><p>${text}</p><div class="row">${real ? '<a class="btn go" href="https://www.chess.com/play/online" target="_blank" rel="noopener">Open chess.com</a>' : ''}<button class="back">Back to today</button></div></div></section>`;
  view.querySelectorAll('.eyes').forEach(e => { e.dataset.mood = 'happy'; });
  view.querySelector('.back').onclick = () => go('today');
}
// Practise one opening, or the mistakes of one game.
async function drill() {
  const k = store.get('pick', null); let part = null;
  if (k?.g) part = { name: GROUPS[k.g].name, items: LINES.filter(l => l.group === k.g).map(l => ({ k: 'line', ...l, box: prog()[l.id]?.box ?? 0 })) };
  else if (k?.u) { const g = store.get('games', {})[k.u]; if (g) part = { name: `Against ${g.opp}`, items: g.pos.filter(p => p.k !== 'safe' || p.bad).map(p => ({ ...p, u: g.u, opp: g.opp })) }; }
  if (!part?.items.length) return go('today');
  const r = await run(view, [part], hooks); if (r) finished(r, k.g ? 'Use it in your next game.' : 'That game is fixed.', 'What you missed comes back in your daily training.');
}

// A real game, move by move. The moves come fresh from chess.com, so they don't fill up this device.
async function reviewPage() {
  const u = store.get('pick', null)?.u, g = store.get('games', {})[u]; if (!g) return go('games');
  view.innerHTML = '<p class="wait">Getting the game…</p>';
  let pgn;
  try {
    const d = new Date(g.t); pgn = (await api(`/games/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`)).games.find(x => x.url === u)?.pgn;
    if (!pgn) throw new Error('missing');
    book ??= await (await fetch('vendor/openings.json')).json();
    if (location.hash !== '#review') return;
    await review(view, g, pgn, { ...hooks, book, fix: () => go('drill'), back: () => go('games'), onSeen: x => { const s = store.get('seen', []); if (!s.includes(x)) store.set('seen', [...s, x].slice(-200)); } });
  } catch (e) { console.error(e);
    if (location.hash !== '#review') return;
    view.innerHTML = `<section class="games"><h1>I couldn’t open that game.</h1><p>${/engine/.test(e.message) ? esc(e.message) : pgn ? 'Something broke in the review, not on your side. Reload the page and try again.' : 'chess.com didn’t answer. Check your internet and try again.'}</p><div class="row"><button class="go again">Try again</button></div></section>`;
    view.querySelector('.again').onclick = reviewPage;
  }
}

function gamesPage() {
  const G = games();
  view.innerHTML = `<section class="games"><h1>Your games</h1><p class="syncing" role="status">${esc(sync.state)}</p>${G.length ? `<ul>${G.slice(0, 40).map(g => {
    const bits = [g.top >= 90 && g.r !== 'W' && '<b>You were winning this</b>', g.hung && `gave away ${g.hung} piece${g.hung > 1 ? 's' : ''}`, g.m1 > g.m1f && `missed ${g.m1 - g.m1f} mate${g.m1 - g.m1f > 1 ? 's' : ''} in one`].filter(Boolean);
    return `<li><i class="r ${g.r}">${{ W: 'Won', D: 'Draw', L: 'Lost' }[g.r]}</i><div><a href="${esc(g.u)}" target="_blank" rel="noopener">${esc(g.opp)} (${g.oppR})</a><span>${bits.join(', ') || 'No big slips'}</span></div><button data-u="${esc(g.u)}">Review</button></li>`; }).join('')}</ul>` : '<p>Nothing here yet. I’m still reading your games.</p>'}</section>`;
  view.querySelectorAll('[data-u]').forEach(b => { b.onclick = () => { store.set('pick', { u: b.dataset.u }); go('review'); }; });
}
function me() {
  view.innerHTML = `<section class="games me"><h1>Settings</h1><p>Studying the chess.com games of <b>${esc(user())}</b>. ${games().length} games studied on this device. Your training progress is saved on this device only.</p>
    <h2>Coach’s voice</h2><p>It runs on your device. The first time it downloads about 60 MB. Any home internet is fine, cable or Wi-Fi. Just not your phone’s mobile data.</p>
    <div class="row"><button class="voc">Voice: ${voice.voice ? 'on' : 'off'}</button><select aria-label="Which voice">${AI_VOICES.filter(v => !v[2]).map(([id, n]) => `<option value="ai:${id}"${voiceNow() === 'ai:' + id ? ' selected' : ''}>${n}</option>`).join('')}</select><button class="test">Test voice</button></div><p class="vstatus" role="status"></p>
    <h2>Other</h2><div class="row"><button class="snd">Sound: ${store.get('sound', true) ? 'on' : 'off'}</button>${hasKey() ? '<button class="key">Change AI key</button>' : ''}<button class="out">Use another username</button></div></section>`;
  const test = () => speak('Hi, I’m your coach. Take a second look before you move.', { force: true });
  view.querySelector('.voc').onclick = () => { toggle('voice'); me(); }; view.querySelector('.test').onclick = test;
  view.querySelector('select').onchange = e => { setVoice(e.target.value, voice.rate); if (voice.voice) test(); };
  view.querySelector('.snd').onclick = () => { store.set('sound', !store.get('sound', true)); me(); };
  view.querySelector('.key')?.addEventListener('click', () => { store.set('key', ''); go('ask'); }); // '' also hides Knight School's key
  let sure = false; view.querySelector('.out').onclick = e => { if (!sure) { sure = true; e.target.textContent = 'This clears your progress here. Sure?'; return; } for (const k of ['user', 'games', 'prog', 'days', 'stats', 'chat', 'at', 'pick', 'seen', 'met']) store.del(k); go('today'); };
}
function facts() { // what the AI is told
  const G = games(), R = road(G, prog(), LINES), T = R.T, s = store.get('stats', {});
  return `Ratings on chess.com: rapid ${s.rapid ?? '?'}, blitz ${s.blitz ?? '?'}, bullet ${s.bullet ?? '?'}.
Last ${T.n} games: clearly winning in ${T.had}, won ${T.won} of those. Gives away ${T.hungPer.toFixed(1)} pieces a game. Finds ${pct(T.mateRate)} of mates in one. About ${T.secs == null ? '?' : Math.round(T.secs)} seconds a move.
Now working on: ${R.steps[R.at].name}. Rule: ${R.steps[R.at].rule}
Openings to play: Vienna Game as White. As Black the King's Indian setup against everything (they like it and already play it): Nf6, g6, Bg7, d6, castle, then e5. Against e4 it starts with d6, not e6.
Opening results: ${openings(G).map(o => `${o.name}: ${o.w} won, ${o.d} drawn, ${o.l} lost`).join('; ') || 'none yet'}.
Newest games: ${G.slice(0, 8).map(g => `${{ W: 'won', D: 'drew', L: 'lost' }[g.r]} as ${g.c === 'w' ? 'White' : 'Black'} vs ${g.opp} (${g.sans}; gave away ${g.hung}, ${g.how})`).join('; ')}.`;
}

function route() {
  leave?.(); leave = null; paint(); scrollTo(0, 0);
  if (!user()) return welcome();
  ({ '#train': train, '#drill': drill, '#review': reviewPage, '#play': () => play(view, { ...hooks, home: () => go('today') }), '#games': gamesPage, '#ask': () => askView(view, facts), '#me': me }[location.hash] ?? today)();
}
addEventListener('hashchange', route);
route();
const check = () => { if (user() && !document.hidden && Date.now() - store.get('at', 0) > 120e3) study(); }; // new games on every visit
document.addEventListener('visibilitychange', check); check();
