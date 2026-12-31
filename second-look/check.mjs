// Checks the opening lines and finishing positions with Stockfish. Run: node second-look/check.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Chess } from '../vendor/chess.js';
import { LINES, FINISHES } from './lines.js';
import { GUIDE } from './guide.js';
const sf = spawn(process.execPath, [fileURLToPath(new URL('../vendor/stockfish.js', import.meta.url))]);
let buf = '', done = null;
sf.stdout.on('data', d => { buf += d; const i = buf.lastIndexOf('bestmove'); if (done && i >= 0 && buf.indexOf('\n', i) >= 0) { const b = buf; buf = ''; done(b); } });
const ev = async fen => { // for the side to move, centipawns
  const c = new Chess(fen); if (c.isCheckmate()) return -1e5; if (c.isDraw()) return 0;
  const out = await new Promise(r => { done = r; sf.stdin.write(`position fen ${fen}\ngo depth 15\n`); });
  const m = out.split('\n').filter(l => / score /.test(l)).at(-1).match(/score (cp|mate) (-?\d+)/);
  return m[1] === 'mate' ? Math.sign(+m[2]) * (1e5 - Math.abs(m[2])) : +m[2];
};
let bad = 0;
for (const L of LINES) {
  const c = new Chess(), mv = L.moves.split(' ');
  for (const [i, san] of mv.entries()) {
    const mine = c.turn() === L.side, before = mine ? await ev(c.fen()) : 0;
    try { c.move(san); } catch { bad++; console.log(`FAIL ${L.id}: ${san} is illegal`); break; }
    if (mine) { const loss = before + await ev(c.fen()); if (loss > 70) { bad++; console.log(`FAIL ${L.id}: ${san} loses ${loss}`); } }
  }
  for (const k of Object.keys(L.notes)) if ((k % 2 === 0) !== (L.side === 'w') || k >= mv.length) { bad++; console.log(`FAIL ${L.id}: note ${k} is not on your move`); }
  const e = await ev(c.fen()) * (c.turn() === L.side ? 1 : -1);
  console.log(L.id.padEnd(15), 'you end at', (e / 100).toFixed(1));
}
for (const f of FINISHES) { const e = await ev(f.fen); if (e < 400) { bad++; console.log(`FAIL ${f.id}: only ${e}`); } }
const legal = (fen, a) => { const f = fen.split(' '); if (a[0] === '!') { f[1] = f[1] === 'w' ? 'b' : 'w'; a = a.slice(1); } const c = new Chess(f.join(' ')); return c.move({ from: a.slice(0, 2), to: a.slice(2, 4) }) && c; };
const must = (ok, what) => { if (!ok) { bad++; console.log('FAIL guide:', what); } };
for (const g of Object.values(GUIDE).flat()) must(g.arrows?.length || g.rings?.length, g.title);
must(legal(GUIDE.mate[0].fen, 'a1a8').isCheckmate() && legal(GUIDE.mate[1].fen, 'h6g7').isCheckmate(), 'mates'); must(new Chess(GUIDE.win[1].fen).isStalemate(), 'stalemate');
for (const g of [...GUIDE.safe, ...GUIDE.free]) { const [a, b] = g.arrows, c = a[0] === '!' ? null : legal(g.fen, a); must(a[0] === '!' ? legal(g.fen, a) : !b || c.move({ from: b.slice(1, 3), to: b.slice(3) }), g.title); }
must(!legal(GUIDE.free[0].fen, 'f3c6').isAttacked('c6', 'b'), 'free knight');
sf.kill(); console.log(bad ? `${bad} problem(s)` : `${LINES.length} lines and ${FINISHES.length} finishes OK`); process.exit(bad ? 1 : 0);
