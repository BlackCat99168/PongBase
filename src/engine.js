// One pitch at a time: turns two players' buttons into ball flight and an umpire's call.
import { T, DT, ball, step, fly, aim, aimServe, strike } from './physics.js';
import { vectors, assist, hold, side, ASSIST } from './racket.js';

export const SLOW = 0.55;               // game time runs at 55% of real time, so people can react
export const SWING = 0.22, SWEET = 0.10; // seconds from pressing to the end of the swing / to perfect contact
const MOVE = 3.2, CHASE = 1.7, TOSS_VY = 3.2, TOSS_FROM = 0.98;
// how far a swing glides toward the ball, and how far off-centre it can still touch it
// Touch players hit by letting go, so the ball is met this soon after; the rest of the swing is follow-through.
export const LET_GO = 0.02;
// A touch batter's racket runs from behind the player to the net along the line of sight through the pressed point, this
// quickly, and strikes the ball wherever it meets it: over the table or behind it, at any height.
const BACK = 2.8, SWEEP = 0.06, EYE = { y: 1.72, z: 3.75 }, SOFT = 0.2;      // SOFT: seconds off the chosen moment that count as badly timed
const GLIDE = { bat: [0.2, 0.2], field: [0.1, 0.35] }, TOUCH = { bat: [0.34, 0.34], field: [0.26, 0.34] };
export const TOSS_Y = 1.02;             // height at which the pitcher strikes the toss, unless the finger asks for another
export const SERVE_LOW = 0.82, SERVE_HIGH = 1.3;      // the toss rises to 1.5
export const TOSS_FALL = -Math.sqrt(TOSS_VY ** 2 - 2 * 9.81 * (TOSS_Y - TOSS_FROM));      // how fast it is falling at TOSS_Y

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// role 'bat' stands at +z facing -z, role 'field' at -z facing +z. face maps screen right to world x.
const mkPlayer = role => ({
  role, face: role === 'bat' ? 1 : -1,
  x: role === 'bat' ? 0.15 : 0, z: role === 'bat' ? 1.85 : -1.75, y: 0.98,
  swing: -1, kind: 0, cool: 0, hit: false,
});

// input per player: { x: -1..1, y: -1..1, a: pressedNow, b: pressedNow }
// Players on real racket physics (touch, and the computer) send phys: true and, on a swing,
// shot: (ball, player, pitch) => { r: racket state, assist: 'beginner' | 'amateur' | 'expert' | 'master' } (see racket.js).
// Touch players also send touch: true, at: {x, y, z} where the finger pressed, eye: {x, y, z} where they look from, stick: {x, y}, and stand: the x they have stepped to.
export class Pitch {
  constructor(emit = () => {}, rand = Math.random, slow = SLOW) {
    this.emit = emit; this.rand = rand; this.slow = slow;
    this.bat = mkPlayer('bat'); this.field = mkPlayer('field');
    this.ball = ball(0, TOSS_FROM, -1.6);
    this.phase = 'ready';               // ready > toss > serve > return > relay > dead
    this.near = 0; this.far = 0;        // table bounces since the last strike of the ball
    this.heat = 0; this.call = null; this.why = '';
    this.acc = 0; this.now = 0; this.touches = 0; this.tossT = 0; this.tossY = TOSS_Y; this.tossAt = null;
  }

  // dt in real seconds
  update(dt, inBat, inField) {
    const g = dt * this.slow;
    this.control(this.bat, inBat, g); this.control(this.field, inField, g);
    this.acc += g;
    while (this.acc >= DT) { this.acc -= DT; this.tick(); }
  }

  control(p, i, g) {
    const serving = p.role === 'field' && (this.phase === 'ready' || this.phase === 'toss');
    p.cool = Math.max(0, p.cool - g);
    p.hold = i; p.touch = !!i.touch; p.sweeps = p.touch && p.role === 'bat' && !i.swipe; p.phys = !!i.phys; p.level = i.assist || null;
    if (serving && this.phase === 'toss' && i.at?.serve && i.at !== this.tossAt) this.aimToss(i.at);
    if (i.stick) { p.tilt = hold(i.stick, serving); p.hand = i.stick.hand; } else if (i.hand) p.hand = i.hand;
    const speed = p.role === 'field' && this.phase === 'return' ? CHASE : MOVE;
    if (p.swing < 0) {
      if (!(serving && this.phase === 'toss')) p.x = clamp(p.x + i.x * p.face * speed * g, serving ? -0.7 : -1.7, serving ? 0.7 : 1.7);
      if (p.sweeps && !i.at && this.phase !== 'serve') p.z += clamp(1.85 - p.z, -3 * g, 3 * g);      // step back after reaching in
      if (i.touch) {
        if (!i.at && i.stand != null && !(serving && this.phase === 'toss')) { const s = serving ? clamp(i.stand, -0.7, 0.7) : i.stand; p.x += clamp(s - p.x, -9 * g, 9 * g); }      // no finger down: stand where the player stepped to
        // the racket goes to where the finger pressed
        const top = (p.role === 'field' && this.phase === 'return' ? 5 : 9) * g;
        if (i.at && !(serving && this.phase === 'toss')) p.x += clamp(clamp(i.at.x, serving ? -0.7 : -2.1, serving ? 0.7 : 2.1) - p.x, -top, top);
        // with no finger down, step in to a ball that would drop before it got here, so there is always a ring to aim for
        if (!i.at && p.role === 'bat' && this.live(p)) { const c = this.crossing(p); if (!c || c.y < 0.6) p.z = Math.max(this.wide(this.ball.x + this.ball.vx * 0.2) ? 0.35 : 1.15, p.z - 4 * g); }
        if (i.at && !serving) p.z += clamp((p.role === 'bat' ? clamp(i.at.z, 0.1, 2.6) : clamp(i.at.z, -3.2, this.wide(i.at.x) ? -0.2 : -1.1)) - p.z, -top, top);
      } else if (!serving) {
        // up on the stick is toward the net for both players
        const f = p.role === 'bat' ? -1 : 1;
        p.z += f * i.y * speed * 0.8 * g;
        p.z = p.role === 'bat' ? clamp(p.z, 1.1, 2.6) : clamp(p.z, -3.2, p.phys ? -1.1 : -1.5);
      }
    }
    if (i.hit) this.direct(p, i.hit);
    if (i.a || i.b) this.press(p, i.b ? 1 : 0, serving, i.shot);
  }

  press(p, kind, serving, shot) {
    if (serving) {
      if (this.phase === 'ready') {
        if (p.touch && p.hold.at) { p.x = clamp(p.hold.at.x, -0.7, 0.7); this.ball.x = p.x - 0.05; }     // serve from where the finger tapped
        this.phase = 'toss'; this.tossT = 0; this.ball.vy = TOSS_VY; this.emit('toss');
      } else if (p.phys) {
        // the racket meets the ball SWEET after the swipe starts, so the path can be read by then
        if (shot && p.swing < 0 && !p.hit) { p.swing = p.touch ? SWEET - LET_GO : 0; p.glide = null; p.shot = shot; p.serve = true; this.emit('swing', p); }
      } else this.strikeServe(p, kind);
      return;
    }
    if (p.swing >= 0 || p.cool > 0 || p.hit || p.phys && !shot) return;
    p.shot = shot || null; p.early = !this.far;
    p.swing = p.touch ? SWEET - LET_GO : 0; p.kind = kind; p.glided = 0; this.emit('swing', p);
    if (p.sweeps) { p.glide = null; return; }
    // fairly generous: glide toward a ball that is within reach
    const cross = this.crossing(p);
    if (cross) p.glide = cross.x; else p.glide = p.touch && this.live(p) ? this.ball.x : null;    // a slightly late release still reaches

  }

  // The finger's height is where the racket meets the toss. If the ball is already on its way down past there, as high as is still possible.
  aimToss(at) {
    this.tossAt = at; const b = this.ball, t = 0.08, v = b.vy - 9.81 * t, y = b.y + b.vy * t - 9.81 * t * t / 2;
    this.tossY = at.y = Math.max(SERVE_LOW, Math.min(at.y, SERVE_HIGH, v < 0 ? y : 9));
  }
  // Simple controls: the racket under the finger has just met the ball. off: 0 in the middle of the racket, -1 or 1 at its edge.
  open(p) {
    const b = this.ball; if (p.hit) return false;
    if (p.role === 'field' && this.phase === 'toss') return b.vy < 0 && b.y < SERVE_HIGH && b.y > T.y;
    if (this.live(p) && b.vy > 0 && b.y < T.y + 0.11) return false;      // straight off the table it is too low to clear the net, so let it rise first
    return this.live(p) && (p.role === 'bat' || b.y < 1.95 && b.y > 0.2 && b.z > -3.3);
  }
  direct(p, { shot, off }) {
    if (!this.open(p)) return;
    const b = this.ball; p.swing = SWEET; p.hit = true; p.glide = null; p.shot = shot; p.x = b.x; p.y = b.y; this.emit('swing', p);
    if (this.phase === 'toss') return this.racketServe(p, shot, 0);
    p.tip = { x: b.x, y: b.y, z: b.z };
    if (this.swingRacket(p, shot, off * 0.6, Math.abs(off) * 0.8, false)) this.struck(p, off * 0.59);      // off the middle, the face twists and helps less
  }
  // Seconds from now until the falling ball passes tossY (negative once it has passed).
  tossDue() {
    const b = this.ball, d = b.vy * b.vy + 2 * 9.81 * (b.y - this.tossY);
    return d < 0 ? 0.5 : (b.vy + Math.sqrt(d)) / 9.81;
  }

  strikeServe(p, kind, shot) {
    const b = this.ball;
    if (this.tossT < 0.12 && !shot) return;
    const e = -this.tossDue();              // negative = early, positive = late
    p.swing = SWEET; p.kind = kind; p.hit = true;
    if (shot) return this.racketServe(p, shot, e);
    if (Math.abs(e) > 0.16) { this.emit('whiff', p); this.phase = 'fault'; return; }
    const h = p.hold, from = { x: b.x, y: Math.max(b.y, 0.86), z: b.z };
    const tx = clamp(h.x * p.face * (h.y < 0 ? 0.35 : 0.55) + p.x * 0.1, -0.62, 0.62);
    const short = h.y < 0, deep = h.y > 0;
    // forward = deep, back = short enough to bounce twice if the batter lets it go
    const s = kind === 0
      ? aimServe(from, tx, short ? 0.42 : deep ? 1.14 : 0.9, { top: short ? -90 : deep ? 160 : 140 })
      : aimServe(from, tx, short ? 0.36 : deep ? 1.1 : 0.85, { top: -50, side: (h.x ? h.x * p.face : -1) * (short ? 60 : 150) });
    const q = Math.max(0, Math.abs(e) - 0.03) / 0.1, r = () => this.rand() - 0.5;
    Object.assign(b, s);
    b.vx += r() * q * 1.6;
    b.vz *= 1 + (e > 0 ? 0.2 : 0.3) * q + r() * q * 0.08;
    b.vy += (e > 0 ? 0.35 : 0.7) * q;
    this.served = { at: this.now, r: kind === 0 ? { phi: short ? -10 : 35, lat: 0, pitch: short ? -15 : 22, yaw: 0 } : { phi: -20, lat: 50 * Math.sign(b.wy || 1) * p.face, pitch: -20, yaw: 0 }, x: from.x, y: from.y, z: from.z };
    this.touches++; this.near = this.far = 0; this.phase = 'serve'; this.pitchKind = kind;
    this.emit('hit', { p, power: 0.5, grade: grade(q) });
  }

  racketServe(p, shot, e) {
    // where, when and with what racket the serve was struck, for the picture
    this.served = { at: this.now, r: this.wind?.r || null, x: this.ball.x, y: this.ball.y, z: this.ball.z };
    const ok = Math.abs(e) <= 0.16 && this.swingRacket(p, shot, 0, 0, true); if (ok) this.served.r = p.used;
    if (!ok) { this.emit('whiff', p); this.phase = 'fault'; return; }
    this.touches++; this.near = this.far = 0; this.phase = 'serve'; this.pitchKind = 0;
    this.emit('hit', { p, power: 0.5, grade: Math.abs(e) < 0.03 ? 'Perfect' : 'Good', phys: true });
  }
  // The only thing that moves the ball here is the racket. Early or late contact happens at a different
  // point of the swing arc, so the face has turned and slowed; off-centre contact is deadened.
  swingRacket(p, shot, err, off, serve) {
    const b = this.ball, q = shot(b, p, this), sponge = 0.72 * (1 - 0.4 * off * off);
    let r = { ...q.r, yaw: q.r.yaw + err * 16 * side(p.hand), S: q.r.S * (1 - 0.3 * Math.min(1, Math.abs(err))) };
    r = assist(b, r, p, serve, q.assist, sponge, (1 - 0.5 * Math.min(1, Math.abs(err))) * (this.phase === 'return' ? 0.8 : 1));   // less help in the field, or nothing would ever drop
    const { V, n } = vectors(r, p); p.used = r;
    return strike(b, V, n, sponge) || strike(b, V, { x: -n.x, y: -n.y, z: -n.z }, sponge);      // tilted almost flat, the ball can meet the other side of the racket
  }

  wide(x) { return Math.abs(x) > 0.85; }   // beside the table, where the racket may come forward of the end line

  // Time and place where the ball next passes this player's line, if it does.
  crossing(p) {
    const b = this.ball, coming = p.role === 'bat' ? b.vz > 0.3 : b.vz < -0.3;
    if (!coming) return null;
    // the path only changes when something touches the ball, so remember it until then
    const key = this.touches + p.role + p.z.toFixed(3);
    if (p.cacheKey !== key) {
      p.cacheKey = key; p.cache = null;
      const c = { ...b }, mine = p.role === 'bat' ? 'bat-side' : 'field-side'; let far = this.far;
      for (let t = 0; t < 3; t += DT) {               // a lob can hang for well over a second
        if (p.role === 'bat' ? c.z >= p.z : c.z <= p.z) { p.cache = { at: this.now + t, x: c.x, y: c.y }; break; }
        const e = step(c); if (e === 'net' || e === 'floor' || e === 'fence' || e === mine && ++far > 1) break;      // a second bounce ends the play
      }
    }
    const k = p.cache;
    return k && k.at >= this.now - DT ? { t: k.at - this.now, x: k.x, y: k.y } : null;
  }

  // Where the line of sight through the pressed point is at depth z.
  line(p, z) {
    const a = p.hold.at, e = p.hold.eye || { x: p.x * 0.55, ...EYE }, k = (z - e.z) / Math.min(-0.2, a.z - e.z);
    return { x: e.x + (a.x - e.x) * k, y: e.y + ((a.y ?? 0.95) - e.y) * k, z };
  }
  // When the ball, once it has bounced, comes closest to that line. The path is remembered until something touches the ball.
  meet(p) {
    const a = p.hold.at, e = p.hold.eye, key = [this.touches, a.x, a.y, a.z, e?.x].join();
    if (p.meetKey !== key) {
      p.meetKey = key; p.met = null; const c = { ...this.ball }; let far = this.far, best = 1e9;
      for (let t = 0; t < 2; t += DT) {
        if (far === 1) { const q = this.line(p, c.z), d = Math.hypot(c.x - q.x, c.y - q.y); if (d < best) { best = d; p.met = { at: this.now + t, d }; } }
        const ev = step(c); if (ev === 'bat-side' ? ++far > 1 : ev && ev !== 'field-side' || c.z > BACK) break;
      }
    }
    return p.met && { t: p.met.at - this.now, d: p.met.d };
  }
  // Time and place where a served ball, after its bounce, is z metres past the net.
  pathAt(z) {
    const c = { ...this.ball }; let far = this.far;
    for (let t = 0; t < 2; t += DT) { if (far === 1 && c.z >= z) return { t, x: c.x, y: c.y, z: c.z }; const e = step(c); if (e === 'bat-side') { if (++far > 1) return null; } else if (e && e !== 'field-side') return null; }
    return null;
  }
  // May a touch player's release count as a swing yet? Before that it was only placing the racket.
  swingable(p) {
    if (!p.sweeps) { const c = this.cue(p); return c == null ? this.live(p) : c <= (this.phase === 'toss' ? 0.15 : 0.22); }
    return this.phase === 'serve';      // a miss is free, so any release is a swing
  }

  live(p) { return p.role === 'bat' ? this.phase === 'serve' && this.far === 1 : this.phase === 'return' && this.far === 1; }

  tick() {
    this.now += DT;
    const b = this.ball, f = this.field;
    if (this.phase === 'ready') {
      b.x = f.x - 0.05; b.z = -1.6; b.y = 1.0; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
      f.y = 0.98;
      return;
    }
    for (const p of [this.bat, f]) this.tickSwing(p);
    if (this.phase === 'toss' || this.phase === 'fault') {
      this.tossT += DT; b.vy -= 9.81 * DT; b.y += b.vy * DT;
      if (b.y < 0.05) { b.vy = Math.abs(b.vy) * 0.5; if (this.phase !== 'dead') this.end('hbp', this.phase === 'fault' ? 'Missed the toss' : 'Dropped the toss'); }
      return;
    }
    const e = step(b);
    if (e) { this.touches++; this.emit('bounce', { e, ball: b }); if (this.phase !== 'dead') this.judge(e); }
    if (this.phase === 'dead') return;
    // a ball that has gone out of play without another event
    if (this.phase === 'serve' && b.z > 5) this.judge('floor');
    for (const p of [this.bat, f]) this.tryContact(p);
  }

  tickSwing(p) {
    const cross = this.live(p) ? this.crossing(p) : null;
    const held = p.sweeps && p.hold.at, wantY = this.phase === 'toss' && p.role === 'field' && p.touch ? this.tossY : held ? p.hold.at.y ?? 0.95 : cross && cross.t < 0.25 ? clamp(cross.y, 0.4, p.role === 'bat' ? 2.6 : 1.7) : 0.98;
    p.y += (wantY - p.y) * 0.05;
    if (p.swing < 0) { p.tip = null; return; }
    p.swing += DT;
    if (held && !p.hit) p.tip = this.line(p, Math.max(0.12, this.front(p)));
    if (p.serve && p.swing >= SWEET) { p.serve = false; if (this.phase === 'toss') this.strikeServe(p, 0, p.shot); }
    if (p.glide != null && !p.hit && p.swing < SWEET) {
      const left = (p.level ? ASSIST[p.level].glide : GLIDE[p.role][p.kind]) - p.glided, d = clamp(p.glide - p.x, -left, left), s = clamp(d, -1, 1) * Math.min(1, DT / Math.max(DT, SWEET - p.swing));
      p.x += s; p.glided += Math.abs(s);
    }
    if (p.swing > SWING) {
      p.swing = -1; p.cool = p.role === 'bat' && !p.hit ? 0.03 : 0.16; p.glide = null;
      if (!p.hit) this.whiff(p);
      p.hit = false;
    }
  }

  // A miss costs nothing by itself. The batter may swing again until the ball is hit or dead, and the pitch is judged then.
  whiff(p) { p.missed = true; this.emit('whiff', p); }

  front(p) { return BACK - (p.swing - SWEET + LET_GO) / SWEEP * BACK; }     // how far forward the sweeping racket has come
  sweepContact(p) {
    const b = this.ball; if (this.front(p) > b.z || b.z > BACK) return;
    const q = this.line(p, b.z), d = Math.hypot(b.x - q.x, b.y - q.y), reach = ASSIST[p.level || 'amateur'].touch; if (d > reach) return;
    const m = this.meet(p), err = clamp((m ? m.t : 0) / SOFT, -1, 1);      // + = let go before the ball got to the chosen point
    p.hit = true; p.x = b.x; p.y = b.y; p.z = clamp(b.z, 0.1, 2.6); p.tip = { x: b.x, y: b.y, z: b.z };
    if (this.swingRacket(p, p.shot, err, d / reach, false)) this.struck(p, err);
  }

  tryContact(p) {
    if (p.swing < 0 || p.hit || !this.live(p)) return;
    if (p.sweeps && p.shot && p.hold.at) return this.sweepContact(p);
    const b = this.ball, past = (p.role === 'bat' ? 1 : -1) * (b.z - p.z);
    // reached the paddle line, or just beyond it for a slightly late press
    if (past < 0 || past > Math.abs(b.vz) * 0.05 + 0.04) return;
    const dx = Math.abs(b.x - p.x), reach = p.level ? ASSIST[p.level].touch : TOUCH[p.role][p.kind];
    if (dx > reach || p.role === 'field' && (b.y > 1.95 || b.y < 0.2)) return;      // the batter may reach any height
    const late = past / Math.max(1, Math.abs(b.vz));
    const err = (p.swing - late - SWEET) / 0.1;             // + = swung early, - = late
    // a cleanly struck ball gives the fielder a smaller window
    if (p.role === 'field' && Math.abs(err) > 0.75 - 0.3 * this.heat) return;
    p.hit = true;
    if (p.shot) {
      if (this.swingRacket(p, p.shot, err, dx / reach, false)) this.struck(p, err);
      return;
    }
    const pace = Math.hypot(b.vx, b.vz);
    this.stroke(p, err, dx, pace);
  }
  struck(p, err) {
      const b = this.ball, bat = p.role === 'bat', a = Math.abs(err);
      if (bat) this.heat = clamp((Math.hypot(b.vx, b.vy, b.vz) - 6.5) / 5, 0, 1);
      this.near = this.far = 0; this.touches++; this.phase = bat ? 'return' : 'relay';
      this.emit('hit', { p, power: clamp(p.used.S / 9, 0.4, 1), grade: a < 0.25 ? 'Perfect' : a < 0.6 ? 'Good' : 'Off', err, phys: true });
  }

  stroke(p, err, dx, pace) {
    const b = this.ball, bat = p.role === 'bat', dir = bat ? -1 : 1, h = p.hold;
    const from = { x: b.x, y: b.y, z: b.z };
    let mag = Math.max(0, Math.abs(err) - (bat ? 0.25 : 0.18));
    let hard = bat ? (this.pitchKind ? 1.25 : 1) * (0.8 + pace * 0.05) : 0.6 + pace * 0.17;
    const kind = p.kind;
    if (bat && kind) hard *= 1.35;                         // power swings punish bad timing
    if (!bat && kind) hard *= 1.35;                        // so do diving stops
    if (!bat) hard += Math.max(0, b.y - 1.05) + this.heat * 0.5;             // high balls are awkward to take
    const wide = Math.max(0, dx - 0.15) * 0.9;
    const q = mag * hard + (kind && !bat ? wide * 0.5 : wide);
    const low = Math.max(0, 0.72 - b.y);                   // digging the ball out below table height
    const tx = clamp(h.x * p.face * 0.6 + this.rnd() * 0.1, -0.68, 0.68);
    if (bat) this.heat = clamp(1 - q * 2.5, 0, 1);
    let s;
    if (bat) {
      const zip = clamp(1 - q * 0.5 - low * 0.6, 0.5, 1);
      s = kind === 0
        ? aim(from, tx, -0.92 - this.rand() * 0.18, 10.5 * zip, { top: 320 * zip })
        : aim(from, tx, -1.12, 7.6 * zip, { top: 470 * zip }, 0.12);
    } else s = aim(from, tx * 0.8, 0.75, kind ? 5 : 7, { top: 150 });
    // mistimed: early drags the ball down and across, late pops it up and leaks it wide
    const turn = -Math.sign(err) * p.face * q * 0.24 + this.rnd() * q * 0.15;
    const c = Math.cos(turn), sn = Math.sin(turn), vx = s.vx * c - s.vz * sn, vz = s.vx * sn + s.vz * c;
    s.vx = vx; s.vz = vz;
    s.vy += (err > 0 ? -1 : 1) * q * (bat ? 1.5 : 1.7) + this.rnd() * q * 0.5;
    Object.assign(b, s);
    this.near = this.far = 0; this.touches++;
    this.phase = bat ? 'return' : 'relay';
    this.emit('hit', { p, power: bat ? (kind ? 1 : 0.75) : 0.6, grade: grade(q), err });
  }
  // Would this serve bounce twice on the batter's side if left alone?
  willDoubleBounce() {
    const c = { ...this.ball }; let n = this.far;
    for (let t = 0; t < 2; t += DT) { const e = step(c); if (e === 'bat-side' && ++n > 1) return true; if (e === 'floor' || e === 'net') return false; }
    return false;
  }
  rnd() { return (this.rand() - 0.5) * 2; }

  judge(e) {
    const s = this.phase;
    if (s === 'serve') {
      // a net touch is settled by where the ball comes down: across it is a ball, anywhere else the serve has failed
      if (e === 'net') { this.netTouch = true; return; }
      if (e === 'field-side') { if (++this.near > 1) this.end('hbp', this.netTouch ? 'Serve into the net' : 'Serve never crossed the net'); return; }
      if (e === 'bat-side') {
        if (!this.near) return this.end('hbp', 'Serve skipped the pitcher’s side');
        if (this.netTouch) return this.end('ball', 'Serve clipped the net');
        if (++this.far > 1) return this.end('ball', 'Double bounce');
        return;
      }
      return this.far ? this.end('strike', this.bat.missed ? 'Swing and a miss' : 'No return') : this.end('hbp', this.netTouch ? 'Serve into the net' : 'Serve missed the table');
    }
    if (s === 'return') {
      if (e === 'net') { this.netted = true; return; }
      if (e === 'field-side') { if (++this.far > 1) this.end('single', 'Dropped in front of the fence'); return; }
      if (!this.far) return this.end('strike', this.netted ? 'Return into the net' : e === 'bat-side' ? 'Return fell short' : 'Return missed the table');
      if (e === 'over') return this.end('homer', 'Over the fence');
      if (e === 'fence') return this.end('double', 'Off the fence on the fly');
      return this.end('single', 'Landed in front of the fence');
    }
    if (s === 'relay') {
      if (e === 'net') { this.relayNet = true; return; }
      if (e === 'bat-side') return this.end('caught', 'Fielder returned it');
      this.end('single', this.relayNet ? 'Fielding error into the net' : 'Fielding error, missed the table');
    }
  }

  end(call, why) {
    if (this.call) return;
    this.phase = 'dead'; this.call = call; this.why = why;
    this.emit('call', { call, why });
  }

  // For the timing rings: seconds of game time until a press would be perfect, or null.
  cue(p) {
    if (p.role === 'field' && this.phase === 'toss') {
      const t = this.tossDue() - (p.touch ? LET_GO : p.phys ? SWEET : 0);
      return t < -0.16 ? null : t;
    }
    if (p.hit || !(this.live(p) || (p.role === 'bat' ? this.phase === 'serve' && this.near === 1 : this.phase === 'return'))) return null;
    if (p.sweeps && p.hold.at) { const m = this.meet(p); return m ? m.t - LET_GO : null; }
    const c = this.crossing(p);
    return c ? c.t - (p.touch ? LET_GO : SWEET) : null;
  }
}
const grade = q => q < 0.03 ? 'Perfect' : q < 0.35 ? 'Good' : 'Off';
