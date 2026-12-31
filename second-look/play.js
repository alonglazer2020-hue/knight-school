// A full game against a bot, with a coach that stops you before a piece goes missing.
import { stage, wait, words } from './train.js';
import { danger, ring, mood, snd } from './board.js';
import { prepare } from '../js/coach.js';
import { analyse, winPct } from '../js/engine.js';
import { buildReview } from '../js/analysis.js';
import { uciOf } from '../js/chessutil.js';
import * as store from './store.js';

// Eight levels: how often it plays a random move, and how far it looks otherwise. shortcut: these are not Elo ratings;
// the level simply moves with your results, which is what matters for good practice.
const LEVELS = [[0.55, 1], [0.42, 2], [0.32, 2], [0.23, 3], [0.15, 4], [0.09, 5], [0.04, 7], [0, 10]];
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DANGER = ['hung', 'allowed-mate', 'allowed-fork', 'allowed-tactic'];

export async function botMove(chess, level) {
  const [slip, depth] = LEVELS[level - 1], all = chess.moves({ verbose: true });
  if (Math.random() < slip) return uciOf(all[Math.floor(Math.random() * all.length)]);
  const r = await analyse(chess.fen(), { depth, multipv: 3 });
  if (!r?.best) return uciOf(all[0]);
  const v = l => (chess.turn() === 'w' ? winPct(l) : 100 - winPct(l)), top = v(r.lines[0]), near = r.lines.filter(l => top - v(l) < 6);
  return near[Math.floor(Math.random() * near.length)].pv[0];
}

export async function play(view, { onLeave, home }) {
  const level = () => Math.min(8, Math.max(1, store.get('level', 2)));
  let me = store.get('side', 'w'), coach = store.get('guard', true);
  const S = stage(view, '<span class="part">Practice game</span><span class="lvl"></span>'), b = S.board; onLeave(S.leave);
  const setup = async () => {
    S.q('.lvl').textContent = `Bot level ${level()} of 8`; b.load(START, { view: me, free: false }); S.look(null);
    S.q('.src').textContent = 'Win and the bot gets stronger. Lose and it gets easier.';
    S.say('Play me.', 'I stop you when a move gives something away. Aim for 5 seconds a move: that is all a second look takes.');
    const a = await S.ask([['Play White', 'w', me === 'w' ? 'go' : ''], ['Play Black', 'b', me === 'b' ? 'go' : ''], [`Coach: ${coach ? 'on' : 'off'}`, 'coach'], ['Easier', 'down'], ['Harder', 'up']]);
    if (!S.alive) return false;
    if (a === 'coach') store.set('guard', coach = !coach);
    else if (a === 'down' || a === 'up') store.set('level', Math.min(8, Math.max(1, level() + (a === 'up' ? 1 : -1))));
    else { store.set('side', me = a); b.load(START, { view: me, free: false }); return true; }
    return setup();
  };
  const end = async (r, why) => {
    b.lock(); store.set('level', Math.min(8, Math.max(1, level() + { W: 1, D: 0, L: -1 }[r])));
    snd(r === 'W' ? 'win' : 'no'); const slow = secs.length ? secs.reduce((x, y) => x + y, 0) / secs.length : 0;
    S.say({ W: 'You won.', D: 'Draw.', L: 'You lost this one.' }[r], `${why} You took ${slow.toFixed(0)} seconds a move${saves ? `, and a second look saved you ${saves} time${saves > 1 ? 's' : ''}` : ''}.`, r === 'W' ? 'happy' : 'low');
    return (await S.ask([['Play again', 'again', 'go'], ['Back to today', 'home']]));
  };
  let secs = [], saves = 0;
  while (S.alive) {
    if (!await setup() || !S.alive) return;
    secs = []; saves = 0; let res = null;
    S.say('Good luck.', me === 'w' ? 'Your move.' : 'I start.');
    prepare('Second look. That was fast. What can I take now?'); prepare('Second look. Something is wrong with that move. What can I take now?');
    while (!res) {
      const c = b.chess;
      if (c.isGameOver()) { res = c.isCheckmate() ? (c.turn() === me ? 'L' : 'W') : 'D'; break; }
      if (c.turn() !== me) {
        b.lock(); const t0 = Date.now(), u = await botMove(c, level()); await wait(Math.max(0, 600 - (Date.now() - t0))); if (!S.alive) return;
        b.play(u); S.look(b.last[1]); continue;
      }
      const fen = c.fen(), before = analyse(fen, { depth: 12, multipv: 2 }), t0 = Date.now(); b.lock(false); // think ahead while you do
      const m = await S.turn([['Hint', 'hint'], ['Give up', 'quit']]); if (!S.alive) return;
      if (m === 'quit') { res = 'L'; break; }
      if (m === 'hint') { const r = await before; if (!S.alive) return; b.marks([ring(r.best.slice(0, 2), 'blue')]); S.look(r.best.slice(0, 2)); S.say('Look here.', 'This piece has a good move.'); continue; }
      const took = (Date.now() - t0) / 1000; secs.push(took); S.clear();
      if (c.isGameOver()) continue;
      if (coach) {
        b.lock(); const [E0, E1] = [await before, await analyse(c.fen(), { depth: 12 })]; if (!S.alive) return;
        const p = E0 && E1 && buildReview({ moves: [m], fens: [fen, m.after] }, [E0, E1], me).plies[0];
        if (p && DANGER.includes(p.tag) && ['mistake', 'blunder', 'miss'].includes(p.cls)) {
          snd('no'); S.say('Second look.', took < 3 ? 'That was fast. What can I take now?' : 'Something is wrong with that move. What can I take now?', 'wide');
          let a = await S.ask([['Take it back', 'back', 'go'], ['Show me', 'show'], ['Keep it', 'keep']]); if (!S.alive) return;
          if (a === 'show') { const re = p.line[0]; b.marks(danger(c.fen(), re)); S.look(re.slice(2, 4)); S.say('There.', words(p.note), 'wide'); a = await S.ask([['Take it back', 'back', 'go'], ['Keep it', 'keep']]); if (!S.alive) return; }
          if (a === 'back') { saves++; b.undo(); mood('', view); S.say('Good. Look again.', 'Check what each of my pieces can reach.'); continue; }
        }
        const good = p?.cls === 'great' || p?.cls === 'brilliant', fast = took < 3 && secs.length > 5;
        S.say(good ? 'Strong move.' : fast ? 'That was quick.' : 'OK.', !good && fast ? 'Count to five before the next one.' : '', good ? 'happy' : '', { quiet: !good });
      }
    }
    const c = b.chess, why = c.isCheckmate() ? 'By checkmate.' : c.isStalemate() ? 'Stalemate: a king with no moves that is not in check.' : c.isGameOver() ? 'Nobody can win this.' : 'You stopped early.';
    if (await end(res, why) === 'home') return home();
  }
}
