import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as R from '../src/rules.js';
import { Pitch } from '../src/engine.js';
const play = (g, ...calls) => calls.map(c => { const r = R.apply(g, c); if (r.halfOver && !r.gameOver) R.nextHalf(g); return r; });

test('two strikes is a strikeout, two balls is a walk', () => {
  const g = R.newGame(); let r = play(g, 'strike', 'strike');
  assert.equal(r[1].strikeout, true); assert.equal(g.outs, 1); assert.deepEqual([g.strikes, g.balls], [0, 0]);
  r = play(g, 'ball', 'strike', 'ball'); assert.equal(r[2].walk, true); assert.deepEqual(g.bases, [true, false, false]); assert.equal(g.strikes, 0);
});
test('hits push every runner', () => {
  const g = R.newGame();
  play(g, 'single', 'single'); assert.deepEqual(g.bases, [true, true, false]);
  assert.equal(play(g, 'double')[0].scored, 1); assert.deepEqual(g.bases, [false, true, true]);
  assert.equal(play(g, 'homer')[0].scored, 3); assert.deepEqual(g.bases, [false, false, false]); assert.equal(R.runs(g, 0), 4); assert.equal(g.hits[0], 4);
});
test('walks and hit-by-pitch move only forced runners', () => {
  const g = R.newGame(); play(g, 'double', 'hbp'); assert.deepEqual(g.bases, [true, true, false]);
  play(g, 'hbp'); assert.deepEqual(g.bases, [true, true, true]); assert.equal(play(g, 'hbp')[0].scored, 1); assert.deepEqual(g.bases, [true, true, true]);
});
const outs3 = ['caught', 'caught', 'caught'];
test('three outs swap sides and clear the bases', () => {
  const g = R.newGame(); play(g, 'single', 'ball', ...outs3); assert.equal(g.half, 1); assert.deepEqual(g.bases, [false, false, false]); assert.equal(g.balls, 0); assert.equal(R.batter(g), 1);
});
test('nine innings, then a draw if level', () => {
  const g = R.newGame(); for (let i = 0; i < 18; i++) play(g, ...outs3); assert.equal(g.over, true); assert.equal(g.winner, 'draw'); assert.equal(g.inning, 9);
});
test('home team ahead does not bat in the ninth', () => {
  const g = R.newGame(); play(g, ...outs3, 'homer', ...outs3); for (let i = 0; i < 15; i++) play(g, ...outs3); assert.equal(g.over, true); assert.equal(g.winner, 1); assert.equal(g.line[1].length, 8);
});
test('walk-off ends the game at once', () => {
  const g = R.newGame(); for (let i = 0; i < 17; i++) play(g, ...outs3); assert.equal(play(g, 'homer')[0].walkoff, true); assert.equal(g.winner, 1);
});

// The umpire: feed the exact sequence of ball events and check the call.
const ump = (phase, ...ev) => { const p = new Pitch(); p.phase = phase; ev.forEach(e => p.phase !== 'dead' && p.judge(e)); return p.call; };
const hit = (...ev) => ump('return', ...ev);
test('serve calls', () => {
  assert.equal(ump('serve', 'field-side', 'net', 'bat-side'), 'ball', 'clips the net and gets across'); assert.equal(ump('serve', 'field-side', 'net', 'field-side'), 'hbp', 'into the net'); assert.equal(ump('serve', 'field-side', 'net', 'floor'), 'hbp'); assert.equal(ump('serve', 'net', 'floor'), 'hbp');
  assert.equal(ump('serve', 'field-side', 'bat-side', 'bat-side'), 'ball');
  assert.equal(ump('serve', 'field-side', 'bat-side', 'floor'), 'strike');
  assert.equal(ump('serve', 'field-side', 'floor'), 'hbp'); assert.equal(ump('serve', 'floor'), 'hbp'); assert.equal(ump('serve', 'bat-side'), 'hbp'); assert.equal(ump('serve', 'field-side', 'field-side'), 'hbp');
});
test('return calls', () => {
  assert.equal(hit('net', 'bat-side'), 'strike'); assert.equal(hit('floor'), 'strike'); assert.equal(hit('over'), 'strike'); assert.equal(hit('fence'), 'strike');
  assert.equal(hit('field-side', 'over'), 'homer'); assert.equal(hit('net', 'field-side', 'over'), 'homer'); assert.equal(hit('field-side', 'fence'), 'double');
  assert.equal(hit('field-side', 'floor'), 'single'); assert.equal(hit('field-side', 'field-side'), 'single');
});
test('fielding calls', () => {
  assert.equal(ump('relay', 'bat-side'), 'caught'); assert.equal(ump('relay', 'net', 'bat-side'), 'caught');
  assert.equal(ump('relay', 'net', 'field-side'), 'single'); assert.equal(ump('relay', 'floor'), 'single');
});

import { swipe, extend, drag } from '../src/gesture.js';
import { strike, ball } from '../src/physics.js';
const draw = (...to) => { const s = swipe(200, 600); for (const [x, y] of to) extend(s, 200 + x, 600 + y); return drag(s); };
test('hold sets forward speed, the arrow from press to release sets the other two', () => {
  const up = draw([0, -100]), still = draw([3, -4]); assert.deepEqual(up, { right: 0, up: 100 }); assert.deepEqual(still, { right: 0, up: 0 }, 'a resting thumb is no arrow');
  assert.deepEqual(draw([80, 40], [80, 40], [0, -100]), up, 'only the two ends count, not the way or the pace');
  assert.ok(velocity(1, still).fwd > velocity(0.3, still).fwd); assert.equal(velocity(0.5, up).fwd, velocity(0.5, still).fwd, 'the arrow never changes forward speed');
  const a = velocity(0.5, draw([60, -80])), b = velocity(0.5, draw([600, -800])); assert.ok(Math.abs(a.up / a.right - b.up / b.right) < 1e-9 && Math.abs(Math.hypot(b.up, b.right) - 8) < 1e-9, 'a very long arrow keeps its direction');
  const r = racketFrom({ x: 0, y: 0 }, { fwd: 3, up: 4, right: 0 }); assert.ok(Math.abs(r.S - 5) < 1e-9 && Math.abs(r.phi - 53.13) < 0.01 && r.lat === 0);
});
test('the racket obeys contact physics', () => {
  const hit = (V, n, w = 0) => { const b = ball(0, 1, 1.8, 0, 0, 4, w); strike(b, { x: 0, y: 0, z: 0, ...V }, n); return b; }, flat = { x: 0, y: 0, z: -1 };
  assert.ok(hit({ z: -4 }, flat).vz < hit({}, flat).vz && hit({}, flat).vz < 0, 'a faster swing sends it back faster');
  assert.ok(hit({ y: 4 }, flat).wx < -50, 'brushing up gives topspin'); assert.ok(hit({ y: -4 }, flat).wx > 50, 'brushing down gives backspin');
  assert.ok(hit({}, flat, 200).vy > 0.5, 'incoming topspin climbs off the racket'); assert.ok(hit({}, flat, -200).vy < -0.5, 'incoming backspin dives');
  const b = ball(0, 1, 1.8, 0, 0, 4); assert.equal(strike(b, { x: 0, y: 0, z: 6 }, flat), false, 'a racket moving away never touches it');
});
import { racketFrom, velocity, vectors, hold, swiped, pushed, SWIPE, FACES } from '../src/racket.js';
test('the stick tilts the racket as described', () => {
  const p = { role: 'bat', face: 1 }, b = ball(0, 0.95, 1.8, 0, 0, 4, 100), v = { fwd: 5, up: 1.5, right: 0 }, at = (x, y) => racketFrom({ x, y }, v, false);
  const off = (x, y) => { const c = { ...b }, { V, n } = vectors(at(x, y), p); strike(c, V, n); return c; };
  assert.ok(off(0, 0.7).wx < off(0, 0).wx && off(0, 0).wx < off(0, -0.7).wx, 'up adds topspin, down adds backspin');
  assert.ok(off(0, 0.7).vy < off(0, -0.7).vy, 'a closed face keeps the ball lower'); assert.ok(off(0.7, 0).vx < -0.5 && off(-0.7, 0).vx > 0.5, 'head forward turns the ball left, head back turns it right');
  const q = { role: 'field', face: -1 }, c = { ...ball(0, 0.95, -1.8, 0, 0, -4, -100) }, k = vectors(at(0.7, 0), q); strike(c, k.V, k.n); assert.ok(c.vx > 0.5, 'and the same seen from the other end');
});
test('the stick is gentle near the middle and almost edge-on at the rim', () => {
  const p = y => hold({ x: 0, y }).pitch;
  assert.ok(p(0.3) < 12 && p(0.5) > 17 && p(0.5) < 24, 'close to the middle it stays fine'); assert.equal(p(1), 85); assert.equal(p(-1), -85);
  assert.ok(p(1) - p(0.8) > 2 * (p(0.3) - p(0.1)), 'the rim is quicker'); assert.equal(hold({ x: 0, y: 1 }, true).pitch, 85); assert.equal(hold({ x: -1, y: 0, hand: 'back' }).yaw, 85);
});
test('the racket always meets the ball, however far it is tilted', () => {
  for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, -0.7]]) for (const vy of [-3, 0, 3]) for (const assist of ['beginner', 'master']) {
    const P = new Pitch(() => {}, () => 0.5), v = { fwd: 5, up: 1, right: 0 }; Object.assign(P.ball, ball(0, 1, 1.8, 0, vy, 4)); P.phase = 'serve';
    assert.ok(P.swingRacket(P.bat, () => ({ r: racketFrom({ x, y }, v), assist }), 0, 0, false)); assert.ok(['vx', 'vy', 'vz', 'wx', 'wy'].every(k => Math.abs(P.ball[k]) < 2000), 'and leaves it at a sane speed');
  }
});
test('the backhand mirrors the stick', () => {
  const v = { fwd: 5, up: 0, right: 0 }, go = hand => { const c = ball(0, 0.95, 1.8, 0, 0, 4), k = vectors(racketFrom({ x: 0.7, y: 0, hand }, v, false), { role: 'bat', face: 1 }); strike(c, k.V, k.n); return c.vx; };
  assert.ok(go('fore') < -0.5 && Math.abs(go('fore') + go('back')) < 1e-9);
});
import { AI } from '../src/ai.js';
test('the computer goes after high and short returns', () => {
  const field = (vy, vz, wx) => { const p = new Pitch(() => {}, () => 0.5), ai = new AI('normal', () => 0.5), z = p.field.z; let swung = false; p.phase = 'return'; Object.assign(p.ball, ball(0.1, 1, 1.8, 0, vy, vz, wx)); p.touches = 1; for (let i = 0; i < 600 && p.phase !== 'dead'; i++) { p.update(1 / 60, { x: 0, y: 0 }, ai.input(p, p.field, 1 / 60)); swung ||= p.field.swing >= 0; } return { swung, moved: p.field.z - z }; };
  let short = 0;
  for (const [vy, vz, wx] of [[4, -3, 150], [5, -2.6, 100], [5.5, -2.4, 50]]) { const r = field(vy, vz, wx); if (r.moved > 0.1) short++; assert.ok(r.swung || r.moved > 0.1, `no reaction to ${vy}, ${vz}`); }
  assert.ok(short, 'it steps in for a ball dropping short');
});
test('the wind-up shows the serve that is coming, and each swing gives its own spin', () => {
  for (const kind of ['top', 'back', 'left', 'right']) {
    let spin = null; const p = new Pitch((t, d) => { if (t === 'hit' && !spin) spin = { x: p.ball.wx, y: p.ball.wy }; }, () => 0.5), ai = new AI('normal', () => 0.5); ai.plan(p); ai.kind = kind; ai.serveErr = 0;
    for (let i = 0; i < 400 && !spin; i++) p.update(1 / 60, { x: 0, y: 0 }, ai.input(p, p.field, 1 / 60));
    assert.ok(spin && p.wind, kind); assert.ok(Math.abs(p.wind.r.phi - p.served.r.phi) < 12 && p.wind.r.lat === p.served.r.lat, 'the swing shown is the swing made');
    if (kind === 'top') assert.ok(spin.x > 60); if (kind === 'back') assert.ok(spin.x < -60); if (kind === 'left') assert.ok(spin.y < -60); if (kind === 'right') assert.ok(spin.y > 60);
  }
});
import { readFileSync } from 'node:fs';
import { ZH } from '../src/text.js'; import { LESSONS } from '../src/lessons.js';
test('nothing on screen is missing its Chinese', () => {
  const eng = readFileSync('src/engine.js', 'utf8'), main = readFileSync('src/main.js', 'utf8'), html = readFileSync('src/index.html', 'utf8').split('<body')[1], miss = [];
  const need = s => { if (!(s in ZH)) miss.push(s); };
  for (const m of eng.matchAll(/this\.end\((.*)\);/g)) for (const q of m[1].matchAll(/'([A-Z][^']+)'/g)) need(q[1]);
  for (const m of main.matchAll(/\bL\('([^']+)'/g)) need(m[1]);
  for (const m of main.matchAll(/\? '([A-Z][^']{3,})'|: '([A-Z][^']{3,})'/g)) if (!/^(Key|Space|Escape)/.test(m[1] || m[2])) need(m[1] || m[2]);
  for (const m of html.matchAll(/>([^<>]*[A-Za-z]{2,}[^<>]*)</g)) { const s = m[1].trim(); if (!['PongBase', 'English'].includes(s) && s !== '<!--INN-->') need(s); }
  assert.deepEqual([...new Set(miss)], []);
  for (const l of LESSONS) for (const p of [l.name, l.how, l.goal, ...l.steps.map(s => s.say)]) assert.ok(p.length === 2 && /[\u4e00-\u9fff]/.test(p[0]) && !/[\u4e00-\u9fff]/.test(p[1]), p[1]);
});

test('the batter meets the ball anywhere along the line of sight, at any height', () => {
  const eye = { x: 0, y: 1.72, z: 3.75 }, shot = () => ({ r: { S: 5, phi: 10, lat: 0, pitch: 5, yaw: 0 }, assist: 'amateur' });
  const go = (b, at) => { const p = new Pitch(() => {}, () => 0.5); p.phase = 'serve'; p.near = p.far = 1; Object.assign(p.ball, b); const o = { x: 0, y: 0, touch: true, phys: true, assist: 'amateur', at, eye }; p.update(1 / 60, o, { x: 0, y: 0 }); p.update(1 / 60, { ...o, a: true, shot }, { x: 0, y: 0 }); for (let i = 0; i < 12 && p.phase === 'serve'; i++) p.update(1 / 60, o, { x: 0, y: 0 }); return p; };
  const table = go(ball(0, 1, 0.6, 0, 0.5, 3), { x: 0, y: 1, z: 0.7 }); assert.equal(table.phase, 'return', 'over the table'); assert.ok(table.bat.z < 1.3);
  assert.equal(go(ball(0, 1, 0.6, 0, 0.5, 3), { x: 0, y: 1.32, z: 2.2 }).phase, 'return', 'the depth pressed does not matter');
  assert.equal(go(ball(0, 2.3, 1.4, 0, 0, 2), { x: 0, y: 2.3, z: 1.5 }).phase, 'return', 'above head height');
  assert.notEqual(go(ball(0, 1, 0.6, 0, 0.5, 3), { x: 1.2, y: 1, z: 0.7 }).phase, 'return', 'but it has to be in line');
});

test('a miss is free, and the batter may keep swinging', () => {
  const eye = { x: 0, y: 1.72, z: 3.75 }, shot = () => ({ r: { S: 5, phi: 10, lat: 0, pitch: 5, yaw: 0 }, assist: 'amateur' }), idle = { x: 0, y: 0 };
  // times of the swings, game seconds from the bounce; the serve is a plain one that bounces 0.8 m past the net
  const go = (at, ...times) => { const p = new Pitch(() => {}, () => 0.5, 1); p.phase = 'serve'; p.near = 1; Object.assign(p.ball, ball(0, 1, -0.4, 0, 0.3, 5)); let left = 0; { const q = new Pitch(); q.phase = 'serve'; q.near = 1; Object.assign(q.ball, p.ball); while (!q.far) { q.tick(); left += 1 / 600; } }
    const o = { x: 0, y: 0, touch: true, phys: true, assist: 'amateur', at, eye }; let t = -left, n = 0; while (p.phase === 'serve' && t < 1) { const a = n < times.length && t >= times[n]; if (a) n++; p.update(1 / 120, { ...o, a, shot: a ? shot : undefined }, idle); t += 1 / 120; } return p; };
  const off = { x: 1.5, y: 1, z: 1.8 }, on = { x: 0, y: 1, z: 1.6 };
  const lots = go(off, -0.18, 0, 0.18); assert.equal(lots.why, 'Swing and a miss'); assert.equal(lots.call, 'strike', 'a good serve never returned is a strike'); assert.equal(go(off).why, 'No return');
  const w = new Pitch(); w.phase = 'serve'; w.near = w.far = 1; w.whiff(w.bat); assert.equal(w.call, null, 'the miss is no call'); w.judge('bat-side'); assert.equal(w.call, 'ball', 'a short serve stays a ball');
  assert.equal(go(on, -0.18, 0.15).phase, 'return', 'the second swing connects'); assert.equal(go(on, -0.36, -0.18, 0.15).phase, 'return', 'or the third');
});

test('the height of the press sets the height of the serve', () => {
  for (const [y, want] of [[1.25, 1.25], [1.02, 1.02], [0.9, 0.9], [3, 1.3], [0.2, 0.82]]) {
    const P = new Pitch(() => {}, () => 0.5), o = { x: 0, y: 0, touch: true, phys: true, assist: 'amateur', at: { x: 0, y: 1, z: -1.6 } }, idle = { x: 0, y: 0 }; let from = null;
    P.update(1 / 60, idle, { ...o, a: true }); o.at = { x: 0, y, z: -1.6, serve: true };
    for (let i = 0; i < 500 && P.phase === 'toss'; i++) { const c = P.cue(P.field), go = c != null && c <= 0.004; P.update(1 / 240, idle, go ? { ...o, a: true, shot: () => ({ r: { S: 4, phi: 10, lat: 0, pitch: 15, yaw: 0 }, assist: 'amateur' }) } : o); if (P.served) from = P.served.y; }
    assert.ok(Math.abs(from - want) < 0.04, `pressed ${y}, struck at ${from}`);
  }
});
test('a press above a ball that is already falling takes it as high as it still can', () => {
  const P = new Pitch(() => {}, () => 0.5), o = { touch: true, phys: true, x: 0, y: 0, at: { x: 0, y: 1.3, z: -1.6, serve: true } }; P.phase = 'toss'; P.ball.y = 1.1; P.ball.vy = -2; P.update(1 / 240, { x: 0, y: 0 }, o);
  assert.ok(P.tossY > 0.85 && P.tossY < 1 && P.cue(P.field) > 0);
});

test('a swipe sends the racket the way the finger went', () => {
  const up = swiped('mid', 0, 1, false).v, fast = swiped('mid', 0, 2, false).v, side = swiped('mid', 1, 1, false).v, back = swiped('mid', 0, -2, false).v;
  assert.ok(fast.fwd > up.fwd && up.right === 0 && side.right > 1 && swiped('mid', -1, 1, false).v.right < -1); assert.ok(back.fwd > 0 && back.fwd < 2, 'pulling back is only a soft touch');
  assert.ok(swiped('close', 0, 1, false).v.up > up.up && swiped('open', 0, 1, false).v.up < 0);
});
test('a swipe hits the ball only after its bounce, and a toss only as it falls', () => {
  const go = (far, vy, phase, role) => { const P = new Pitch(() => {}, () => 0.5); P.phase = phase; P.far = far; P.near = 1; Object.assign(P.ball, ball(0, 1.05, role === 'bat' ? 1 : -1.6, 0, vy, role === 'bat' ? 4 : 0)); const s = swiped('mid', 0, 0.8, phase === 'toss');
    const o = { x: 0, y: 0, touch: true, phys: true, swipe: true, assist: 'beginner', hit: { off: 0.2, shot: () => ({ r: racketFrom(s.stick, s.v, phase === 'toss'), assist: SWIPE.beginner[phase === 'toss' ? 'serve' : 'hit'] }) } }, idle = { x: 0, y: 0 };
    P.update(1 / 240, role === 'bat' ? o : idle, role === 'bat' ? idle : o); return P.phase; };
  assert.equal(go(0, 0, 'serve', 'bat'), 'serve'); assert.equal(go(1, 0, 'serve', 'bat'), 'return'); assert.equal(go(0, 1, 'toss', 'field'), 'toss'); assert.equal(go(0, -2, 'toss', 'field'), 'serve');
});

test('the power slider is the speed toward the net, and the swipe is the speed across it', () => {
  const still = pushed(0.5, 0, 0, false), up = pushed(0.5, 0, 1, false), side = pushed(0.5, -1, 0, false), hard = pushed(1, 0, 1, false);
  assert.ok(still.fwd > 0 && still.up === 0 && still.right === 0); assert.ok(up.fwd === still.fwd && side.fwd === still.fwd, 'a swipe never changes the forward speed');
  assert.ok(up.up > 1 && up.right === 0 && side.right < -1 && side.up === 0); assert.ok(hard.fwd > up.fwd && hard.up === up.up, 'the slider never changes the swipe');
});
test('with no finger down a player stands where they stepped to', () => {
  const p = new Pitch(); p.phase = 'ready'; const still = { x: 0, y: 0, a: false, b: false }; for (let i = 0; i < 60; i++) p.update(1 / 60, { ...still, touch: true, phys: true, stand: 0.7625 }, still);
  assert.ok(Math.abs(p.bat.x - 0.7625) < 0.01, String(p.bat.x));
});
