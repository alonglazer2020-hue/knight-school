// Stockfish 17.1 (lite, single-threaded WASM) in Web Workers. Each engine runs its jobs one at a time.
// Scores are from WHITE's point of view: { best, lines: [{ cp, mate, pv: [uci...] }] }
function makeEngine() {
  let worker = null, ready = null, chain = Promise.resolve();
  const send = cmd => worker.postMessage(cmd);
  const waitFor = (prefix, onLine) => new Promise((resolve, reject) => {
    const off = () => { worker.removeEventListener('message', h); worker.removeEventListener('error', bad); };
    const bad = () => { off(); reject(new Error('The chess engine could not start.')); };
    const h = e => {
      const line = String(e.data);
      onLine?.(line);
      if (line.startsWith(prefix)) { off(); resolve(line); }
    };
    worker.addEventListener('message', h);
    worker.addEventListener('error', bad);
  });
  const init = () => (ready ??= (async () => {
    worker = new Worker('vendor/stockfish.js');
    let p = waitFor('uciok'); send('uci'); await p;
    send('setoption name Hash value 32');
    p = waitFor('readyok'); send('isready'); await p;
  })());
  return {
    analyse(fen, { depth = 14, multipv = 1, ms = 0, fresh = false } = {}) {
      const myGen = gen;
      const job = chain.then(async () => {
        if (myGen !== gen) return null; // cancelled while queued
        await init();
        const lines = [];
        if (fresh) send('ucinewgame');
        send(`setoption name MultiPV value ${multipv}`);
        send(`position fen ${fen}`);
        const done = waitFor('bestmove', l => {
          if (!l.startsWith('info') || !l.includes(' pv ') || l.includes('bound')) return;
          const k = +(l.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
          const cp = l.match(/ score cp (-?\d+)/), mate = l.match(/ score mate (-?\d+)/);
          lines[k] = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: l.split(' pv ')[1].trim().split(' ') };
        });
        send(`go depth ${depth}${ms ? ` movetime ${ms}` : ''}`);
        const best = (await done).split(' ')[1];
        const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
        for (const x of lines) if (x) { if (x.cp != null) x.cp *= sign; if (x.mate != null) x.mate *= sign; }
        return { best: best === '(none)' ? null : best, lines: lines.filter(Boolean) };
      });
      chain = job.catch(() => {});
      return job;
    },
    stop() { if (worker) send('stop'); },
    quit() { worker?.terminate(); },
  };
}

let gen = 0;
const main = makeEngine(), helpers = new Set();
export const analyse = (fen, opts) => main.analyse(fen, opts);

// Analyse many positions on several engines at once (a whole game in seconds). onEach(k, result) as each one finishes.
// Resolves to false when cancelled. Helper engines are closed at the end; one that can't start hands its work to the others.
export async function analyseMany(fens, opts, onEach) {
  const myGen = gen, queue = fens.map((_, k) => k);
  const most = matchMedia('(pointer: coarse)').matches ? 2 : 4; // each engine needs its own memory, so fewer on phones
  const pool = Math.max(1, Math.min(most, fens.length, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  const work = async eng => {
    while (queue.length && myGen === gen) {
      const k = queue.shift();
      let r;
      try { r = await eng.analyse(fens[k], { ...opts, fresh: true }) /* forget the last position, so a game gets the same grades every time */; } catch (e) { queue.unshift(k); if (eng === main) throw e; return; }
      if (myGen === gen && r) onEach(k, r);
    }
  };
  const extra = Array.from({ length: pool - 1 }, makeEngine);
  extra.forEach(e => helpers.add(e));
  try { await Promise.all([main, ...extra].map(work)); if (queue.length) await work(main); }
  finally { extra.forEach(e => { helpers.delete(e); e.quit(); }); }
  return myGen === gen;
}

// Drop queued jobs and stop the running searches (results come back early; callers ignore stale results).
export function cancel() { gen++; main.stop(); helpers.forEach(e => e.stop()); }

// Win chance (0-100) for White, Lichess's formula.
export function winPct(line) {
  if (!line) return 50;
  if (line.mate != null) return line.mate > 0 ? 100 : line.mate < 0 ? 0 : 50;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * line.cp)) - 1);
}
