// A simulated phone player against the computer. usage: node test/ai.js <level> [games] [timing ms] [assist] [novice|spin|early]
import { Pitch } from '../src/engine.js';
import { AI, LEVELS } from '../src/ai.js';
import { racketFrom, velocity, ASSIST } from '../src/racket.js';
import { step } from '../src/physics.js';
import * as R from '../src/rules.js';
const level = process.argv[2] || 'normal', games = +(process.argv[3] || 3), help = process.argv[5] || 'amateur', skill = process.argv[6] || 'novice', slow = ASSIST[help].slow, sd = +(process.argv[4] || 60) / 1000 * slow;
const PX = 51;      // arrow length for a typical finger speed of 1 px per ms
let seed = 11; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// 'early' takes the ball over the table instead of waiting behind it
const place = (P, me, c, off) => {
  if (me.role === 'bat' && P.placed) return P.placed; let q = { x: c.x, y: c.y, z: me.z };
  if (me.role === 'bat' && skill === 'early') { const b = { ...P.ball }; let far = P.far; for (let k = 0; k < 900; k++) { if (step(b) === 'bat-side') far++; if (far === 1 && b.z > 1) { q = { x: b.x, y: b.y, z: b.z }; break; } } }
  q.x += off; return P.placed = q;
};
const gs = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(6.283 * rand());
const n = [{}, {}], w = [{}, {}]; let pitches = 0; const tot = [0, 0];
for (let k = 0; k < games; k++) {
  const g = R.newGame(), ai = new AI(level, rand);
  while (!g.over) {
    const P = new Pitch(() => {}, rand, slow), me = g.half === 0 ? P.bat : P.field, it = g.half === 0 ? P.field : P.bat;
    // a novice only holds and lets go; a spin player leans the face and brushes up
    const spin = skill !== 'novice', bat = me.role === 'bat', hold = Math.max(0, Math.min(1, (bat ? .7 : .4) + gs() * .22));
    const v = velocity(hold, { up: PX * ((spin ? (bat ? 1.7 : .4) : 0) + gs() * .3), right: PX * gs() * .4 }, false), sv = velocity(Math.max(0, Math.min(1, .5 + gs() * .3)), { up: PX * gs() * .3, right: PX * gs() * .4 }, true);
    const st = { x: spin ? gs() * .15 : 0, y: spin ? (bat ? .35 : .1) + gs() * .12 : 0 };
    const shot = () => ({ r: P.phase === 'toss' ? racketFrom(st, sv, true) : racketFrom(st, v, false), assist: help });
    const e = gs() * sd, es = gs() * sd * .8, off = gs() * .12, bites = rand() < .4; let seen = 0, t = 0, at = null;
    while (P.phase !== 'dead' && t < 20) {
      t += 1 / 60; const i = { eye: { x: 0, y: 1.72, z: 3.75 }, x: 0, y: 0, a: false, b: false, touch: true, phys: true, assist: help, at };
      if (me.role === 'field' && P.phase === 'ready') i.a = t > .3;
      else if (me.role === 'field' && P.phase === 'toss') { const c = P.cue(me); if (c != null && c <= es) { i.a = true; i.shot = shot; } }
      else if (P.phase === (me.role === 'bat' ? 'serve' : 'return') && (seen += 1 / 60) > .28 && (me.role === 'field' || bites || !P.willDoubleBounce())) {
        const c = P.crossing(me); if (!c && at && P.live(me) && me.swing < 0) { i.a = true; i.shot = shot; } if (c) { i.at = at = place(P, me, c, off * (help === 'master' ? .5 : 1)); const q = P.cue(me); if (q != null && q <= e && me.swing < 0) { i.a = true; i.shot = shot; } }
      }
      const j = ai.input(P, it, 1 / 60); P.update(1 / 60, me.role === 'bat' ? i : j, me.role === 'bat' ? j : i);
    }
    pitches++; const m = n[g.half]; w[g.half][P.why] = (w[g.half][P.why] || 0) + 1; m[P.call] = (m[P.call] || 0) + 1; const r = R.apply(g, P.call); if (r.halfOver && !r.gameOver) R.nextHalf(g);
  }
  tot[0] += R.runs(g, 0); tot[1] += R.runs(g, 1);
}
const pc = m => { const s = Object.values(m).reduce((a, b) => a + b, 0); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + (100 * v / s).toFixed(0) + '%').join(', '); };
console.log(`${level}, assist ${help}, ${skill}: phone ${(tot[0] / games).toFixed(1)} - ${(tot[1] / games).toFixed(1)} computer, ${(pitches / games).toFixed(0)} pitches\n   phone bats:    ${pc(n[0])}\n   computer bats: ${pc(n[1])}`);
if (process.env.WHY) for (const m of w) console.log("      " + pc(m));
