// The brain. Turns one engine-reviewed game into a small record, adds records up into "what costs you games",
// and decides what to train today. No page code in here, so check-study.mjs can test it.
import { Chess } from '../vendor/chess.js';

const DRAW = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
const BAD = ['mistake', 'blunder', 'miss'];
const TACTIC = ['allowed-fork', 'missed-fork', 'allowed-tactic'];
export const WINNING = 90; // win chance (%) from which a game counts as "you were clearly winning"

// Seconds you spent on each of your moves, from the clock times chess.com puts in the PGN.
function seconds(pgn, color, control) {
  const [base, inc = 0] = String(control).split('+').map(Number);
  const clk = [...pgn.matchAll(/%clk (\d+):(\d+):([\d.]+)/g)].map(m => m[1] * 3600 + m[2] * 60 + +m[3]);
  const mine = clk.filter((_, i) => (i % 2 === 0) === (color === 'w'));
  return mine.map((t, i) => (i ? mine[i - 1] : base) + inc - t).filter(s => s >= 0);
}
const median = a => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);

// g = a chess.com game, me = username in lower case, game = parseGame(pgn), R = buildReview(...)
export const VERSION = 2; // raise it when the coach's judgement changes: games on the device are studied again
export function record(g, me, game, R) {
  const c = g.white.username.toLowerCase() === me ? 'w' : 'b', mine = c === 'w' ? g.white : g.black, opp = c === 'w' ? g.black : g.white;
  const id = g.url.split('/').pop(), out = {
    v: VERSION, u: g.url, t: g.end_time * 1000, tc: g.time_class, c, r: mine.result === 'win' ? 'W' : DRAW.includes(mine.result) ? 'D' : 'L',
    how: mine.result === 'win' ? opp.result : mine.result, me: mine.rating, opp: opp.username, oppR: opp.rating,
    n: Math.ceil(game.moves.length / 2), sans: game.moves.slice(0, 5).map(m => m.san.replace(/[+#]/, '')).join(' '),
    hung: 0, m1: 0, m1f: 0, free: 0, tac: 0, top: 0, s: g.time_class === 'daily' ? null : median(seconds(g.pgn, c, g.time_control)), pos: [],
  };
  let calm = 0, slip = null;
  const add = (k, i, x) => out.pos.push({ k, id: `${id}-${i}-${k}`, fen: game.fens[i], n: Math.floor(i / 2) + 1, ...x });
  R.plies.forEach((p, i) => {
    if (p.color !== c) return;
    out.top = Math.max(out.top, p.wpBefore);
    const bad = BAD.includes(p.cls), mates = new Chess(game.fens[i]).moves().some(m => m.endsWith('#'));
    if (mates) { out.m1++; if (p.san.endsWith('#')) out.m1f++; else add('mate', i, { mv: p.uci }); }
    if (bad && TACTIC.includes(p.tag)) out.tac++;
    if (bad && p.tag === 'hung') out.hung++;
    if (bad && p.wpBefore > 5 && ['hung', 'allowed-mate', 'allowed-fork'].includes(p.tag) && p.line[0])
      add('safe', i, { mv: p.uci, bad: 1, re: p.line[0], note: p.note.replace(/^Your opponent had just slipped, and this lets it slide\. /, '') });
    else if (['best', 'excellent', 'great'].includes(p.cls) && i > 10 && !mates && !p.san.startsWith('O') && p.wpBefore > 10 && calm < 2 && i % 3 === 0) { calm++; add('safe', i, { mv: p.uci, bad: 0 }); }
    if (bad && /^There was a free/.test(p.note) && p.best && !mates) { out.free++; add('free', i, { best: p.best }); }
    if (p.wpBefore >= WINNING && (!slip || p.loss > slip.loss)) slip = { i, loss: p.loss };
  });
  if (out.top >= WINNING && out.r !== 'W') add('win', slip.i, { left: game.fens[slip.i].split(' ')[0].replace(/[^a-z]/gi, '').length });
  return out;
}

// Add up a list of records.
export function totals(list) {
  const sum = k => list.reduce((a, g) => a + (g[k] ?? 0), 0), n = list.length, had = list.filter(g => g.top >= WINNING);
  return {
    n, hung: sum('hung'), hungPer: n ? sum('hung') / n : 0, m1: sum('m1'), m1f: sum('m1f'), mateRate: sum('m1') ? sum('m1f') / sum('m1') : null,
    freePer: n ? sum('free') / n : 0, tacPer: n ? sum('tac') / n : 0, had: had.length, won: had.filter(g => g.r === 'W').length,
    winRate: had.length ? had.filter(g => g.r === 'W').length / had.length : null, secs: median(list.map(g => g.s).filter(s => s != null)),
  };
}

// The road, in order. You move on when your last 20 real games show it, not when a lesson is ticked off.
export function road(games, prog = {}, lines = []) {
  const known = lines.filter(l => prog[l.id]?.box >= 3).length, T = totals(games.slice(0, 20)), pct = x => (x == null ? '–' : Math.round(x * 100) + '%');
  const steps = [
    { id: 'keep', name: 'Stop giving pieces away', rule: 'Before you let go of a piece, look at what they can take.', what: 'pieces given away per game', now: T.hungPer.toFixed(1), goal: '0.4 or less', ok: T.hungPer <= 0.4 },
    { id: 'finish', name: 'Win the games you are winning', rule: 'When you are ahead, look for checkmate first and stalemate second.', what: 'winning games you win, and mates in one you find', now: `${pct(T.winRate)} and ${pct(T.mateRate)}`, goal: '75% and 70%', ok: (T.winRate ?? 1) >= 0.75 && (T.mateRate ?? 1) >= 0.7 },
    { id: 'tactics', name: 'See tactics before they do', rule: 'Every move: checks, captures, attacks. Theirs, then yours.', what: 'forks and tricks missed per game', now: T.tacPer.toFixed(1), goal: '0.3 or less', ok: T.tacPer <= 0.3 },
    { id: 'open', name: 'Know your openings cold', rule: 'Play the same two openings every game.', what: 'opening lines remembered', now: `${known} of ${lines.length}`, goal: 'all of them', ok: lines.length > 0 && known === lines.length },
  ];
  const at = Math.max(0, steps.findIndex(s => !s.ok));
  return { steps, at, T, ready: games.length >= 5 };
}

// Coach text without chess shorthand: "Qxe4+ attacks" -> "Queen takes e4 attacks". `say` = spoken() from coach.js.
const SAN = '(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?';
export const plain = (text, say) => say(text.replace(new RegExp(`(${SAN}) (?=${SAN}(?![a-z0-9]))`, 'g'), '$1, '))
  .replace(/, check (?=[a-z])/g, ' ').replace(/\b(king|queen|rook|bishop|knight) (?=[a-h][1-8]\b)/g, '$1 to ').replace(/\b[a-h] takes\b/g, 'pawn takes')
  .replace(/\b(king|queen|rook|bishop|knight|pawn) takes [a-h][1-8](?=(?: just)? takes\b)/g, 'the $1').replace(/\b([a-h][1-8]) promotes to (\w+)/g, 'pawn to $1 makes a $2')
  .replace(/(^|[.!?] )([a-z])/g, (_, a, b) => a + b.toUpperCase());

// Training days in a row, counting today or yesterday as the end.
export function streak(days, now) {
  const on = t => days[new Date(t).toDateString()]?.done;
  let n = 0; for (let t = on(now) ? now : now - DAY; on(t); t -= DAY) n++;
  return n;
}

// ---- spaced repetition: right = seen again after 1, 3, 7, 21 days; wrong = again tomorrow from the start ----
const GAP = [1, 3, 7, 21];
export const DAY = 864e5;
export function mark(prog, id, right, now) {
  const box = right ? Math.min((prog[id]?.box ?? 0) + 1, GAP.length) : 0;
  prog[id] = { box, due: now + GAP[Math.max(0, box - 1)] * DAY - DAY / 4 }; // a bit early, so "tomorrow" works in the morning too
  return prog;
}
const isDue = (prog, id, now) => !prog[id] || prog[id].due <= now;

// Today's session: 18 positions split by what costs you most, then one win to finish, one opening line and a real game.
export function session(games, prog, lines, finishes, now, rnd = Math.random) {
  const T = totals(games.slice(0, 20)), all = games.flatMap(g => g.pos.map(p => ({ ...p, u: g.u, t: g.t, opp: g.opp, c: g.c })));
  const due = k => all.filter(p => p.k === k && isDue(prog, p.id, now)).sort((a, b) => (prog[b.id] ? 1 : 0) - (prog[a.id] ? 1 : 0) || b.t - a.t); // repeats first, then newest games
  const need = { safe: Math.min(1, T.hungPer), mate: 1 - (T.mateRate ?? 0.5), free: Math.min(1, T.freePer) }, sum = need.safe + need.mate + need.free || 1;
  const want = k => Math.max(3, Math.round(18 * need[k] / sum));
  const bad = due('safe').filter(p => p.bad).slice(0, Math.ceil(want('safe') * 0.6)), good = due('safe').filter(p => !p.bad).slice(0, want('safe') - bad.length);
  const mate = due('mate').slice(0, want('mate')), free = due('free').slice(0, want('free'));
  const fresh = Math.max(2, want('mate') - mate.length); // new ones from Lichess, so it isn't only old games
  const shuffle = a => a.map(x => [rnd(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const own = all.filter(p => p.k === 'win' && p.left <= 9 && isDue(prog, p.id, now)), base = finishes.filter(f => isDue(prog, f.id, now));
  const oldest = a => [...a].sort((x, y) => (prog[x.id]?.due ?? 0) - (prog[y.id]?.due ?? 0))[0];
  const known = finishes.filter(f => prog[f.id]?.box).length; // learn the basic wins first, then your own thrown games
  const win = (known >= 3 && own[0]) || base[0] || oldest(finishes);
  return [
    { id: 'safe', name: 'Safe or not?', items: shuffle([...bad, ...good]), why: 'Moves from your own games. Spot the ones that lose something.' },
    { id: 'mate', name: 'Checkmate in one', items: mate, fresh, why: 'Mates you missed, plus a few new ones.' },
    { id: 'free', name: 'Take it', items: free, why: 'They left something free. Find it.' },
    { id: 'win', name: 'Win the won game', items: [{ k: 'win', ...win }], why: 'You are way ahead. Finish it without a stalemate.' },
    { id: 'line', name: 'Your opening', items: [{ k: 'line', ...(lines.find(l => isDue(prog, l.id, now)) ?? oldest(lines)) }], why: 'One line, from memory if you know it.' },
  ].filter(s => s.items.length || s.fresh);
}

// How your openings score. White by what you got, Black by what you answered.
export function openings(games) {
  const kinds = [
    ['Vienna', g => g.c === 'w' && g.sans.startsWith('e4 e5 Nc3'), 1], ['Knight first (Nf3)', g => g.c === 'w' && g.sans.startsWith('e4 e5 Nf3')], ['Center push (d4 on move 2)', g => g.c === 'w' && g.sans.startsWith('e4 e5 d4')],
    ['Queen pawn (d4)', g => g.c === 'w' && g.sans.startsWith('d4')],
    ['King’s Indian setup', g => g.c === 'b' && /^\S+ (d6|Nf6|g6)\b/.test(g.sans), 1], ['Caro-Kann (c6)', g => g.c === 'b' && g.sans.startsWith('e4 c6')], ['e5 against e4', g => g.c === 'b' && g.sans.startsWith('e4 e5')],
  ];
  return kinds.map(([name, f, keep]) => { const l = games.filter(f); return { name, keep: !!keep, c: l[0]?.c, n: l.length, w: l.filter(g => g.r === 'W').length, d: l.filter(g => g.r === 'D').length, l: l.filter(g => g.r === 'L').length }; }).filter(o => o.n >= 3);
}
