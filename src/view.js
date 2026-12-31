// The ballpark: everything drawn in 3D. Reads the pitch each frame and never changes it.
/* global THREE */
import { T } from './physics.js';
import { SWEET, SWING, TOSS_Y, SERVE_LOW, SERVE_HIGH } from './engine.js';
import { step } from './physics.js';

export const TEAM = ['#e4472f', '#f2b632'];
// serve picture: swing half-length (m), how long the finish is held (game s), how far the camera leans in, how much ball spin is slowed
const REACH = 0.52, HOLD = 0.4, ZOOM = 1.2, ROLL = 0.07;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
const lerp = (a, b, k) => a + (b - a) * k;
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.redraw = d => { d(g, w, h); t.needsUpdate = true; };
  return t;
}

// The park is a capsule: two half circles joined by straight sides. d is the distance outside the wall.
const ZF = -T.hl, ZB = 1.6, STRAIGHT = ZB - ZF;
const around = d => 2 * Math.PI * (T.fenceR + d) + 2 * STRAIGHT;
function parkPoint(s, d) {
  const r = T.fenceR + d, arc = Math.PI * r;
  s = ((s % around(d)) + around(d)) % around(d);
  if (s < arc) { const a = Math.PI + s / r; return { x: Math.cos(a) * r, z: ZF + Math.sin(a) * r, a }; }
  s -= arc; if (s < STRAIGHT) return { x: r, z: ZF + s, a: 0 };
  s -= STRAIGHT; if (s < arc) { const a = s / r; return { x: Math.cos(a) * r, z: ZB + Math.sin(a) * r, a }; }
  s -= arc; return { x: -r, z: ZB - s, a: Math.PI };
}
// A ribbon that follows the park outline between two (offset, height) edges.
function ribbon(d0, y0, d1, y1, from = 0, to = 1, n = 160) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const f = from + (to - from) * i / n, a = parkPoint(f * around(d0) * 0.999999, d0), b = parkPoint(f * around(d1) * 0.999999, d1);
    pos.push(a.x, y0, a.z, b.x, y1, b.z); uv.push(f, 0, f, 1);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.setScissorTest(true);
    const s = this.scene = new THREE.Scene();
    s.fog = new THREE.Fog('#5b5f86', 14, 40);
    this.cams = { bat: this.cam(1), field: this.cam(2), wide: this.cam(0) };
    this.look = { bat: V(0, 0.8, 0), field: V(0, 0.8, 0), wide: V(0, 0.8, 0) };
    this.cheer = 0; this.time = 0; this.wide = 0;
    this.lights(); this.ground(); this.stands(); this.table(); this.actors();
    this.cut();
  }
  cam(layer) { const c = new THREE.PerspectiveCamera(50, 1, 0.05, 80); if (layer) c.layers.enable(layer); else { c.layers.enable(3); c.layers.enable(4); } if (layer === 1) c.layers.enable(4); if (layer === 2) c.layers.enable(3); return c; }

  lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight('#c9d0ff', '#7a4a36', 1.5));
    const d = new THREE.DirectionalLight('#fff0d6', 2.7);
    d.position.set(-4.5, 8, 2.5); d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
    Object.assign(d.shadow.camera, { left: -5, right: 5, top: 5.5, bottom: -5.5, near: 1, far: 20 }); d.shadow.bias = -0.0006; d.shadow.normalBias = 0.015;
    s.add(d);
    // dusk sky
    const g = new THREE.SphereGeometry(60, 32, 24), p = g.attributes.position, col = [], stops = [[-1, '#e79a6b'], [0.02, '#e79a6b'], [0.16, '#a8688a'], [0.4, '#474a86'], [1, '#161c46']].map(([a, c]) => [a, new THREE.Color(c)]);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 60; let k = 0; while (k < stops.length - 2 && y > stops[k + 1][0]) k++;
      const c = stops[k][1].clone().lerp(stops[k + 1][1], Math.min(1, Math.max(0, (y - stops[k][0]) / (stops[k + 1][0] - stops[k][0])))); col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false })));
    // light towers
    const pole = mat('#2b2f4a'), lamp = new THREE.MeshBasicMaterial({ color: '#fff6dc', fog: false, toneMapped: false });
    for (const [x, z] of [[-8.5, -7.5], [8.5, -7.5], [-9, 7], [9, 7]]) {
      const t = new THREE.Group(); t.position.set(x, 0, z); t.lookAt(0, 0, 0);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.15, 7, 8), pole); m.position.y = 3.5; t.add(m);
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.2, 0.15), pole); b.position.y = 7.2; t.add(b);
      for (let i = 0; i < 12; i++) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), lamp); l.position.set((i % 4 - 1.5) * 0.53, 7.2 + (Math.floor(i / 4) - 1) * 0.38, 0.09); t.add(l); }
      s.add(t);
    }
  }

  ground() {
    const S = 13, px = 2560, G = T.fenceR + 0.7,
      // where a foul line starting beside home plate meets the fence
      ux = 0.533, uz = -0.846, w = 2.15 - ZF, k = 0.2 * ux + w * uz, run = -k + Math.sqrt(k * k - 0.04 - w * w + T.fenceR ** 2), fx = 0.2 + run * ux, fz = 2.15 + run * uz, tex = canvasTex(px, px, g => {
      const m = v => (v / S + 0.5) * px, u = px / S;
      g.fillStyle = '#b4603f'; g.fillRect(0, 0, px, px);
      // mown outfield behind the fielder's end
      g.save(); g.beginPath(); g.arc(m(0), m(ZF), G * u, Math.PI, 0); g.lineTo(m(G), m(-0.95)); g.quadraticCurveTo(m(0), m(-2.75), m(-G), m(-0.95)); g.fill(); g.clip();
      for (let i = 0; i < 18; i++) { g.fillStyle = i % 2 ? '#3f8a48' : '#4c9c50'; g.fillRect(m(-4.5 + i * 0.5), 0, 0.5 * u, px); }
      g.restore();
      // warning track against the fence
      g.strokeStyle = '#a2532f'; g.lineWidth = 0.34 * u; g.beginPath(); g.arc(m(0), m(ZF), (T.fenceR - 0.14) * u, Math.PI, 0); g.stroke();
      // foul lines and batter's boxes in chalk
      g.strokeStyle = 'rgba(255,248,232,.85)'; g.lineWidth = 0.045 * u;
      g.beginPath(); g.moveTo(m(-0.2), m(2.15)); g.lineTo(m(-fx), m(fz)); g.moveTo(m(0.2), m(2.15)); g.lineTo(m(fx), m(fz)); g.stroke();
      for (const x of [-1.15, 0.4]) g.strokeRect(m(x), m(1.62), 0.75 * u, 1.15 * u);
      g.fillStyle = '#fff8e8'; g.beginPath(); g.moveTo(m(-0.17), m(2.05)); g.lineTo(m(0.17), m(2.05)); g.lineTo(m(0.17), m(2.22)); g.lineTo(m(0), m(2.39)); g.lineTo(m(-0.17), m(2.22)); g.fill();
      for (let i = 0; i < 15000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(70,25,10,.07)' : 'rgba(255,220,180,.06)'; g.fillRect(Math.random() * px, Math.random() * px, 5, 5); }
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(S, S), mat('#fff', { map: tex, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; this.scene.add(m);
  }

  stands() {
    const s = this.scene, both = { side: THREE.DoubleSide };
    const f0 = 0, f1 = Math.PI * T.fenceR / around(0);     // the outfield part of the wall
    const paint = (g, w, h) => {
      g.fillStyle = '#17503f'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 24; i++) g.fillRect(i * w / 24, 0, 5, h);
      g.fillStyle = '#ffe9b8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = Math.round(h * 0.62) + 'px Graduate, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", Georgia, serif';
      g.fillText('PONGBASE', w * 0.5, h * 0.55); g.font = Math.round(h * 0.5) + 'px Graduate, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", Georgia, serif';
      for (const x of [0.27, 0.73]) g.fillText(T.fenceR + ' m', w * x, h * 0.55);
    }, pad = canvasTex(4096, Math.round(4096 * T.fenceH / (Math.PI * T.fenceR)), paint);
    document.fonts?.load('88px Graduate').then(() => pad.redraw(paint), () => {});
    pad.wrapS = THREE.RepeatWrapping; pad.repeat.x = 1 / f1;
    const wall = new THREE.Mesh(ribbon(0, 0, 0, T.fenceH, f0, f1), mat('#fff', { map: pad, ...both })); wall.receiveShadow = true;
    const rest = new THREE.Mesh(ribbon(0, 0, 0, 0.7, f1, 1), mat('#23355f', both)); rest.receiveShadow = true;
    const top = new THREE.Mesh(ribbon(-0.02, T.fenceH, 0.07, T.fenceH + 0.01, f0, f1), new THREE.MeshBasicMaterial({ color: '#ffd23e', ...both }));
    const lip = new THREE.Mesh(ribbon(-0.02, T.fenceH - 0.03, -0.02, T.fenceH, f0, f1), new THREE.MeshBasicMaterial({ color: '#ffd23e', ...both }));
    s.add(wall, rest, top, lip);
    const step = mat('#3a3f66', both), riser = mat('#2a2e50', both), tiers = 7;
    for (let i = 0; i < tiers; i++) {
      const d = 1.5 + i * 0.55, y = 0.35 + i * 0.32;
      s.add(new THREE.Mesh(ribbon(d, i ? y - 0.32 : 0, d, y), riser), new THREE.Mesh(ribbon(d, y, d + 0.55, y), step));
    }
    const back = new THREE.Mesh(ribbon(1.5 + tiers * 0.55, 0, 1.5 + tiers * 0.55, 3.4), riser); s.add(back);
    // crowd in three groups that bob out of step
    const body = new THREE.CapsuleGeometry(0.11, 0.16, 3, 8), head = new THREE.SphereGeometry(0.085, 10, 8), O = new THREE.Object3D(), C = new THREE.Color();
    const shirts = ['#9c3a34', '#b98a35', '#3c5a8f', '#7d7f98', '#5b4778', '#a35a42', '#38685c'], skins = ['#c98f6b', '#a86f4c', '#7c4e35', '#d9a583'];
    const spots = [[], [], []];
    for (let i = 0; i < tiers; i++) { const d = 1.75 + i * 0.55, L = around(d); for (let q = 0; q < L; q += 0.34) if (Math.random() < 0.86) spots[Math.floor(Math.random() * 3)].push([parkPoint(q + Math.random() * 0.08, d), 0.35 + i * 0.32]); }
    this.crowd = spots.map(list => {
      const g = new THREE.Group(), b = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial(), list.length), h = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial(), list.length);
      list.forEach(([p, y], i) => {
        O.position.set(p.x, y + 0.2, p.z); O.updateMatrix(); b.setMatrixAt(i, O.matrix); b.setColorAt(i, C.set(shirts[Math.floor(Math.random() * 7)]));
        O.position.y = y + 0.46; O.updateMatrix(); h.setMatrixAt(i, O.matrix); h.setColorAt(i, C.set(skins[Math.floor(Math.random() * 4)]));
      });
      g.add(b, h); s.add(g); return g;
    });
    // scoreboard beyond centre field
    this.board = canvasTex(1024, 420, () => {});
    const bd = new THREE.Group(); bd.position.set(0, 3.15, -5.4 - T.fenceR); bd.scale.setScalar(0.62);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.3), new THREE.MeshBasicMaterial({ map: this.board, fog: false, toneMapped: false })); face.position.z = 0.11;
    bd.add(new THREE.Mesh(new THREE.BoxGeometry(5.9, 2.6, 0.2), mat('#0d2b22')), face);
    for (const x of [-2.2, 2.2]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4, 0.25), mat('#2b2f4a')); l.position.set(x, -2.6, -0.1); bd.add(l); }
    s.add(bd);
  }
  drawBoard(rows, note) {
    this.board.redraw((g, w, h) => {
      g.fillStyle = '#123c30'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffe9b8'; g.textBaseline = 'middle'; g.font = '64px Graduate, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", Georgia, serif';
      g.textAlign = 'center'; g.fillText(note, w / 2, 70);
      rows.forEach(([n, r], i) => { const y = 195 + i * 125; g.fillStyle = TEAM[i]; g.textAlign = 'left'; g.font = '72px Graduate, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", Georgia, serif'; g.fillText(n, 60, y); g.fillStyle = '#fff6dc'; g.textAlign = 'right'; g.font = '104px Graduate, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", Georgia, serif'; g.fillText(r, w - 70, y); });
    });
  }

  table() {
    const s = this.scene, g = new THREE.Group(), L = T.hl * 2, W = T.hw * 2;
    const tex = canvasTex(1024, 1840, (c, w, h) => {
      c.fillStyle = '#1c4fa0'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; const e = w * 0.02 / W;
      c.fillRect(0, 0, w, e); c.fillRect(0, h - e, w, e); c.fillRect(0, 0, e, h); c.fillRect(w - e, 0, e, h); c.fillRect(w / 2 - 1.5, 0, 3, h);
    });
    const side = mat('#143768'), topm = mat('#fff', { map: tex, roughness: 0.42 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, L), [side, side, topm, side, side, side]); top.position.y = T.y - 0.015; top.castShadow = top.receiveShadow = true; g.add(top);
    const metal = mat('#1b2136', { metalness: 0.4, roughness: 0.5 });
    for (const x of [-0.6, 0.6]) for (const z of [-1.05, 1.05]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, T.y - 0.03, 0.05), metal); l.position.set(x, (T.y - 0.03) / 2, z); l.castShadow = true; g.add(l); }
    for (const z of [-1.05, 1.05]) { const l = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.05, 0.04), metal); l.position.set(0, 0.25, z); l.castShadow = true; g.add(l); }
    const mesh = canvasTex(1024, 96, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(10,18,40,.55)'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(210,220,240,.35)'; c.lineWidth = 1; c.beginPath(); for (let x = 0; x < w; x += 9) { c.moveTo(x, 0); c.lineTo(x, h); } for (let y = 0; y < h; y += 9) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke(); c.fillStyle = '#fff'; c.fillRect(0, 0, w, 11); });
    const net = this.net = new THREE.Mesh(new THREE.PlaneGeometry(T.nethw * 2, T.net), new THREE.MeshBasicMaterial({ map: mesh, transparent: true, side: THREE.DoubleSide })); net.position.y = T.y + T.net / 2; g.add(net);
    for (const x of [-T.nethw, T.nethw]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, T.net + 0.05, 10), metal); p.position.set(x, T.y + T.net / 2 - 0.02, 0); g.add(p); }
    s.add(g);
  }

  paddle() {
    // a flat blade standing in the xy plane; red rubber faces the net on one side, black on the other
    const g = new THREE.Group(), sh = new THREE.Shape(); sh.absellipse(0, 0, 0.078, 0.082, 0, Math.PI * 2);
    const ex = d => ({ depth: d, bevelEnabled: false, curveSegments: 28 });
    const put = (depth, z, m) => { const q = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, ex(depth)), m); q.position.z = z; q.castShadow = true; g.add(q); };
    put(0.007, -0.0035, mat('#d9ae74')); put(0.004, 0.0035, mat('#1d1d22', { roughness: 0.6 })); put(0.004, -0.0075, mat('#d8321f', { roughness: 0.6 }));
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.024), mat('#9a6334')); h.position.y = -0.125; h.castShadow = true; g.add(h);
    g.scale.setScalar(1.25); g.userData.fade = []; g.traverse(o => o.material && (o.material.transparent = true, g.userData.fade.push(o.material))); return g;
  }

  person(layer) {
    // the body is only seen by the opponent and the wide camera
    const g = new THREE.Group(), jersey = mat('#fff'), white = mat('#f4ecd9'), skin = mat('#c98f6b'), dark = mat('#20243d');
    const add = (geo, m, x, y, z) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.castShadow = true; q.layers.set(layer); g.add(q); return q; };
    for (const x of [-0.11, 0.11]) { add(new THREE.CapsuleGeometry(0.075, 0.55, 4, 12), white, x, 0.4, 0); add(new THREE.BoxGeometry(0.12, 0.07, 0.25), dark, x, 0.035, -0.04); }
    add(new THREE.CapsuleGeometry(0.19, 0.34, 6, 18), jersey, 0, 1.02, 0).scale.z = 0.72;
    add(new THREE.CylinderGeometry(0.17, 0.18, 0.2, 18), white, 0, 0.69, 0).scale.z = 0.8; add(new THREE.CylinderGeometry(0.196, 0.196, 0.05, 20), dark, 0, 0.8, 0).scale.z = 0.8;
    add(new THREE.SphereGeometry(0.135, 20, 16), skin, 0, 1.47, 0);
    add(new THREE.SphereGeometry(0.147, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), jersey, 0, 1.5, 0);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.018, 20), jersey, 0, 1.505, -0.13);
    for (const x of [-0.05, 0.05]) add(new THREE.SphereGeometry(0.017, 8, 8), dark, x, 1.46, -0.125);
    const limb = () => add(new THREE.CylinderGeometry(0.042, 0.036, 1, 10), skin, 0, 0, 0);
    g.userData = { jersey, arm: limb(), off: limb() }; return g;
  }

  actors() {
    const s = this.scene;
    this.men = { bat: this.person(3), field: this.person(4) }; this.pads = { bat: this.paddle(), field: this.paddle() };
    this.men.field.rotation.y = Math.PI;
    for (const k of ['bat', 'field']) s.add(this.men[k], this.pads[k]);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 18), new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: '#fff', emissiveIntensity: 0.28, map: canvasTex(256, 128, (g, w, h) => {
      // bold patches, so the way it turns can be seen from across the table
      g.fillStyle = '#fffdf6'; g.fillRect(0, 0, w, h); g.fillStyle = '#e0301e'; for (let i = 0; i < 4; i++) g.fillRect(i * w / 4, i % 2 ? 0 : h / 2, w / 4, h / 2);
    }) })); this.ball.castShadow = true; s.add(this.ball);
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(0.04, 20), new THREE.MeshBasicMaterial({ color: '#05070f', transparent: true, opacity: 0.45, depthWrite: false })); this.blob.rotation.x = -Math.PI / 2; s.add(this.blob);
    this.trail = Array.from({ length: 16 }, (_, i) => { const m = new THREE.Mesh(this.ball.geometry, new THREE.MeshBasicMaterial({ color: '#fff3cf', transparent: true, opacity: 0.32 * (1 - i / 16), depthWrite: false })); m.scale.setScalar(0.9 - i * 0.045); s.add(m); return m; });
    this.path = []; this.big = 0; this.zoom = 0; this.nextGhost = 0;
    const blade = new THREE.CircleGeometry(0.08, 24); this.ghosts = Array.from({ length: 18 }, () => { const m = new THREE.Mesh(blade, new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, side: THREE.DoubleSide, depthWrite: false })); m.visible = false; m.life = 0; s.add(m); return m; });
    // timing rings, one pair per player
    const ring = (a, b, c) => new THREE.Mesh(new THREE.RingGeometry(a, b, 48), new THREE.MeshBasicMaterial({ color: c, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false }));
    this.rings = {};
    for (const [k, l] of [['bat', 1], ['field', 2]]) { const a = ring(0.085, 0.095, '#fff'), b = ring(0.085, 0.1, '#fff'); for (const m of [a, b]) { m.layers.set(l); m.renderOrder = 5; s.add(m); } this.rings[k] = [a, b]; }
    this.dots = Array.from({ length: 14 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe14a', transparent: true, opacity: 0.75, depthTest: false, toneMapped: false })); m.visible = false; m.renderOrder = 4; s.add(m); return m; });
    this.sparks = Array.from({ length: 26 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffe28a', toneMapped: false })); m.visible = false; m.v = V(0, 0, 0); s.add(m); return m; }); this.nextSpark = 0;
  }
  setTeams(bat) { this.men.bat.userData.jersey.color.set(TEAM[bat]); this.men.field.userData.jersey.color.set(TEAM[1 - bat]); }
  burst(b, n, color = '#ffe28a', pow = 1) {
    for (let i = 0; i < n; i++) { const m = this.sparks[this.nextSpark++ % this.sparks.length]; m.visible = true; m.life = 0.5 + Math.random() * 0.3; m.material.color.set(color); m.position.set(b.x, b.y, b.z); m.v.set((Math.random() - 0.5) * 2.4 * pow, Math.random() * 1.8 * pow, (Math.random() - 0.5) * 2.4 * pow); }
  }
  cut() { this.snap = true; this.path.length = 0; }

  // The part of the ball's coming flight that this player could reach
  track(pitch, p) {
    if (p.role === 'bat' ? pitch.phase !== 'serve' || pitch.ball.z < 0 : pitch.phase !== 'return' || !pitch.far) return [];
    const c = { ...pitch.ball }, out = []; let past = p.role === 'field' || pitch.far > 0;
    for (let i = 0; i < 700; i++) {
      const e = step(c); if (e === 'bat-side') { if (past) break; past = true; } else if (e) break;
      if (past && i % 8 === 0 && c.y > 0.3) { if (p.role === 'bat' ? c.z > 2.6 : c.z < -3.2) break; const near = p.role === 'bat' ? 0.1 : pitch.wide(c.x) ? 0.2 : 1.1; if (Math.abs(c.z) > near && Math.abs(c.x) < 2.1) out.push(V(c.x, c.y, c.z)); }
    }
    return out;
  }
  // Which place on the court is under this point of the screen? Prefers the ball's path, so pressing on it picks how early to hit.
  locate(pitch, p, sx, sy) {
    const cam = this.cams[p.role], r = this.r.domElement.getBoundingClientRect(), nx = (sx - r.left) / r.width * 2 - 1, ny = 1 - (sy - r.top) / r.height * 2;
    const dir = V(nx, ny, 0.5).unproject(cam).sub(cam.position), at = k => ({ x: cam.position.x + dir.x * k, z: cam.position.z + dir.z * k });
    // serving: an upright plane at the ball, so up and down on the screen is the height of the hit
    if (p.role === 'field' && (pitch.phase === 'ready' || pitch.phase === 'toss')) { const k = (pitch.ball.z - cam.position.z) / dir.z; return { x: at(k).x, y: Math.min(SERVE_HIGH, Math.max(SERVE_LOW, cam.position.y + dir.y * k)), z: pitch.ball.z, serve: pitch.phase === 'toss' }; }
    let best = null, gap = 1e9;
    // pressing on or near the ring means "right there"; elsewhere on the path moves the hitting point, if there is time left to swing
    const ring = pitch.crossing(p), path = this.track(pitch, p); let near = false;
    if (path.length && ring) { const s = V(ring.x, ring.y, p.z).project(cam); near = Math.hypot((s.x - nx) * r.width, (s.y - ny) * r.height) < (p.role === 'bat' ? 45 : 70); }
    if (near) best = V(ring.x, ring.y, p.z);
    else for (const q of path.slice(Math.min(8, path.length - 1))) { const s = q.clone().project(cam), d = Math.hypot((s.x - nx) * r.width, (s.y - ny) * r.height); if (d < gap) { gap = d; best = q; } }
    if (p.role === 'bat') {
      // depth does not matter to the batter, only the line of sight. Assist pulls a near miss onto the ball's path.
      const z = best ? best.z : p.z, k = (z - cam.position.z) / dir.z; if (best && (near || gap < this.pull)) return { x: best.x, y: best.y, z };
      return { x: at(k).x, y: cam.position.y + dir.y * k, z };
    }
    if (best) return { x: at((best.z - cam.position.z) / dir.z).x, y: best.y, z: best.z };
    const k = (0.95 - cam.position.y) / dir.y; if (k > 0 && Number.isFinite(k)) { const q = at(k); if (Math.abs(q.z) < 3.3 && q.z * cam.position.z > 0) return { ...q, y: 0.95 }; }
    return { x: at((p.z - cam.position.z) / dir.z).x, y: 0.95, z: p.z };
  }
  // Back to the normal picture at once, so a finger pressed during the close-up marks a true spot
  unzoom() { this.zoom = 0; const c = this.cams.bat; c.zoom = 1; c.updateProjectionMatrix(); }
  // Where a player stands after stepping aside: in the middle, or with their centre on a side line of the table. lane: -1 left, 0, 1 right
  stand(p) { return (this.lane || 0) * T.hw * p.face; }
  // The point under this place on the screen, at depth z
  under(role, sx, sy, z) { const c = this.cams[role], r = this.r.domElement.getBoundingClientRect(), d = V((sx - r.left) / r.width * 2 - 1, 1 - (sy - r.top) / r.height * 2, 0.5).unproject(c).sub(c.position), k = (z - c.position.z) / d.z; return { x: c.position.x + d.x * k, y: c.position.y + d.y * k, z }; }
  // Where a spot returned by locate() is on the screen now
  onScreen(role, s) { const r = this.r.domElement.getBoundingClientRect(), v = V(s.x, s.y, s.z).project(this.cams[role]); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; }

  posePlayer(p, k, dt) {
    const pad = this.pads[k], man = this.men[k], dir = p.role === 'bat' ? -1 : 1;     // dir points at the net
    const c = p.swing < 0 && p.hold?.charge || 0, hs = p.hand === 'back' ? -1 : 1; let fwd = -0.3 * c, turn = -0.5 * c;       // drawn back while the finger holds
    if (p.swing >= 0) { const u = p.swing / SWING, c = SWEET / SWING; fwd = u < c ? lerp(-0.22, 0.05, (u / c) ** 2) : lerp(0.05, 0.2, (u - c) / (1 - c)); turn = u < c ? lerp(-0.7, 0, u / c) : lerp(0, 0.9, (u - c) / (1 - c)); }
    const rest = p.role === 'field' && this.serving && p.swing < 0;        // hold the paddle clear of the toss
    const tx = p.x + (rest ? p.face * 0.24 : 0), ty = p.y - (rest ? 0.06 : 0), tz = p.z + dir * fwd, q = Math.min(1, dt * 30);
    pad.position.set(lerp(pad.position.x, tx, q), lerp(pad.position.y, ty, q), lerp(pad.position.z, tz, q));
    pad.rotation.set(dir * (0.25 + turn * 0.5), (p.role === 'bat' ? 0 : Math.PI) + turn * 0.9, p.face * -0.35 * (p.kind && p.swing >= 0 ? 2 : 1), 'YXZ');
    if (p.phys) {
      // held out to the side, so stick right pushes the head of the racket toward the net
      const D = Math.PI / 180, h = p.swing >= 0 && p.used || p.tilt || { pitch: 9, yaw: 0, phi: 20 }, l = (p.swing >= 0 && p.used ? p.used.lat || 0 : 0) * D, e = Math.min(1, dt * 18);
      p.show = p.show || { pitch: 9, yaw: 0 }; p.show.pitch = lerp(p.show.pitch, h.pitch, e); p.show.yaw = lerp(p.show.yaw, h.yaw - turn * 22 * hs, e); p.show.roll = lerp(p.show.roll ?? hs, hs, e);
      pad.rotation.set(-p.show.pitch * D, (p.role === 'bat' ? 0 : Math.PI) + p.show.yaw * D, -1.2 * p.show.roll, 'YXZ');
      pad.position.x += fwd * Math.sin(l) * p.face * q; pad.position.y += fwd * Math.sin((h.phi || 0) * D) * q;
    }
    if (p.tip) pad.position.lerp(V(p.tip.x, p.tip.y, p.tip.z - (p.hit ? (p.swing - SWEET) * 1.2 : 0)), p.hit ? 0.6 : 0.8);      // reaching forward to the ball
    if (p.role === 'field') this.poseServe(pad, p, dt);
    if (this.swipe && k === this.own) pad.position.set(this.hand.x, this.hand.y, this.hand.z);      // simple controls: it is where the finger is, and nowhere else
    // body stands beside and behind the paddle
    const bx = p.x - p.face * 0.34 * hs, bz = Math.abs(bx) < 1 ? -dir * Math.max(1.62, Math.abs(p.z) + 0.22) : p.z - dir * 0.22;      // leaning over the table, never standing in it
    man.position.x = lerp(man.position.x, bx, q); man.position.z = lerp(man.position.z, bz, q); man.position.y = Math.abs(Math.sin(this.time * 7)) * 0.012;
    const hand = man.worldToLocal(pad.localToWorld(V(0, -0.16, 0)));
    this.limb(man.userData.arm, V(0.2, 1.2, 0), hand);
    this.limb(man.userData.off, V(-0.2, 1.2, 0), p.role === 'field' && this.hold ? man.worldToLocal(V(this.ball.position.x, Math.min(1.05, this.ball.position.y - 0.03), this.ball.position.z)) : V(-0.36, 0.88, -0.2));
  }
  // The serve, shown big: a wind-up during the toss, then a long swing through the ball along the racket's real path with
  // its real face, then a held finish. Nothing names the spin; the swing is there to be read.
  poseServe(pad, p, dt) {
    const pt = this.pitch, D = Math.PI / 180, s = pt.served, since = s ? pt.now - s.at : -1, w = pt.phase === 'toss' ? pt.wind : null;
    const on = s ? since < HOLD + 0.2 && s.r : w; this.big += ((on ? 1 : 0) - this.big) * Math.min(1, dt * 9); pad.scale.setScalar(1.25 + 0.6 * this.big);
    if (!on) return this.ghost(pad, false);
    const r = s ? s.r : w.r, ph = r.phi * D, la = (r.lat || 0) * D, at = s || { x: pt.ball.x, y: TOSS_Y, z: pt.ball.z };
    const left = s ? 0 : p.serve ? SWEET - p.swing : pt.tossDue() - w.err;             // game seconds to contact
    // u: place on the swing, -1 drawn back, 0 at the ball, 1 finished
    const u = s ? 1 - (1 - Math.min(1, since / 0.2)) ** 2 : -Math.min(1, Math.max(0, left) / 0.16), ease = s ? 1 - Math.max(0, since - HOLD) / 0.2 : Math.min(1, pt.tossT / 0.2);
    // the part of the swing seen from the other end: true direction, stretched when it is small so it still reads
    const ax = Math.cos(ph) * Math.sin(la), up = Math.sin(ph), m = Math.hypot(ax, up), k = u * REACH * (m > 0.1 ? Math.max(1, 0.7 / m) : 1);
    const to = V(at.x + ax * p.face * k, Math.max(T.y + 0.1, at.y + up * k), at.z + Math.cos(ph) * Math.cos(la) * u * REACH * 0.45);
    pad.position.lerp(to, ease);
    pad.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(-r.pitch * D, Math.PI + r.yaw * D, -1.2 * (p.hand === 'back' ? -1 : 1), 'YXZ')), ease);
    this.ghost(pad, s ? since < HOLD : left < 0.15);
  }
  // blades left behind along the swing, fading, so its direction stays on screen for a moment
  ghost(pad, on) {
    const last = this.ghosts[this.nextGhost]; if (on && (!this.lastGhost || this.lastGhost.distanceTo(pad.position) > 0.06)) { last.visible = true; last.life = 1; last.position.copy(pad.position); last.quaternion.copy(pad.quaternion); last.scale.copy(pad.scale); this.nextGhost = (this.nextGhost + 1) % this.ghosts.length; this.lastGhost = pad.position.clone(); }
    if (!on) this.lastGhost = null;
  }
  limb(m, a, b) { m.position.copy(a).add(b).multiplyScalar(0.5); const d = b.clone().sub(a), l = Math.max(0.05, d.length()); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.divideScalar(l)); }

  ringFor(p, pitch, k, on) {
    const [a, b] = this.rings[k], show = v => { a.visible = b.visible = v; };
    const cue = on && !this.swipe && !(p.touch && this.holding) ? pitch.cue(p) : null; show(false);
    if (cue == null || cue > 0.45 || cue < -0.09) return;
    let x, y, z;
    if (p.role === 'field' && pitch.phase === 'toss') { x = pitch.ball.x; y = pitch.tossY; z = pitch.ball.z; }
    else {
      if (p.role === 'field' ? !pitch.far : pitch.ball.z < 0) return;      // no early tell
      const c = pitch.crossing(p); if (!c) return; x = c.x; y = c.y; z = p.z;
    }
    show(true); const hot = Math.abs(cue) < 0.035, col = hot ? '#ffe14a' : '#ffffff', cam = this.cams[k];
    for (const m of [a, b]) { m.position.set(x, y, z); m.quaternion.copy(cam.quaternion); m.material.color.set(col); }
    b.scale.setScalar(1 + Math.max(0, cue) * 7); b.material.opacity = hot ? 1 : 0.85; a.material.opacity = 0.6;
  }

  drawTrack(pitch, p, k, on) {
    const pts = on ? this.track(pitch, p) : [];
    this.dots.forEach((m, i) => { const q = pts[Math.floor(i * pts.length / this.dots.length)]; if (this.dotFor === k || q) m.visible = !!q; if (q) { m.position.copy(q); m.layers.set(k === 'bat' ? 1 : 2); this.dotFor = k; } });
  }

  // left: which role player 1 has. mode: 'split', 'wide' or 'title'
  render(pitch, dt, mode, left) {
    this.time += dt; this.pitch = pitch; const b = pitch.ball, q = this.snap ? 1 : 1 - Math.exp(-dt * 6);
    this.hold = pitch.phase === 'ready'; this.serving = this.hold || pitch.phase === 'toss';
    this.ball.position.set(b.x, b.y, b.z); const w3 = V(b.wx, b.wy, b.wz), wl = w3.length();
    if (wl > 1) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(w3.divideScalar(wl), wl * dt * ROLL));      // the real axis, slowed so the eye can follow it
    const onTable = Math.abs(b.x) < T.hw && Math.abs(b.z) < T.hl && b.y > T.y; this.blob.position.set(b.x, (onTable ? T.y : 0) + 0.004, b.z);
    const flying = pitch.phase !== 'ready'; this.path.unshift(this.ball.position.clone()); if (this.path.length > 17) this.path.pop();
    this.trail.forEach((m, i) => { const p = this.path[i + 1]; m.visible = flying && !!p; if (p) m.position.copy(p); });
    this.posePlayer(pitch.bat, 'bat', this.snap ? 1 : dt); this.posePlayer(pitch.field, 'field', this.snap ? 1 : dt);
    for (const m of this.sparks) if (m.visible) { m.life -= dt; m.v.y -= 5 * dt; m.position.addScaledVector(m.v, dt); if (m.life < 0) m.visible = false; }
    for (const m of this.ghosts) if (m.visible) { m.life -= dt * 1.1; m.material.opacity = Math.max(0, m.life) * 0.6; if (m.life < 0) m.visible = false; }
    // the batter's camera leans in on the pitcher for the toss and the swing, then eases back while the ball is on its way
    const lean = !this.holding && (pitch.phase === 'toss' || pitch.phase === 'serve' && pitch.served && pitch.now - pitch.served.at < 0.2);
    this.zoom += ((lean ? 1 : 0) - this.zoom) * (this.snap ? 1 : 1 - Math.exp(-dt * (lean ? 5 : 7)));
    this.cheer = Math.max(0, this.cheer - dt * 0.45);
    this.crowd.forEach((g, i) => { g.position.y = Math.abs(Math.sin(this.time * (this.cheer > 0.05 ? 9 : 1.6) + i * 1.3)) * (0.012 + this.cheer * 0.16); });

    const { bat, field, wide } = this.cams, mv = (k, x, y, z, lx, ly, lz) => { const c = this.cams[k]; c.position.lerp(V(x, y, z), q); this.look[k].lerp(V(lx, ly, lz), q); c.lookAt(this.look[k]); };
    // Follow the player, except the one player at a touch screen: their camera stands where they stepped to, and only the double tap moves it.
    const own = mode === 'solo' ? left : null, quick = this.snap ? 1 : 1 - Math.exp(-dt * 14);
    for (const [k, p, y, z, ly, lz] of [['bat', pitch.bat, 1.72, Math.max(3.75, pitch.bat.z + 1.75), 0.86, -0.7], ['field', pitch.field, 1.78, Math.min(-3.75, pitch.field.z - 1.75), 0.8, 0.7]]) {
      const c = this.cams[k];
      if (k !== own) { mv(k, p.x * 0.55, y, z, p.x * 0.25, ly, lz); continue; }
      const x = this.stand(p), hold = this.holding ? this.frozen = this.frozen ?? c.position.z : this.frozen = null;
      c.position.x += (x - c.position.x) * quick; this.look[k].x += (x - this.look[k].x) * quick; mv(k, c.position.x, y, hold ?? z, this.look[k].x, ly, lz);
    }
    if (mode === 'title') { const a = 0.55 + Math.sin(this.time * 0.12) * 0.5; wide.position.set(Math.sin(a) * 4.6, 2.1, Math.cos(a) * 4.4); this.look.wide.set(0, 1.05, -0.9); wide.lookAt(this.look.wide); }
    else if (mode === 'wide') { if (this.lastMode !== 'wide') { wide.position.set(1.5, 2.1, 1.5); this.look.wide.copy(this.ball.position); } mv('wide', 1.7 + b.x * 0.2, 2.35, 1.3, b.x * 0.8, Math.max(0.5, Math.min(b.y, 2)), Math.max(-6, b.z)); }
    this.lastMode = mode; this.snap = false;

    this.ringFor(pitch.bat, pitch, 'bat', mode === 'split' || mode === 'solo'); this.ringFor(pitch.field, pitch, 'field', mode === 'split' || mode === 'solo');
    const me = left === 'bat' ? pitch.bat : pitch.field; this.drawTrack(pitch, me, me.role, mode === 'solo' && this.guide);
    const cv = this.r.domElement, w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (this.w !== w || this.h !== h || this.dpr !== dpr) { this.w = w; this.h = h; this.dpr = dpr; this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); }
    if (!w || !h) return;
    const draw = (cam, x, vw, minH) => {
      for (const k of ['bat', 'field']) for (const m of this.pads[k].userData.fade) m.opacity = cam === this.cams[k] ? 0.62 : 1;   // see the ball through your own paddle
      cam.aspect = vw / h; const half = Math.tan(minH * Math.PI / 360) / cam.aspect; cam.fov = Math.max(minH === 60 ? 40 : 46, Math.min(minH === 56 ? 90 : 82, 2 * Math.atan(half) * 180 / Math.PI)); cam.zoom = cam === this.cams.bat ? 1 + ZOOM * this.zoom : 1; cam.updateProjectionMatrix();
      this.r.setViewport(x, 0, vw, h); this.r.setScissor(x, 0, vw, h); this.r.render(this.scene, cam);
    };
    if (mode === 'split') { bat.clearViewOffset(); field.clearViewOffset(); const m = Math.floor(w / 2); draw(left === 'bat' ? bat : field, 0, m, 48); draw(left === 'bat' ? field : bat, m, w - m, 48); }
    else if (mode === 'solo') {
      const c = left === 'bat' ? bat : field;
      if (this.inset) c.setViewOffset(w, h, 0, this.inset / 2, w, h); else c.clearViewOffset();   // keep the table above the thumb controls
      draw(c, 0, w, 56);
    } else draw(wide, 0, w, 60);
  }
}
