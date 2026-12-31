// Ball flight in metres and seconds. The batter's end is +z, the fielder's end is -z.
export const T = {
  y: 0.76, hw: 0.7625, hl: 1.37,         // regulation table
  net: 0.1525, nethw: 0.915,
  r: 0.02,
  fenceR: 2.9, fenceH: 0.6,              // fence arc is centred on the fielder's end line
};
const G = 9.81, DRAG = 0.055, MAGNUS = 0.0028, E = 0.9, MU = 0.28;
export const DT = 1 / 600;

export const ball = (x, y, z, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0) => ({ x, y, z, vx, vy, vz, wx, wy, wz });
const fenceDist = b => Math.hypot(b.x, b.z + T.hl);

// Advances one DT. Returns null or one of: net, bat-side, field-side, floor, fence, over
export function step(b) {
  const px = b.x, py = b.y, pz = b.z, pd = fenceDist(b);
  const v = Math.hypot(b.vx, b.vy, b.vz), k = DRAG * v;
  b.vx += DT * (-k * b.vx + MAGNUS * (b.wy * b.vz - b.wz * b.vy));
  b.vy += DT * (-k * b.vy + MAGNUS * (b.wz * b.vx - b.wx * b.vz) - G);
  b.vz += DT * (-k * b.vz + MAGNUS * (b.wx * b.vy - b.wy * b.vx));
  b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT;

  // net
  if (pz * b.z <= 0 && pz !== 0 && Math.abs(b.x) < T.nethw && b.y > T.y - 0.02) {
    const top = T.y + T.net;
    if (b.y < top) {
      b.z = Math.sign(pz) * 0.021; b.vz *= -0.12; b.vx *= 0.3; b.vy *= 0.3; b.wx = b.wy = b.wz = 0;
      return 'net';
    }
    if (b.y < top + T.r) { b.vz *= 0.8; b.vy = Math.abs(b.vy) * 0.5 + 0.5; b.y = top + T.r; return 'net'; }
  }
  // table top
  const top = T.y + T.r;
  if (b.vy < 0 && py >= top && b.y < top && Math.abs(b.x) <= T.hw && Math.abs(b.z) <= T.hl) {
    b.y = top; bounce(b, E, MU);
    return b.z > 0 ? 'bat-side' : 'field-side';
  }
  // fence
  if (b.z < -T.hl && pd < T.fenceR && fenceDist(b) >= T.fenceR) {
    if (b.y > T.fenceH) return 'over';
    const nx = b.x / T.fenceR, nz = (b.z + T.hl) / T.fenceR, d = b.vx * nx + b.vz * nz;
    b.x = px; b.z = pz; b.vx = (b.vx - 2 * d * nx) * 0.35; b.vz = (b.vz - 2 * d * nz) * 0.35; b.vy *= 0.5;
    b.wx = b.wy = b.wz = 0;
    return 'fence';
  }
  if (b.y < T.r && b.vy < 0) { b.y = T.r; bounce(b, 0.7, 0.4); return 'floor'; }
  return null;
}

// Bounce off a flat surface, trading spin for speed the way a hollow ball does.
function bounce(b, e, mu) {
  const vn = -b.vy, R = T.r;
  b.vy = vn * e;
  const ux = b.vx + b.wz * R, uz = b.vz - b.wx * R, u = Math.hypot(ux, uz) || 1e-9;
  const s = Math.min(0.4, mu * (1 + e) * vn / u), jx = -s * ux, jz = -s * uz;
  b.vx += jx; b.vz += jz;
  b.wx -= 1.5 / R * jz; b.wz += 1.5 / R * jx;
}

// Runs a copy until stop(event, ball) is true; returns that event and ball.
export function fly(b0, stop, max = 2.5) {
  const b = { ...b0 };
  for (let t = 0; t < max; t += DT) {
    const e = step(b);
    if (e && stop(e, b)) return { e, b, t };
    if (b.y < 0.05) return { e: 'floor', b, t };
  }
  return { e: null, b, t: max };
}
// Where the ball drops to table height, ignoring the net and the table's edges.
function landing(b0) {
  const b = { ...b0 }, y = T.y + T.r;
  let clear = 9;
  for (let t = 0; t < 2.5; t += DT) {
    const pz = b.z, v = Math.hypot(b.vx, b.vy, b.vz), k = DRAG * v;
    b.vx += DT * (-k * b.vx + MAGNUS * (b.wy * b.vz - b.wz * b.vy));
    b.vy += DT * (-k * b.vy + MAGNUS * (b.wz * b.vx - b.wx * b.vz) - G);
    b.vz += DT * (-k * b.vz + MAGNUS * (b.wx * b.vy - b.wy * b.vx));
    b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT;
    if (pz * b.z <= 0 && pz !== 0) clear = b.y - (T.y + T.net);
    if (b.y < y && b.vy < 0) break;
  }
  b.clear = clear;
  return b;
}
const spinFor = (dir, s) => ({ wx: dir * s.top, wy: s.side || 0, wz: 0 });

// Launch from p to land on (tx,tz) at a horizontal speed, slowed until it clears the net.
export function aim(p, tx, tz, speed, spin, clear = 0.05) {
  const dir = Math.sign(tz - p.z), D = tz - p.z;
  for (let sp = speed; sp > 2; sp *= 0.94) {
    let ax = tx, out = null;
    for (let i = 0; i < 4; i++) {
      const h = Math.hypot(ax - p.x, D), vx = sp * (ax - p.x) / h, vz = sp * D / h;
      let lo = -sp, hi = sp * 1.2;
      for (let j = 0; j < 22; j++) {
        const m = (lo + hi) / 2;
        out = { ...p, vx, vy: m, vz, ...spinFor(dir, spin) };
        const l = landing(out);
        if ((l.z - tz) * dir > 0) hi = m; else lo = m;
      }
      ax += tx - landing(out).x;
    }
    if (landing(out).clear >= clear) return out;
  }
  return { ...p, vx: (tx - p.x) * 1.5, vy: 3.2, vz: D * 1.5, ...spinFor(dir, spin) };
}

// A legal serve: bounce once on the server's side, clear the net, then land at (tx,tz).
export function aimServe(p, tx, tz, spin) {
  let best = null;
  for (const z1 of [-0.85, -0.95, -1.05, -1.15, -1.25]) {
    const s = serveVia(p, z1, tx, tz, spin);
    if (!best || s.clear > best.clear) best = s;
    if (s.clear > 0.08) break;
  }
  return best.b;
}
function serveVia(p, z1, tx, tz, spin) {
  const w = spinFor(1, spin);
  const shoot = (h, ax) => {
    const d = z1 - p.z, D = Math.hypot(ax - p.x, tz - p.z), vx = h * (ax - p.x) / D, vz = h * (tz - p.z) / D;
    let lo = -8, hi = 5, b;
    for (let j = 0; j < 20; j++) {
      const m = (lo + hi) / 2; b = { ...p, vx, vy: m, vz, ...w };
      if (landing(b).z - p.z > d) hi = m; else lo = m;
    }
    const q = fly(b, e => e === 'field-side').b;
    return { b, l: landing(q) };
  };
  let ax = tx, b, clear;
  for (let i = 0; i < 4; i++) {
    let lo = 1.2, hi = 14;
    for (let j = 0; j < 16; j++) { const m = (lo + hi) / 2; if (shoot(m, ax).l.z > tz) hi = m; else lo = m; }
    const s = shoot(lo, ax); b = s.b; clear = s.l.clear; ax += tx - s.l.x;
  }
  return { b, clear };
}

// A racket meeting the ball. V is the racket's velocity, n the way its face points (unit vector, toward the net).
// The sponge returns part of the closing speed; the rubber grips, so brushing the ball and its own spin both matter.
const SPONGE = 0.72, GRIP = 0.58, RUBBER = 1.1;
export function strike(b, V, n, sponge = SPONGE) {
  const R = T.r, ux = b.vx - V.x, uy = b.vy - V.y, uz = b.vz - V.z, un = ux * n.x + uy * n.y + uz * n.z;
  if (un >= 0) return false;                               // the racket is moving away from the ball
  const J = -(1 + sponge) * un, rx = -R * n.x, ry = -R * n.y, rz = -R * n.z;
  // speed of the ball's surface across the rubber
  const sx = ux - un * n.x + b.wy * rz - b.wz * ry, sy = uy - un * n.y + b.wz * rx - b.wx * rz, sz = uz - un * n.z + b.wx * ry - b.wy * rx;
  const s = Math.hypot(sx, sy, sz) || 1e-9, k = Math.min(GRIP, RUBBER * J / s), jx = -k * sx, jy = -k * sy, jz = -k * sz, I = 1.5 / (R * R);
  b.vx += J * n.x + jx; b.vy += J * n.y + jy; b.vz += J * n.z + jz;
  b.wx += I * (ry * jz - rz * jy); b.wy += I * (rz * jx - rx * jz); b.wz += I * (rx * jy - ry * jx);
  return true;
}
