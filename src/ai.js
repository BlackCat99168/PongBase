// The computer player. It gets the same buttons as a person, with slow reactions and imperfect timing.
import { choose, chooseServe } from './racket.js';
import { step, DT } from './physics.js';
import { TOSS_Y, TOSS_FALL } from './engine.js';
export const LEVELS = {
  // hand: how far off it holds the racket face, degrees.
  // spin: how much it puts on a serve, rad/s. side: share of serves with sidespin. pace: serve speed it goes for, m/s.
  // timing: spread in real seconds. see: how far off it judges the ball, metres. react: seconds.
  easy:   { timing: 0.105, see: 0.24, react: 0.4,  chase: 0.55, hand: 1.1, power: 0.3,  wait: 1.3, spin: 90, side: 0.12 },
  normal: { timing: 0.075, see: 0.17, react: 0.32, chase: 0.35, hand: 0.6, power: 0.5, wait: 1.1, spin: 140, side: 0.25, pace: 6.5 },
  // the tutorial's machine: serves exactly what it is told
  coach:  { timing: 0, see: 0, react: 0.3, chase: 0, hand: 0, power: 0, wait: 1.1, spin: 110, side: 0 },
  hard:   { timing: 0.048, see: 0.11, react: 0.25, chase: 0.15, hand: 0.25, power: 0.65,  wait: 0.9, spin: 200, side: 0.34, pace: 8 },
};
export class AI {
  constructor(level = 'normal', rand = Math.random) { this.k = LEVELS[level] || LEVELS.normal; this.rand = rand; }
  gauss() { return Math.sqrt(-2 * Math.log(this.rand() + 1e-9)) * Math.cos(2 * Math.PI * this.rand()); }
  pick(...list) { return list[Math.floor(this.rand() * list.length)]; }
  plan(pitch) {
    const k = this.k, s = k.timing * pitch.slow;
    this.pitch = pitch; this.t = 0; this.seen = 0;
    this.err = this.gauss() * s; this.serveErr = this.gauss() * s * 0.6; this.off = this.gauss() * k.see; this.read = null;
    this.x = this.pick(-1, 0, 1); this.y = this.pick(-1, 0, 0, 1, 1); this.kind = this.rand() < k.side ? this.pick('left', 'right') : this.pick('top', 'back'); this.wind = null;
    this.spot = (this.rand() - 0.5) * 1.1; this.aim = this.pick(-1, 0, 1); this.big = this.rand() < k.power;
    this.bites = this.rand() < k.chase;                    // will it swing at a serve that would bounce twice?
  }
  // It decides what it wants, works out the racket for it, then holds that racket a little wrong.
  shake(r, m = 1) { const h = this.k.hand * m; return { r: { ...r, pitch: r.pitch + this.gauss() * h, yaw: r.yaw + this.gauss() * h * 1.3, S: r.S * (1 + this.gauss() * h * 0.012) } }; }
  serve = (b, p) => this.shake(this.pickServe(b, p), 0.6);
  pickServe(b, p) { return chooseServe(b, p, this.kind, this.x * p.face * (this.y < 0 ? 0.25 : 0.5), [0.38, 0.8, 1.05][this.y + 1], this.k.spin, this.y < 0, this.wind?.r, this.k.pace); }
  stroke = (b, p) => this.shake(p.role === 'bat'
    ? choose(b, p, this.aim * 0.5, this.big ? -1.12 : -0.9, this.big ? 9.5 : 6, this.big ? 50 : 32)
    : choose(b, p, this.aim * 0.3, 0.7, 4, 25));
  input(pitch, p, dt) {
    if (pitch !== this.pitch) this.plan(pitch);
    const i = { x: 0, y: 0, a: false, b: false, phys: true }, go = (d, slack) => Math.abs(d) > slack ? Math.sign(d) : 0;
    this.t += dt;
    if (p.role === 'field' && pitch.phase === 'ready') { i.x = go((this.spot - p.x) * p.face, 0.06); if (this.t > this.k.wait) i.a = true; return i; }
    if (p.role === 'field' && pitch.phase === 'toss') {
      // it knows its serve as the ball goes up, so the wind-up on screen is the start of the real swing
      this.wind = this.wind || { r: this.pickServe({ ...pitch.ball, y: TOSS_Y, vy: TOSS_FALL }, p), err: this.serveErr }; pitch.wind = this.wind;
      const c = pitch.cue(p); i.x = this.x; i.y = this.y;
      if (c != null && c <= this.serveErr) { i.a = true; i.shot = this.serve; }
      return i;
    }
    if (pitch.phase !== (p.role === 'bat' ? 'serve' : 'return')) return i;
    if ((this.seen += dt) < this.k.react) return i;
    const c = pitch.crossing(p);
    if (p.role === 'bat') {
      if (!this.bites && this.short(pitch)) return i;
      if (pitch.far && (!c || c.y < 0.7)) i.y = 1;
    }
    if (p.role === 'field') {
      const m = this.meet(pitch, p, c), dz = m.z - p.z; i.y = go(dz, 0.03);
      // on the way to a ball it cannot play from here, so keep running and do not swing yet
      if (!c || c.y > 1.75 || c.y < 0.45) { i.x = go((m.x + this.off - p.x) * p.face, 0.07); return i; }
    }
    if (!c) return i;
    const d = (c.x + this.off - p.x) * p.face; i.x = go(d, 0.07);
    const cue = pitch.cue(p); i.hand = (c.x - p.x) * p.face < -0.12 ? 'back' : 'fore';
    if (cue != null && cue <= this.err && p.swing < 0) {
      i.shot = this.stroke; i[p.role === 'field' && Math.abs(d) > 0.32 ? 'b' : 'a'] = true;
    }
    return i;
  }
  // Where to stand to field the ball. It stays on its line when the ball comes through at a playable height;
  // otherwise it steps in to a ball dropping short, or back to let a high one come down.
  meet(pitch, p, c) {
    if (this.read === pitch.touches) return this.spotTo;
    this.read = pitch.touches;
    if (c && c.y > 0.6 && c.y < 1.6) return this.spotTo = { x: c.x, z: p.z };
    const b = { ...pitch.ball }; let far = pitch.far, best = null, score = 1e9, last = b;
    for (let n = 1; n < 2400; n++) {
      const e = step(b); if (e === 'field-side' && far++ || e && e !== 'field-side' && e !== 'net') break;
      if (!far || n % 6) continue;
      last = { x: b.x, z: b.z };
      if (b.z > -1.1 || b.z < -3.2 || b.y < 0.6 || b.y > 1.6) continue;
      const late = Math.max(0, Math.max(Math.abs(b.x - p.x) - 0.2, Math.abs(b.z - p.z) * 1.25) / 1.7 + 0.12 - n * DT);
      const s = late * 20 + Math.abs(b.z - p.z) + Math.abs(b.y - 1.05) * 0.8;
      if (s < score) { score = s; best = { x: b.x, z: b.z }; }
    }
    return this.spotTo = best || { x: last.x, z: Math.max(-3.2, Math.min(-1.1, last.z)) };      // out of reach: run for it anyway
  }
  short(pitch) { if (this.judged !== pitch.touches) { this.judged = pitch.touches; this.isShort = pitch.willDoubleBounce(); } return this.isShort; }
}
