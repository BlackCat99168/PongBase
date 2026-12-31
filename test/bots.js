// Plays full games with two imperfect computer players, to check balance and that games finish.
import { Pitch, SLOW } from '../src/engine.js';
import * as R from '../src/rules.js';
let seed = 7; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(6.283 * rand());
export function playPitch(skill) {
  const p = new Pitch(() => {}, rand, SLOW), sd = skill * SLOW;      // skill = timing spread in real seconds
  const plan = { x: Math.floor(rand() * 3) - 1, y: Math.floor(rand() * 3) - 1, b: rand() < .4 };
  const power = rand() < .45;
  const off = { bat: gauss() * .08, field: gauss() * .13 };
  let t = 0, tossed = false, served = false; const err = { b: gauss() * sd, f: gauss() * sd, s: gauss() * sd * .8 };
  const batAim = Math.floor(rand() * 3) - 1, seen = { bat: 0, field: 0 };
  while (p.phase !== 'dead' && t < 20) {
    t += 1 / 60;
    const mk = () => ({ x: 0, y: 0, a: false, b: false }), ib = mk(), iff = mk();
    if (p.phase === 'ready' && t > .3) { iff.a = true; }
    else if (p.phase === 'toss') { iff.x = plan.x; iff.y = plan.y; const c = p.cue(p.field); if (c != null && c <= err.s) { iff.a = !plan.b; iff.b = plan.b; } }
    for (const [pl, i, e] of [[p.bat, ib, err.b], [p.field, iff, err.f]]) {
      const act = pl.role === 'bat' ? p.phase === 'serve' : p.phase === 'return';
      if (!act) { seen[pl.role] = 0; continue; }
      seen[pl.role] += 1 / 60; if (seen[pl.role] < .27) continue;      // reaction time
      const c = p.crossing(pl); if ((!c || c.y < .7) && pl.role === 'bat') i.y = 1; if (!c) continue;
      const d = (c.x + off[pl.role] - pl.x) * pl.face; if (Math.abs(d) > .08) i.x = Math.sign(d);
      const cue = p.cue(pl);
      if (cue != null && cue <= e && pl.swing < 0) {
        if (pl.role === 'bat') { i.x = batAim; if (power) i.b = true; else i.a = true; }
        else if (Math.abs(d) > .35) i.b = true; else i.a = true;
      }
    }
    p.update(1 / 60, ib, iff);
  }
  return p;
}
if (process.argv[1].endsWith('bots.js')) for (const skill of (process.argv[2] ? [+process.argv[2]] : [.03, .05, .07, .1])) {
  const n = {}, why = {}; let pitches = 0, tot = [0, 0], games = 3, inn = 0;
  for (let k = 0; k < games; k++) {
    const g = R.newGame();
    while (!g.over) { const p = playPitch(skill); pitches++; n[p.call] = (n[p.call] || 0) + 1; why[p.why] = (why[p.why] || 0) + 1; const r = R.apply(g, p.call); if (r.halfOver && !r.gameOver) R.nextHalf(g); }
    tot[0] += R.runs(g, 0); tot[1] += R.runs(g, 1); inn += g.inning;
  }
  console.log('timing spread', skill * 1000, 'ms; pitches/game', (pitches / games).toFixed(0), 'runs/game', tot.map(x => (x / games).toFixed(1)).join(' - '));
  for (const o of [n, why]) console.log('  ', Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + (100 * v / pitches).toFixed(0) + '%').join(', '));
}
