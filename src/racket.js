// The racket as a physical object: how it is held and swung, the assist that nudges it, and how the computer picks a stroke.
// A racket state r is in degrees and m/s, seen from the player holding it:
//   S speed   phi rise of the swing (+ up)   lat swing direction (+ right)
//   pitch face lean (+ closed, leaning toward the net)   yaw face turn (+ left)
import { T, step, strike } from './physics.js';
const D = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// The face, from the stick: x right = racket head forward, y up = face closed, both -1..1.
// On the forehand the head points right, so pushing it forward turns the face left; on the backhand it is mirrored.
export const side = hand => hand === 'back' ? -1 : 1;
// The tilt grows slowly near the middle, for fine control, and quickly at the rim, where the racket is almost edge-on.
export const TILT = 85, FINE = 28;      // degrees at the rim, and degrees per unit of travel at the middle
export function hold(stick, serve) {
  const { x, y } = stick, k = FINE + (TILT - FINE) * Math.min(1, x * x + y * y);
  return { pitch: k * y + (serve ? 15 * (1 - y * y) : 0), yaw: k * x * side(stick.hand) };      // a serve starts a little closed
}
// The velocity, as three separate parts in m/s. Forward comes from how long the finger was held (charge, 0..1),
// up and right from the arrow between where the finger pressed and where it let go (px).
export const FULL = 128;                // px of arrow for the most sideways and vertical speed
export const CHARGE = 0.34;             // seconds of game time to a full forward swing
export function velocity(charge, finger, serve, sens = 1) {
  const n = Math.hypot(finger.up, finger.right), top = FULL / sens, k = (serve ? 6 : 8) / Math.max(n, top), lim = v => v * k;     // a longer arrow keeps its direction
  return { fwd: serve ? 2.4 + 5.04 * charge : 1 + 8.5 * charge, up: lim(finger.up), right: lim(finger.right) };
}
export function racketFrom(stick, v, serve) {
  const flat = Math.hypot(v.fwd, v.right);
  return { ...hold(stick, serve), S: Math.hypot(flat, v.up), phi: Math.atan2(v.up, flat) / D, lat: Math.atan2(v.right, v.fwd) / D };
}
export function vectors(r, p) {
  const dir = p.role === 'bat' ? -1 : 1, f = p.face, ph = r.phi * D, la = r.lat * D, th = r.pitch * D, ya = r.yaw * D;
  return {
    V: { x: r.S * Math.cos(ph) * Math.sin(la) * f, y: r.S * Math.sin(ph), z: r.S * Math.cos(ph) * Math.cos(la) * dir },
    n: { x: -Math.sin(ya) * Math.cos(th) * f, y: -Math.sin(th), z: Math.cos(ya) * Math.cos(th) * dir },
  };
}

// Plays the stroke on a copy of the ball. ok: it is legal. miss: how badly it fails. x, z: where it lands across the net.
export function tryOut(b0, r, p, serve, sponge) {
  const b = { ...b0 }, { V, n } = vectors(r, p), mine = p.role === 'bat' ? 'bat-side' : 'field-side', theirs = p.role === 'bat' ? 'field-side' : 'bat-side', dir = p.role === 'bat' ? -1 : 1;
  if (!strike(b, V, n, sponge)) return { ok: false, miss: 9 };
  let own = 0, low = 9;
  for (let i = 0; i < 1100; i++) {
    const pz = b.z, e = step(b);
    if (pz * b.z <= 0 && pz !== 0) low = b.y - T.y - T.net;
    if (e === 'net') return { ok: false, miss: 1 + clamp(-low, 0, 0.3) * 4 };
    if (e === mine) { if (!serve || ++own > 1) return { ok: false, miss: 1.5 + Math.abs(b.z) }; continue; }
    if (e === theirs) {
      const edge = Math.max(Math.abs(b.x) - T.hw + 0.05, Math.abs(b.z) - T.hl + 0.06);
      const ok = (!serve || own === 1) && edge < 0 && low > 0.03;
      return { ok, miss: ok ? 0 : serve && !own ? 2 : 0.4 + Math.max(0, edge), x: b.x, z: b.z, b, low };
    }
    if (e || b.y < 0.5) return { ok: false, miss: 1 + Math.max(0, b.z * dir - T.hl) + Math.max(0, Math.abs(b.x) - T.hw) + (serve && !own ? 1 : 0), x: b.x, z: b.z };
  }
  return { ok: false, miss: 5 };
}

// How far the assist may move the player's own racket, in degrees and as a share of speed.
export const ASSIST = {
  beginner: { slow: 0.5, pitch: 24, phi: 12, yaw: 22, S: 0.35, glide: 0.24, touch: 0.34 },
  amateur: { slow: 0.5, pitch: 16, phi: 8, yaw: 14.7, S: 0.233, glide: 0.16, touch: 0.227 },
  expert: { slow: 0.7, pitch: 9.3, phi: 5.3, yaw: 9.3, S: 0.133, glide: 0.067, touch: 0.16 },
  master: { slow: 1, pitch: 0, phi: 0, yaw: 0, S: 0, glide: 0, touch: 0.16 },
};
// The simple controls: five set faces instead of the stick, and a racket that sits where the finger presses and swings with it.
// x, y: the stick position each face stands for. brush: how much of the swing goes up (+) or down (-) across the ball.
export const FACES = {
  mid: { x: 0, y: 0, brush: 0.2 }, close: { x: 0, y: 0.55, brush: 0.45 }, open: { x: 0, y: -0.5, brush: -0.25 },
  left: { x: 0.5, y: 0, brush: 0.2 }, right: { x: -0.5, y: 0, brush: 0.2 },
};
// Set faces cannot be fine-tuned by hand, so nobody gets less correction than an amateur. reach: how far from the finger the racket still touches the ball, px.
const SERVE_HELP = { pitch: 45, phi: 25, yaw: 12, S: 0.3 };
export const SWIPE = {
  beginner: { hit: 'beginner', serve: SERVE_HELP, reach: 46 }, amateur: { hit: 'amateur', serve: ASSIST.beginner, reach: 38 },
  expert: { hit: 'amateur', serve: ASSIST.beginner, reach: 31 }, master: { hit: 'amateur', serve: ASSIST.beginner, reach: 25 },
};
export const FLICK = 1.8;               // finger speed for a full swing, px per ms
// right, up: finger velocity in px per ms. Up the screen is forward, so the ball goes the way the finger went.
export function swiped(face, right, up, serve, sens = 1) {
  const f = FACES[face], n = Math.hypot(right, up) || 1, k = Math.min(1, n * sens / FLICK), S = serve ? 2.4 + 5 * k : 1.5 + 7 * k;
  const fwd = Math.max(serve ? 2.4 : 1.5, S * up / n);      // pulling back is a soft touch, not a swing the wrong way
  return { v: { fwd, right: S * right / n * 0.6, up: fwd * f.brush }, stick: { x: f.x, y: f.y, hand: 'fore' }, k };
}
// Full controls with the power slider: the slider is the speed toward the net, the finger's velocity is the speed across it,
// left, right, up and down. The two add up to the racket's velocity.
export const pushed = (push, right, up, serve, sens = 1) => velocity(push, { right: right / FLICK * FULL, up: up / FLICK * FULL }, serve, sens);
// Candidate nudges, smallest first, so the player's own stroke is kept whenever it works.
const NUDGES = [];
for (let a = -10; a <= 10; a++) for (const f of [0, -0.5, 0.5, -1, 1]) for (const s of [0, -0.5, -1]) for (const y of [0, -0.5, 0.5, -1, 1]) NUDGES.push([a / 10, f, s, y, Math.abs(a / 10) + Math.abs(f) * 0.5 + Math.abs(s) * 0.7 + Math.abs(y) * 0.6]);
NUDGES.sort((a, b) => a[4] - b[4]);
export function assist(b, r, p, serve, level, sponge, share = 1) {
  const k = level?.pitch ? level : ASSIST[level]; if (!k || !k.pitch) return r;
  let best = r, score = 1e9, tries = 0;
  for (const [a, f, s, y, c] of NUDGES) {
    const q = { ...r, pitch: r.pitch + a * k.pitch * share, phi: r.phi + f * k.phi * share, yaw: r.yaw + y * k.yaw * share, S: r.S > 0 ? r.S * (1 + s * (serve ? k.S * 0.55 : k.S) * share) : r.S };       // a hard serve stays hard, and stays a risk
    const o = tryOut(b, q, p, serve, sponge); if (o.ok) return q;
    if (o.miss + c * 0.1 < score) { score = o.miss + c * 0.1; best = q; }
    if (++tries > 700) break;
  }
  return best;
}

// The computer's stroke: swing at speed S rising at phi, and find the face angle that sends the ball near (tx,tz).
export function choose(b, p, tx, tz, S, phi) {
  let best = null, score = 1e9;
  const look = r => { const o = tryOut(b, r, p); if (!o.ok) return; const e = Math.abs(o.z - tz); if (e < score) { score = e; best = r; } };
  // take pace off, down to a dead block, and turn into a ball that is running wide, until something lands
  for (let s = S; !best && s > 0.2; s *= 0.75) for (const y of [0, 14, -14, 28, -28]) { if (best) break; for (let th = -50; th <= 60; th += 2) look({ S: s, phi, lat: 0, pitch: th, yaw: y }); }
  return best ? turn(b, p, best, tx) : { S: 2.5, phi: 20, lat: 0, pitch: 5, yaw: 0 };
}
// Turn the face until the ball goes the right way.
function turn(b, p, best, tx, serve) {
  let y0 = best.yaw, x0 = tryOut(b, best, p, serve).x;
  for (let i = 0, y1 = y0 + (x0 - tx) * p.face * 12; i < 4; i++) {
    const o = tryOut(b, { ...best, yaw: y1 }, p, serve); if (!o.ok) { y1 = (y0 + y1) / 2; continue; }
    best = { ...best, yaw: y1 }; if (Math.abs(o.x - tx) < 0.05) break;
    const slope = (o.x - x0) / (y1 - y0 || 1e-6); x0 = o.x; y0 = y1; y1 = clamp(y1 + (tx - o.x) / (Math.abs(slope) < 1e-3 ? -0.03 * p.face : slope), -45, 45);
  }
  return best;
}
// The computer's serve. Each spin comes from its own swing, the way it does for a person: up for topspin, a chop
// down for backspin, across for sidespin. want: how much spin, rad/s. pace: the speed to aim for, m/s.
export const SERVES = { top: { rise: [34, 26, 18], lat: 0 }, back: { rise: [-45], lat: 0 }, left: { rise: [0, 14], lat: -45 }, right: { rise: [0, 14], lat: 45 } };
export function chooseServe(b, p, kind, tx, tz, want, short, near, pace) {
  const { rise, lat } = SERVES[kind]; let best = null, score = 1e9;
  for (const phi of rise) for (const s of pace ? [3.2, 4, 5, 6, 7, 8] : [2.6, 3.2, 4, 5, 6]) for (let th = -45; th <= 45; th += 3) for (const yaw of lat ? [0, Math.sign(lat) * 20] : [0]) {
    if (near && (Math.abs(th - near.pitch) > 13 || Math.abs(s - near.S) > 1.7 || Math.abs(phi - near.phi) > 11)) continue;      // stay with the swing already begun
    const r = { S: s, phi, lat, pitch: th, yaw }, o = tryOut(b, r, p, true); if (!o.ok) continue;
    const c = { ...b }, { V, n } = vectors(r, p); strike(c, V, n);
    const spin = lat ? Math.abs(c.wy) : kind === 'top' ? c.wx : -c.wx;
    const e = Math.abs(o.z - tz) + Math.abs(spin - want) / 150 + Math.max(0, 40 - spin) / 20 + (short && !twice(o.b) ? 0.6 : 0) + (pace && !short ? Math.max(0, pace - Math.hypot(c.vx, c.vz)) * 0.45 : 0) + Math.max(0, 0.12 - o.low) * 20 + Math.abs(phi - rise[0]) / 45 + Math.abs(th) / 150;
    if (e >= score) continue;
    // leave some room for a hand that is a little off
    const risk = [-3, 3].every(d => tryOut(b, { ...r, pitch: th + d }, p, true).ok) ? 0 : 1.5; if (e + risk < score) { score = e + risk; best = r; }
  }
  if (!best && near) return near;
  return best ? turn(b, p, best, tx, true) : { S: 2.5, phi: -5, lat: 0, pitch: 15, yaw: 0 };
}
function twice(b0) { const b = { ...b0 }; for (let i = 0; i < 900; i++) { const e = step(b); if (e === 'bat-side') return true; if (e === 'floor') return false; } return false; }
