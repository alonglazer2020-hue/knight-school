// Tests the study brain. Run: node second-look/check-study.mjs
import assert from 'node:assert';
import { parseGame, evaluateGame, buildReview } from '../js/analysis.js';
import { record, totals, road, session, mark, streak, openings, plain, DAY } from './study.js';
import { LINES, FINISHES } from './lines.js';
// A made-up game: White hangs the queen on move 3 and gets mated later. Evaluations are faked, so no engine is needed.
const pgn = '[Event "t"]\n\n1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:55]} 2. Qh5 {[%clk 0:09:55]} Nc6 {[%clk 0:09:50]} 3. Qxf7+ {[%clk 0:09:54]} Kxf7 {[%clk 0:09:49]} 1-0';
const g = { url: 'https://x/1', end_time: 1, time_class: 'rapid', time_control: '600', pgn, white: { username: 'Me', rating: 100, result: 'resigned' }, black: { username: 'You', rating: 100, result: 'win' } };
const game = parseGame(pgn), L = (cp, pv) => ({ best: pv[0], lines: [{ cp, mate: null, pv }] });
const ev = [L(30, ['e2e4']), L(30, ['e7e5']), L(30, ['g1f3']), L(20, ['b8c6']), L(10, ['f1c4', 'g7g6']), L(-900, ['e8f7', 'g1f3', 'g8f6', 'b1c3']), L(-900, ['g1f3'])];
const r = record(g, 'me', game, buildReview(game, ev, 'w'));
assert.equal(r.hung, 1); assert.equal(r.r, 'L'); assert.equal(r.s, 2, 'median of 2, 3 and 1 seconds');
const p = r.pos.find(x => x.k === 'safe'); assert.ok(p.bad && p.re === 'e8f7' && /queen/.test(p.note));
const many = Array.from({ length: 20 }, () => r);
assert.equal(road(many).at, 0); assert.equal(totals(many).hungPer, 1);
assert.equal(road(many.map(x => ({ ...x, hung: 0 }))).at, 3, 'nothing left to fix but openings');
const prog = {}; mark(prog, 'a', true, 0); assert.ok(prog.a.due < DAY && prog.a.box === 1); mark(prog, 'a', true, DAY); assert.ok(prog.a.due > 3 * DAY); mark(prog, 'a', false, DAY); assert.equal(prog.a.box, 0);
const s = session([r], {}, LINES, FINISHES, 1e12); assert.deepEqual(s.map(x => x.id), ['safe', 'mate', 'win', 'line'].filter(x => s.some(y => y.id === x)));
assert.equal(s.find(x => x.id === 'win').items[0].id, 'kq1'); assert.ok(session([], {}, LINES, FINISHES, 1e12).length >= 3, 'works before any game is studied');
const say = t => t.replace(/N([a-h][1-8])/g, 'knight $1').replace(/Qx([a-h][1-8])\+/g, 'queen takes $1, check');
assert.equal(plain('A fork! Qxe4+ attacks your king.', say), 'A fork! Queen takes e4 attacks your king.');
assert.equal(plain('After Nf3 Qxe4+ e5, you lose a piece.', say), 'After knight to f3, queen takes e4, check, e5, you lose a piece.');
assert.equal(plain('Your rook on a1 is hanging, and Qxa1 takes it.', t => t.replace('Qxa1', 'queen takes a1')), 'Your rook on a1 is hanging, and the queen takes it.');
const now = new Date(2026, 5, 10, 12).getTime(), d = k => [new Date(now - k * DAY).toDateString(), { done: true }];
assert.equal(streak(Object.fromEntries([d(1), d(2), d(4)]), now), 2, 'not trained yet today'); assert.equal(streak(Object.fromEntries([d(0), d(1)]), now), 2); assert.equal(streak({}, now), 0);
const kid = openings(Array.from({ length: 3 }, () => ({ c: 'b', r: 'W', sans: 'e4 d6 d4 Nf6 Nc3' }))); assert.equal(kid[0].name, 'King’s Indian setup'); assert.equal(kid[0].w, 3);
assert.equal(typeof evaluateGame, 'function'); console.log('study OK');
