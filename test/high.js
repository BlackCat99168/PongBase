// Chopped and lifted returns against the computer fielder. usage: node test/high.js [level] [src folder]
import { pathToFileURL } from 'node:url'; import { resolve } from 'node:path';
const src = f => import(pathToFileURL(resolve(process.argv[3] || 'src', f)));
const { Pitch } = await src('engine.js'), { AI } = await src('ai.js'), { step, ball } = await src('physics.js');
let seed = 5; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rows = {};
for (let n = 0, tries = 0; n < 900 && tries < 40000; tries++) {
  const hi = rand() < 0.8, b = ball((rand() - .5) * .8, .8 + rand() * .4, 1.8, (rand() - .5) * 1.2, hi ? 2.5 + rand() * 4 : rand() * 1.5, -(hi ? 1.8 + rand() * 3.5 : 5 + rand() * 4), 0, 0, 0);
  b.wx = hi ? rand() * 300 : -rand() * 200;
  // keep only legal returns, and sort them by what the ball does after its bounce
  const c = { ...b }; let e, t = 0, top = 0, slow = 0; while (!(e = step(c)) && t < 4) t += 1 / 600; if (e !== 'field-side') continue;
  while (!(e = step(c)) && t < 6) { t += 1 / 600; top = Math.max(top, c.y); if (!slow && c.z < -1.75) slow = t; }
  const kind = (hi ? 'high' : 'flat') + (e === 'field-side' ? ', bounces twice on the table' : !slow ? ', drops in front' : slow > 1 ? ', over 1 s away' : '');
  const p = new Pitch(() => {}, rand, .55), ai = new AI(process.argv[2] || 'normal', rand); p.phase = 'return'; Object.assign(p.ball, b); p.touches = 1; p.heat = hi ? 0 : .5;
  const x0 = p.field.x, z0 = p.field.z; let moved = 0, swung = false, g = 0;
  while (p.phase !== 'dead' && g++ < 900) { p.update(1 / 60, { x: 0, y: 0 }, ai.input(p, p.field, 1 / 60)); if (p.phase === 'return') moved = Math.max(moved, Math.hypot(p.field.x - x0, p.field.z - z0)); swung ||= p.field.swing >= 0; }
  const r = rows[kind] ||= { balls: 0, still: 0, swung: 0, caught: 0, calls: {} }; n++; r.balls++; r.still += moved < .03 && !swung; r.swung += swung; r.caught += p.call === 'caught'; r.calls[p.why] = (r.calls[p.why] || 0) + 1;
}
for (const [k, r] of Object.entries(rows)) { const q = v => (100 * v / r.balls).toFixed(0) + '%'; console.log(`${k}: ${r.balls} balls, no reaction ${q(r.still)}, swung ${q(r.swung)}, caught ${q(r.caught)}`, process.env.WHY ? r.calls : ''); }
