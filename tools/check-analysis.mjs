// Runs the review pipeline on known games with real Stockfish and asserts the obvious verdicts.
// Run: node tools/check-analysis.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { parseGame, buildReview, evaluateGame, sacrifice, materialOf, phaseGrades, gameRating, accuracyOf, judge, threat, tempting, CLASSES } from '../js/analysis.js';

const sf = spawn(process.execPath, [fileURLToPath(new URL('../vendor/stockfish.js', import.meta.url))]);
let buf = '', waiter = null;
sf.stdout.on('data', d => { buf += d; const i = buf.lastIndexOf('bestmove'); if (waiter && i >= 0 && buf.indexOf('\n', i) >= 0) { const b = buf; buf = ''; waiter(b); } });
sf.stdin.write('setoption name MultiPV value 2\n');
// Same parsing as js/engine.js, reading stdout instead of worker messages.
function analyse(fen, { depth, ms = 0 }) {
  return new Promise(res => {
    waiter = out => {
      const lines = [];
      for (const l of out.split('\n')) {
        if (!l.startsWith('info') || !l.includes(' pv ') || l.includes('bound')) continue;
        const k = +(l.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
        const cp = l.match(/ score cp (-?\d+)/), mate = l.match(/ score mate (-?\d+)/);
        lines[k] = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: l.split(' pv ')[1].trim().split(' ') };
      }
      const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
      for (const x of lines) if (x) { if (x.cp != null) x.cp *= sign; if (x.mate != null) x.mate *= sign; }
      const best = out.match(/bestmove (\S+)/)[1];
      res({ best: best === '(none)' ? null : best, lines: lines.filter(Boolean) });
    };
    sf.stdin.write(`position fen ${fen}\ngo depth ${depth}${ms ? ` movetime ${ms}` : ''}\n`);
  });
}
const openings = JSON.parse(readFileSync(new URL('../vendor/openings.json', import.meta.url)));

async function run(pgn, myColor) {
  const g = parseGame(pgn);
  const evals = await evaluateGame(g, async (fens, opts, each) => { for (const [k, f] of fens.entries()) each(k, await analyse(f, opts)); return true; });
  return { ...buildReview(g, evals, myColor, openings), fens: g.fens };
}

// Blackburne Shilling trap: White takes the bait and gets mated.
const r1 = await run('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1', 'w');
for (const p of r1.plies) console.log(p.color, p.san.padEnd(6), p.cls.padEnd(10), p.tag ?? '', '|', p.note);
console.log('accuracy', r1.accuracy, 'opening', r1.opening);
const by = san => r1.plies.find(p => p.san === san);
assert.equal(r1.plies[0].cls, 'book');
assert.ok(['mistake', 'blunder', 'miss'].includes(by('Nxf7').cls), 'Nxf7 should be bad');
assert.ok(['mistake', 'blunder'].includes(by('Be2').cls), 'Be2 allows mate');
assert.equal(by('Be2').tag, 'allowed-mate');
assert.ok(['best', 'great', 'brilliant'].includes(by('Nf3#').cls));
assert.ok(r1.accuracy.b > r1.accuracy.w);
// The coach says why: what is lost, and what a good move does.
assert.match(by('Nxf7').note, /you lose the rook/);
assert.match(by('Nf3#').note, /checkmate/);
assert.ok(by('Nxf7').line.length > 0, 'keeps the line after the move for "Show why"');

// Hanging the queen
const r2 = await run('1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 *', 'w');
const q = r2.plies.find(p => p.san === 'Qxe5+');
console.log(q.cls, q.tag, q.note);
assert.equal(q.cls, 'blunder');
assert.equal(q.tag, 'hung');

// Morphy's Opera Game: the sacrifices are brilliant, a winning combination is never a blunder, a trade isn't "hanging" a piece.
const show = r => r.plies.forEach((p, i) => console.log(i, p.san.padEnd(6), p.cls.padEnd(10), p.tag ?? '', '|', p.note, '//', p.fix));
const r3 = await run('1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0', 'w');
show(r3);
const at = (r, i, san) => { assert.equal(r.plies[i].san, san); return r.plies[i]; };
assert.equal(at(r3, 18, 'Nxb5').cls, 'brilliant');
assert.equal(at(r3, 30, 'Qb8+').cls, 'brilliant');
assert.ok(!['mistake', 'blunder', 'miss'].includes(at(r3, 28, 'Bxd7+').cls), 'Bxd7+ wins');
assert.doesNotMatch(at(r3, 7, 'Bxf3').note, /hang|takes your|takes their/, 'Bxf3 is a trade');
assert.ok(r3.accuracy.w > r3.accuracy.b);
for (const p of r3.plies.filter(p => p.fix && p.tag)) assert.ok(!p.note.includes(p.bestSan), `${p.san}: the note gives away ${p.bestSan}`);

// A skewer: walking into it is the slip. The king move after the check is not to blame for the rook, and the coach knows it.
const sk = await run('[SetUp "1"]\n[FEN "r7/5pkp/6p1/8/7R/4K3/5PPP/8 w - - 0 1"]\n\n1. Ke4 Ra4+ 2. Kd3 Rxh4 *', 'w');
show(sk);
assert.match(at(sk, 0, 'Ke4').note, /skewer/); assert.match(at(sk, 0, 'Ke4').fix, /^Better was /);
assert.match(at(sk, 2, 'Kd3').note, /rook on h4 was lost already, because you had to answer the check\. The real slip was one move earlier, with Ke4/);
assert.doesNotMatch(at(sk, 2, 'Kd3').note, /hanging|leaves it/); assert.equal(at(sk, 2, 'Kd3').tag === 'hung', false);

// "Safe or not?" From a real game: the knight is trapped on h8. Ng6 is the best move, but the queen just takes it, so it is not safe.
const two = async (fen, uci) => { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) }); return [await analyse(fen, { depth: 16 }), await analyse(c.fen(), { depth: 16 })]; };
const after = async (fen, ...ucis) => { const c = new Chess(fen); for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); return analyse(c.fen(), { depth: 14 }); };
const trapped = 'rnb1kb1N/ppp4q/6p1/2n5/2p5/8/PPPP1PPP/RNB2K1R w q - 0 10', j1 = judge(trapped, 'h8g6', ...await two(trapped, 'h8g6')), t1 = threat(trapped, 'h8g6', 'h7g6', await after(trapped, 'h8g6', 'h7g6'));
console.log('trapped knight', j1, t1);
assert.ok(j1.bad && t1.wins); assert.equal(t1.text, 'Qxg6 takes your knight.'); assert.match(j1.still, /still .* move/);
const rv = await run('1. e4 e5 2. Bc4 Nf6 3. Nf3 Nxe4 4. Nxe5 Nc5 5. Nxf7 Qe7+ 6. Kf1 d5 7. Nxh8 dxc4 8. Qh5+ g6 9. Qxh7 Qxh7 10. Nxg6 Qxg6 *', 'w');
console.log('review of the trapped knight', rv.plies[18].cls, rv.plies[18].note); assert.match(rv.plies[18].note, /Qxg6 takes your knight, but/);
// A guarded knight is safe, and the reason says so.
const guarded = '4k3/3q4/8/8/8/4PN2/5PPP/3R2K1 w - - 0 1', j2 = judge(guarded, 'f3d4', ...await two(guarded, 'f3d4')), t2 = threat(guarded, 'f3d4', 'd7d4', await after(guarded, 'f3d4', 'd7d4'));
console.log('guarded knight', j2, t2, tempting(guarded, 'f3d4'));
assert.ok(!j2.bad && !t2.wins); assert.match(t2.text, /takes back/); assert.equal(tempting(guarded, 'f3d4'), 'd7d4');

// Legal's mate gives up the queen by moving another piece; an even trade or a queen that was already hanging is no sacrifice.
const lastOf = pgn => parseGame(pgn).moves.at(-1);
assert.equal(sacrifice(lastOf('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5'))?.type, 'q');
assert.equal(sacrifice(lastOf('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6')), null);
assert.equal(sacrifice(lastOf('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5')), null);

// Overview numbers: material count, phase grades, game rating.
assert.deepEqual(materialOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), { diff: 0, pieces: 62 });
const pg = phaseGrades(r1);
assert.ok(pg.w.opening === 'book' || CLASSES[pg.w.opening], 'opening graded');
assert.equal(pg.w.endgame, null, 'a 14-move game has no endgame');
assert.equal(gameRating(83, 1709), 1940);
assert.equal(Math.round(accuracyOf([{ loss: 0 }, { loss: 0 }])), 100);
assert.equal(accuracyOf([{ loss: 0 }, { loss: 60, cls: 'forced' }]), accuracyOf([{ loss: 0 }]), 'a forced move does not count');
assert.ok(accuracyOf([{ loss: 0 }, { loss: 40 }]) < 55, 'one blunder in two moves hurts');
for (const c of Object.values(CLASSES)) assert.ok(c.label && c.color && c.sym);
assert.equal(gameRating(80, null), null);
assert.ok(gameRating(100, 3100) <= 3200 && gameRating(0, 150) >= 100, 'clamped');
console.log('overview checks passed');
sf.kill();
console.log('analysis checks passed');
