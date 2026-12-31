// Game flow, keyboard, sound and the on-screen scoreboard.
import { Pitch } from './engine.js';
import * as R from './rules.js';
import { View, TEAM } from './view.js';
import { AI, LEVELS } from './ai.js';
import { swipe, extend, drag } from './gesture.js';
import { racketFrom, velocity, swiped, pushed, ASSIST, SWIPE, FACES, CHARGE, FULL } from './racket.js';
import { SLOW } from './engine.js';
import { aim } from './physics.js';
import { L, lang, setLang, pick, translatePage } from './text.js';
import { LESSONS } from './lessons.js';

const $ = id => document.getElementById(id);
const KEYS = [
  { KeyA: 'l', KeyD: 'r', KeyW: 'u', KeyS: 'd', KeyF: 'a', KeyG: 'b' },
  { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', KeyK: 'a', KeyL: 'b' },
];
const CAPS = [['A', 'D', 'W', 'S', 'F', 'G'], ['←', '→', '↑', '↓', 'K', 'L']];
let NAMES = ['Player 1', 'Player 2'];
const ORD = n => lang === 'zh' ? String(n) : n + (['th', 'st', 'nd', 'rd'][n] || 'th');
const SAVE = 'pongbase-game';

let g = R.newGame(), pitch, state = 'title', wait = 0, wide = false, wideIn = 0, last = 0, result = null, muted = false;
let mode = 'solo', ai = null;           // 'solo' is you against the computer, 'two' is two players on one keyboard
const prefs = { level: 'easy', assist: 'beginner', control: 'stick', face: 'mid', power: 'hold', push: 0.5, sens: 1, lang: 'zh', done: [] };
let lesson = null;                      // the tutorial level being played, see 'tutorial' below
try { Object.assign(prefs, JSON.parse(localStorage.getItem('pongbase-prefs'))); } catch { /* first visit */ }
if (!['easy', 'normal', 'hard'].includes(prefs.level)) prefs.level = 'easy';
if (!Array.isArray(prefs.done)) prefs.done = [];
setLang(prefs.lang);
prefs.assist = { high: 'amateur', low: 'expert', off: 'master' }[prefs.assist] || prefs.assist;      // the names used before there were four levels
if (!ASSIST[prefs.assist]) prefs.assist = 'beginner';
if (prefs.control !== 'swipe') prefs.control = 'stick';
if (prefs.power !== 'slider') prefs.power = 'hold';
prefs.push = Math.max(0, Math.min(1, +prefs.push || 0));
if (!FACES[prefs.face]) prefs.face = 'mid';
const keepPrefs = () => { try { localStorage.setItem('pongbase-prefs', JSON.stringify(prefs)); } catch { /* private window */ } };
const phone = matchMedia('(pointer: coarse)').matches;
let eye = null, spot = null, stroke = null, shot = null, keyStick = false;   // where the finger placed the racket, live swipe, swing waiting to be used
const held = [{}, {}], pressed = [{ a: false, b: false }, { a: false, b: false }];
const view = new View($('view'));

// ---------- sound: all synthesised ----------
let ac = null, crowd = null;
function audio() {
  if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const n = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = n.getChannelData(0); let v = 0;
    for (let i = 0; i < d.length; i++) { v = v * 0.96 + (Math.random() * 2 - 1) * 0.04; d[i] = v * 4; }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(); crowd = ac.createGain(); crowd.gain.value = 0.035;
    s.buffer = n; s.loop = true; f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.5; s.connect(f).connect(crowd).connect(ac.destination); s.start();
  } catch { ac = null; }
}
function tone(f, len, vol, type = 'sine', to = f) {
  if (!ac || muted) return; const t = ac.currentTime, o = ac.createOscillator(), a = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + len);
}
const sound = {
  table: () => tone(1250, 0.06, 0.32, 'triangle', 900), paddle: p => { tone(720, 0.08, 0.4, 'triangle', 420); if (p > 0.9) tone(150, 0.16, 0.5, 'sine', 60); },
  net: () => tone(190, 0.12, 0.25, 'sawtooth', 80), fence: () => { tone(110, 0.3, 0.6, 'square', 50); }, floor: () => tone(500, 0.07, 0.15, 'triangle', 300), swing: () => tone(300, 0.1, 0.05, 'sine', 700),
  roar: v => { if (crowd && !muted) { const t = ac.currentTime; crowd.gain.cancelScheduledValues(t); crowd.gain.setTargetAtTime(0.035 + v * 0.5, t, 0.08); crowd.gain.setTargetAtTime(0.035, t + 0.5 + v, 0.7); } },
  organ: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 0.12, 'square'), i * 130)),
};
function setMute(m) { muted = m; if (crowd) { crowd.gain.cancelScheduledValues(0); crowd.gain.value = m ? 0 : 0.035; } $('mute').textContent = L(m ? 'Sound off' : 'Sound on'); $('mute').setAttribute('aria-pressed', m); }

// ---------- scoreboard ----------
function drawScore() {
  const side = p => { const on = !g.over && state !== 'title' && R.batter(g) === p;
    return `<tr class="${on ? 'up' : ''}"><th scope="row"><i style="background:${TEAM[p]}"></i><span>${L(NAMES[p])}</span></th>` +
      Array.from({ length: R.INNINGS }, (_, i) => `<td class="inn${on && g.inning === i + 1 ? ' now' : ''}">${g.line[p][i] ?? (g.over && p === 1 && i === 8 && g.line[1].length === 8 ? 'X' : '')}</td>`).join('') + `<td class="tot">${R.runs(g, p)}</td><td>${g.hits[p]}</td></tr>`; };
  $('rows').innerHTML = side(0) + side(1);
  for (const [id, n] of [['balls', g.balls], ['strikes', g.strikes], ['outs', g.outs]]) { [...$(id).children].forEach((e, i) => e.classList.toggle('on', i < n)); $(id).setAttribute('aria-label', `${L({ balls: 'Ball', strikes: 'Strike', outs: 'Out' }[id])} ${n}`); }
  $('inning').textContent = g.over ? L('Final') : L(g.half ? 'Bottom {0}' : 'Top {0}', ORD(g.inning));
  view.drawBoard([[L(NAMES[0]), R.runs(g, 0)], [L(NAMES[1]), R.runs(g, 1)]], $('inning').textContent.toUpperCase());
}
// base runners: tokens that walk the diamond one base at a time
const BASE = [[82, 50], [50, 18], [18, 50], [50, 82]];
let tokens = [];
function placeTokens() { $('runners').textContent = ''; tokens = []; g.bases.forEach((on, b) => on && addToken(b)); }
function addToken(b) {
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('r', 8); c.style.fill = TEAM[R.batter(g)];
  const [x, y] = b < 0 ? BASE[3] : BASE[b]; c.style.transform = `translate(${x}px,${y}px)`; $('runners').append(c); const t = { el: c, b }; tokens.push(t); return t;
}
function runBases(moves) {
  for (const [from, to] of moves) {
    const t = from < 0 ? addToken(-1) : tokens.find(k => k.b === from && !k.moving); if (!t) continue;
    t.moving = true;
    for (let b = from + 1, i = 0; b <= to; b++, i++) setTimeout(() => { if (!t.el.isConnected) return; t.el.style.transform = `translate(${BASE[b][0]}px,${BASE[b][1]}px)`; if (b === 3) setTimeout(() => { t.el.remove(); tokens = tokens.filter(k => k !== t); }, 330); }, 60 + i * 340);
    t.b = to;
  }
  setTimeout(() => tokens.forEach(t => t.moving = false), 0);
}

// ---------- control hints ----------
function drawHints() {
  document.body.classList.toggle('touch', mode === 'solo');
  for (const p of mode === 'solo' ? [0] : [0, 1]) {
    const pitching = R.fielder(g) === p, c = CAPS[p], k = i => `<kbd>${c[i]}</kbd>`, ph = pitch.phase;
    let head, rows;
    if (pitching && ph === 'ready') { head = 'Pitching'; rows = [`${k(4)} ${L('Toss the ball')}`, `${k(0)}${k(1)} ${L('Move')}`]; }
    else if (pitching && (ph === 'toss' || ph === 'fault')) { head = 'Strike when the ring closes'; rows = [`${k(4)} ${L('Fastball')}`, `${k(5)} ${L('Curve')}`, `${k(0)}${k(1)} ${L('Aim')}`, `${k(2)} ${L('Deep')}`, `${k(3)} ${L('Short')}`]; }
    else if (pitching) { head = 'Fielding'; rows = [`${k(4)} ${L('Return')}`, `${k(5)} ${L('Dive')}`, `${k(0)}${k(1)}${k(2)}${k(3)} ${L('Move')}`]; }
    else { head = 'Batting'; rows = [`${k(4)} ${L('Contact')}`, `${k(5)} ${L('Power')}`, `${k(0)}${k(1)}${k(2)}${k(3)} ${L('Move, hold to aim')}`]; }
    if (mode === 'solo') {
      rows = pitching && ph === 'ready' ? ['Tap where you want to serve from'] : pitching && (ph === 'toss' || ph === 'fault') ? ['Longer hold is faster, and riskier. Press higher or lower to set where you hit it'] : pitching ? ['Hold where the ball will be, let go to return it'] : ['Longer hold is faster. Drag an arrow for spin. Keep holding to let it pass'];
      rows = rows.map(r => L(r));
      if (slides() && !simple()) {
        rows = [L(pitching && ph === 'ready' ? 'Tap where you want to serve from' : pitching && (ph === 'toss' || ph === 'fault') ? 'Tap the ball when its ring turns yellow for a flat serve, or swipe through it for spin. The slider is the forward speed' : 'The slider is the forward speed. Tap the ball for a flat hit, or swipe through it for spin and direction')];
        head = pitching && ph === 'ready' ? 'Tap to toss the ball' : pitching && ph === 'toss' ? 'Swipe to serve' : pitching ? 'Fielding' : ph === 'ready' ? 'Batting' : 'Swipe through the ball';
      } else if (simple()) {
        rows = [L(pitching && ph === 'ready' ? 'Tap where you want to serve from' : pitching && (ph === 'toss' || ph === 'fault') ? 'Press again, and swipe up through the ball when its ring turns yellow. Lower contact is faster' : pitching ? 'Press where the ball will be, then swipe up through it. Gentle is enough' : 'Press where the ball will be, then swipe through it. The racket starts at your finger')];
        head = pitching && ph === 'ready' ? 'Tap to toss the ball' : pitching && ph === 'toss' ? 'Swipe up to serve' : pitching ? 'Fielding' : ph === 'ready' ? 'Batting' : 'Swipe through the ball';
      } else if (pitching && ph === 'ready') head = 'Tap to toss the ball'; else if (pitching && ph === 'toss') head = 'Let go when the ring closes'; else if (pitching) head = 'Fielding'; else head = ph === 'ready' ? 'Batting' : 'Hold the ring, let go as it closes';
    }
    if (lesson?.steps.length) { head = pick(lesson.demo && lesson.said ? lesson.said : stepNow().say); rows = lesson.demo ? [L('Watch the finger, the stick and the ring.')] : lesson.fb ? [lesson.fb] : []; }
    const html = `<b><i style="background:${TEAM[p]}"></i>${L(NAMES[p])}</b><strong>${L(head)}</strong><p>${rows.map(r => `<span>${r}</span>`).join('')}</p>`, e = $('hint' + p);
    if (e.dataset.h !== html) { e.dataset.h = html; e.innerHTML = html; }
  }
}
// What the ball really did off your racket
function describe(p) {
  const b = pitch.ball, dir = p.role === 'bat' ? -1 : 1, top = b.wx * dir / 6.283, side = Math.abs(b.wy) / 6.283, v = Math.hypot(b.vx, b.vy, b.vz);
  const kmh = (v * 3.6).toFixed(0);
  if (Math.abs(top) < 8 && side < 8) return L('{0} km/h, flat', kmh);
  return side > Math.abs(top) ? L('{0} km/h, sidespin {1} rev/s', kmh, side.toFixed(0)) : L(top > 0 ? '{0} km/h, topspin {1} rev/s' : '{0} km/h, backspin {1} rev/s', kmh, Math.abs(top).toFixed(0));
}
function note(p, text, good) {
  if (mode === 'solo' && p) return; const e = $('note' + p); e.textContent = L(text); e.className = 'note ' + (good ? 'good' : ''); void e.offsetWidth; e.classList.add('show'); }
function banner(big, small, tone) { $('big').textContent = big; $('small').textContent = small; const b = $('banner'); b.className = tone; void b.offsetWidth; b.classList.add('show'); }

// ---------- flow ----------
const who = p => p.role === 'bat' ? R.batter(g) : R.fielder(g);
function onEvent(type, d) {
  if (lesson?.steps.length && drillEvent(type, d)) return;
  if (type === 'bounce') {
    if (d.e === 'net') sound.net(); else if (d.e === 'fence') { sound.fence(); view.burst(d.ball, 16, '#ffd23e'); } else if (d.e === 'floor') sound.floor(); else if (d.e !== 'over') { sound.table(); view.burst(d.ball, 3, '#ffffff', 0.35); }
  } else if (type === 'hit') {
    if (d.phys && who(d.p) === 0) spot = lastTap = null;       // stay put until the next press
    sound.paddle(d.power); view.burst(pitch.ball, d.grade === 'Perfect' ? 14 : 5);
    if (d.phys && who(d.p) === 0) { $('read').textContent = describe(d.p); try { navigator.vibrate?.(12); } catch { /* not supported */ } }
    note(who(d.p), d.grade === 'Perfect' ? 'Perfect!' : d.grade === 'Good' ? 'Good' : d.err == null ? 'Off time' : d.err > 0 ? 'Too early' : 'Too late', d.grade === 'Perfect');
    if (d.p.role === 'bat') sound.roar(0.15);
  } else if (type === 'whiff') note(who(d), d.role === 'bat' && pitch.phase === 'serve' ? d.early ? 'Too early, swing again' : 'Missed, swing again' : 'Missed');
  else if (type === 'swing') sound.swing();
  else if (type === 'toss') tone(500, 0.08, 0.06, 'sine', 800);
  else if (type === 'call') {
    const count = { strikes: g.strikes, balls: g.balls };
    result = R.apply(g, d.call);
    const r = result, runs = r.scored ? L(r.scored > 1 ? '{0} runs in. ' : '{0} run in. ', r.scored) : '';
    const big = r.strikeout ? 'Strikeout' : r.walk ? 'Walk' : { strike: 'Strike', ball: 'Ball', hbp: 'Hit by pitch', caught: 'Caught!', single: 'Single', double: 'Double', homer: r.scored === 4 ? 'Grand slam!' : 'Home run!' }[d.call];
    const hit = ['single', 'double', 'homer'].includes(d.call);
    banner(L(big), runs + L(d.why), d.call === 'homer' ? 'gold' : hit || r.walk || d.call === 'hbp' ? 'for' : 'against');
    if (hit) { wideIn = 0.001; view.cheer = d.call === 'homer' ? 1 : d.call === 'double' ? 0.7 : 0.4; } else if (r.strikeout || d.call === 'caught') view.cheer = 0.45;
    sound.roar(d.call === 'homer' ? 1 : hit || r.scored ? 0.5 : r.strikeout || d.call === 'caught' ? 0.35 : 0.05); if (d.call === 'homer') sound.organ();
    runBases(r.moves); wait = d.call === 'homer' ? 3.4 : hit ? 2.5 : r.strikeout || r.walk || r.scored || d.call !== 'strike' && d.call !== 'ball' ? 2 : 1.45;
    // leave the lamp that ended the at-bat lit until the next pitch
    drawScore(); if (r.strikeout) $('strikes').children[count.strikes]?.classList.add('on'); if (r.walk) $('balls').children[count.balls]?.classList.add('on');
    save();
  }
}
function newPitch(resetSpots) {
  const old = pitch; pitch = new Pitch(onEvent, Math.random, lesson ? lesson.slow : mode === 'solo' ? ASSIST[prefs.assist].slow : SLOW); spot = null; view.lane = 0; lastTap = later = null; placeHome(); wide = false; wideIn = 0;
  if (old && !resetSpots) { pitch.bat.x = old.bat.x; if (mode !== 'solo') pitch.bat.z = old.bat.z; pitch.field.x = Math.max(-0.7, Math.min(0.7, old.field.x)); }
  view.path.length = 0; result = null; placeTokens(); drawScore(); if (lesson?.steps.length) drillPitch();
}
function startHalf() { setControl(); rub = down = null; view.setTeams(R.batter(g)); placeTokens(); newPitch(true); view.cut(); drawHints(); }
function show(id) { for (const s of ['title', 'lessons', 'lesson', 'swap', 'paused', 'final']) $(s).hidden = s !== id; document.body.dataset.screen = id || 'play'; if (id) $(id).querySelector('button')?.focus({ preventScroll: true }); }
function begin(saved, m = mode, level = null) {
  lesson = level; document.body.classList.remove('wide'); if (level) document.body.dataset.lesson = level.steps.length ? 'drill' : 'game'; else delete document.body.dataset.lesson;
  audio(); mode = m; document.body.dataset.mode = m; NAMES = m === 'solo' ? ['You', 'Computer'] : ['Player 1', 'Player 2'];
  ai = m === 'solo' ? new AI(level ? level.steps.length ? 'coach' : 'easy' : prefs.level) : null; spot = stroke = shot = null; $('read').textContent = ''; setStick(0, 0); stick.hand = 'fore'; showHand();
  g = saved || R.newGame(); if (level && level.role !== 'bat' && level.steps.length) g.half = 1; if (g.outs >= R.OUTS && !g.over) R.nextHalf(g); state = 'play'; show(null); startHalf(); document.activeElement?.blur(); }
function swapScreen() {
  R.nextHalf(g); state = 'swap'; $('swapTitle').textContent = L(g.half ? 'Bottom of the {0}' : 'Top of the {0}', ORD(g.inning));
  $('swapText').textContent = mode === 'solo' ? L(R.batter(g) ? 'You pitch. The computer bats.' : 'You bat. The computer pitches.') : L('{0} bats. {1} pitches.', L(NAMES[R.batter(g)]), L(NAMES[R.fielder(g)])); $('swapScore').textContent = L('{0}: {1}. {2}: {3}.', L(NAMES[0]), R.runs(g, 0), L(NAMES[1]), R.runs(g, 1)); show('swap'); startHalf(); save();
}
function finalScreen() {
  state = 'final'; const w = g.winner; $('finalTitle').textContent = w === 'draw' ? L('It’s a draw') : NAMES[w] === 'You' ? L('You win') : L('{0} wins', L(NAMES[w]));
  $('finalText').textContent = L('{0} to {1}', Math.max(R.runs(g, 0), R.runs(g, 1)), Math.min(R.runs(g, 0), R.runs(g, 1))) + (result?.walkoff ? L(' on a walk-off') : '') + L('. Home runs: {0} hit {1}, {2} hit {3}.', L(NAMES[0]), g.hr[0], L(NAMES[1]), g.hr[1]); show('final'); view.cheer = 1; sound.roar(1); sound.organ(); save();
}
function pause(on) { if (on && state === 'play') { state = 'paused'; show('paused'); held.forEach(h => { for (const k in h) h[k] = false; }); } else if (!on && state === 'paused') { state = 'play'; show(null); document.activeElement?.blur(); } }
function save() { if (lesson) return; try { g.over ? localStorage.removeItem(SAVE) : localStorage.setItem(SAVE, JSON.stringify({ g, mode })); } catch { /* private window */ } }
function load() { try { let s = JSON.parse(localStorage.getItem(SAVE)); if (s?.line) s = { g: s, mode: 'two' };  // saves from the first version
  return s && Array.isArray(s.g?.line) && !s.g.over && s.g.line[0].length > 0 ? s : null; } catch { return null; } }

// ---------- input ----------
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) pause(state === 'play'); return; }
  if (e.code === 'KeyM') { if (!e.repeat) setMute(!muted); return; }
  if (state !== 'play') return;
  if (mode === 'solo' && (e.code === 'KeyF' || e.code === 'KeyG')) return;
  if (simple() && !e.repeat) { const f = { KeyW: 'close', KeyS: 'open', KeyA: 'left', KeyD: 'right', Space: 'mid' }[e.code]; if (f) { e.preventDefault(); setFace(f); return; } }
  if (mode === 'solo' && e.code === 'Space') { e.preventDefault(); if (!e.repeat) switchHand(); return; }
  if (mode === 'solo' && (e.code === 'KeyQ' || e.code === 'KeyE')) { if (!e.repeat) step(e.code === 'KeyQ' ? -1 : 1); return; }
  if (slides() && !simple() && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) { e.preventDefault(); setPush(prefs.push + (e.code === 'ArrowUp' ? 0.05 : -0.05)); keepPrefs(); return; }
  if (mode === 'solo' && KEYS[1][e.code]) { e.preventDefault(); return; }
  KEYS.forEach((map, p) => { const k = map[e.code]; if (!k) return; e.preventDefault(); if (!held[p][k]) { held[p][k] = true; if (k === 'a' || k === 'b') pressed[p][k] = true; } });
});
addEventListener('keyup', e => KEYS.forEach((map, p) => { const k = map[e.code]; if (k) held[p][k] = false; }));
addEventListener('blur', () => pause(true)); document.addEventListener('visibilitychange', () => document.hidden && pause(true));

// Left thumb: a mushroom stick that tilts the racket and springs back. Right thumb: press to place it, flick to swing.
const stickEl = $('stick'), pad = $('pad'), ink = $('ink'), pen = ink.getContext('2d'), stick = { x: 0, y: 0, hand: 'fore', id: null };
const now = e => e.timeStamp || performance.now();
function setStick(x, y) { const l = Math.max(1, Math.hypot(x, y)); stick.x = x / l; stick.y = y / l; $('cap').style.transform = `translate(${stick.x * 40}px,${-stick.y * 40}px)`; }
function moveStick(e) {
  const r = stickEl.getBoundingClientRect(), dead = v => Math.abs(v) < 0.1 ? 0 : v;
  setStick(dead((e.clientX - r.left - r.width / 2) / 46), dead(-(e.clientY - r.top - r.height / 2) / 46));
}
stickEl.addEventListener('pointerdown', e => { e.preventDefault(); stick.id = e.pointerId; try { stickEl.setPointerCapture(e.pointerId); } catch { /* already gone */ } stick.tap = { x: e.clientX, y: e.clientY, t: now(e) }; });
stickEl.addEventListener('pointermove', e => {
  if (stick.id !== e.pointerId) return;
  if (stick.tap && Math.hypot(e.clientX - stick.tap.x, e.clientY - stick.tap.y) < 9 && now(e) - stick.tap.t < 240) return;      // may still be a tap
  stick.tap = null; moveStick(e);
});
function switchHand() { stick.hand = stick.hand === 'fore' ? 'back' : 'fore'; showHand(); note(0, stick.hand === 'fore' ? 'Forehand' : 'Backhand'); try { navigator.vibrate?.(8); } catch { /* not supported */ } }
function showHand() { $('cap').textContent = L(stick.hand === 'fore' ? 'FH' : 'BH'); stickEl.setAttribute('aria-label', L(stick.hand === 'fore' ? 'Forehand' : 'Backhand')); }
stickEl.addEventListener('pointerup', e => { if (stick.id === e.pointerId && stick.tap && now(e) - stick.tap.t < 240 && state === 'play') switchHand(); });

// ---------- simple controls: five set faces and a swipe through the ball ----------
// The tutorial teaches the stick, so it always uses the full controls.
const simple = () => mode === 'solo' && !lesson && prefs.control === 'swipe';
// The racket is under the finger and hits what it touches: the simple controls, and the full ones with the power slider.
const slides = () => simple() || mode === 'solo' && !lesson && prefs.power === 'slider';
let rub = null, ballAt = null;          // the press being swung, and where the ball was on the screen a frame ago
const LINGER = 130;                    // ms the racket stays out after a tap, for a ball that is just arriving
const SWUNG = 300, START = 12;          // a swing starts once the finger has moved this many px, and lasts this many ms
const HOME = { bat: { x: 0.3, y: 0.98, z: 1.85 }, field: { x: -0.3, y: 0.98, z: -1.75 } };      // where the racket waits before the first press
function setControl() { document.body.dataset.control = simple() ? 'swipe' : slides() ? 'power' : 'stick'; if (!slides()) rub = ballAt = null; }
function placeHome() { const k = me().role, h = HOME[k]; view.hand = { ...h, x: h.x + view.stand(me()) }; }
function setFace(f) { prefs.face = f; keepPrefs(); showFace(); try { navigator.vibrate?.(8); } catch { /* not supported */ } }
function showFace() { for (const b of $('faces').children) b.setAttribute('aria-checked', b.dataset.face === prefs.face); }
for (const b of $('faces').children) { b.addEventListener('pointerdown', e => { e.preventDefault(); setFace(b.dataset.face); }); b.addEventListener('click', () => { if (prefs.face !== b.dataset.face) setFace(b.dataset.face); b.blur(); }); }
// The racket is put where the finger presses, and swings with it. One press is one swing: to swing again, press again.
function rubDown(e) {
  const t = performance.now(), toss = R.fielder(g) === 0 && pitch.phase === 'ready'; view.unzoom();
  rub = { id: e.pointerId, x: e.clientX, y: e.clientY, at: 0, from: 0, spent: toss, pts: [{ x: e.clientX, y: e.clientY, t }] }; placeRacket();
  if (toss) { const { clientX: x, clientY: y } = e, go = () => { spot = view.locate(pitch, me(), x, y); pressed[0].a = true; }; if (sideOf(x)) later = { t: t + DOUBLE + 10, go }; else go(); }      // near the side it may be half of a double tap
}
function rubMove(e) {
  if (rub.up) return; const t = performance.now(); for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) rub.pts.push({ x: q.clientX, y: q.clientY, t });
  if (!rub.from && Math.hypot(e.clientX - rub.x, e.clientY - rub.y) > START) rub.from = t;
}
function rubUp(e) { if (rub?.id === e.pointerId && !rub.up) { rub.up = true; rub.left = performance.now(); } }
function placeRacket() { const p = me(), q = rub.pts[rub.pts.length - 1]; view.hand = view.under(p.role, q.x, q.y, HOME[p.role].z); }
// Is the racket under the finger on the ball? Both have moved since the last frame, so the way between counts too.
function swipeHit() {
  const box = ink.getBoundingClientRect(), [bx, by] = view.onScreen(me().role, pitch.ball), b = { x: bx + box.left, y: by + box.top }, was = ballAt || b; ballAt = b;
  if (!rub) return null;
  if (!rub.up || rub.at < rub.pts.length - 1) placeRacket();
  const t = performance.now(), pts = rub.pts.slice(rub.at), end = pts[pts.length - 1]; rub.at = rub.pts.length - 1;
  const help = SWIPE[prefs.assist], serve = pitch.phase === 'toss', push = !simple();
  if (push && rub.from && !rub.hit) rub.v = across(end, serve);
  // Power slider: a press that lifts without a swipe is a flat hit, with the slider's speed and nothing across. The ball may
  // have been at the finger at any time from the press until just after it lifts.
  if (push && !rub.from && !rub.spent && !rub.done) {
    const d = Math.hypot(b.x - end.x, b.y - end.y); if (d <= help.reach) { rub.met = t; rub.off = Math.sign(b.x - end.x) * d / help.reach; }
    if (!rub.up) return null; if (t - rub.left > LINGER) { rub.done = true; return null; }
    if (wide || !pitch.open(me()) || !(t - rub.met < TAP)) return null;
    rub.done = true; return meet(b, box, t, { v: pushed(prefs.push, 0, 0, serve), stick: { x: stick.x, y: stick.y, hand: stick.hand }, k: prefs.push }, serve, rub.off);
  }
  if (rub.from && t - rub.from > SWUNG) rub.spent = true;
  if (!rub.from || rub.spent || rub.done || wide || !pitch.open(me())) { if (rub.up) rub.done = true; return null; }
  if (rub.up) rub.done = true;          // lifted: this was the last stretch of the swing
  let d = 1e9, side = 0; const n = Math.max(6, pts.length * 3);
  for (let i = 0; i <= n; i++) { const u = i / n, f = u * (pts.length - 1), k = Math.min(pts.length - 1, Math.floor(f)), a = pts[k], c = pts[Math.min(pts.length - 1, k + 1)], x = a.x + (c.x - a.x) * (f - k), y = a.y + (c.y - a.y) * (f - k), dx = was.x + (b.x - was.x) * u - x, r = Math.hypot(dx, was.y + (b.y - was.y) * u - y); if (r < d) { d = r; side = Math.sign(dx) || 1; } }
  if (d > help.reach) return null;
  if (push) { const v = rub.v = across(end, serve); return meet(b, box, t, { v: { ...v, fwd: pushed(prefs.push, 0, 0, serve).fwd }, stick: { x: stick.x, y: stick.y, hand: stick.hand }, k: prefs.push }, serve, side * d / help.reach); }
  const [vx, vy] = pace(end); return meet(b, box, t, swiped(prefs.face, vx, vy, serve, prefs.sens), serve, side * d / help.reach);
}
// The finger's speed in px/ms, right and up: over the last moment, or over the whole swing if it has only just begun.
function pace(end) {
  let first = rub.pts.find(q => end.t - q.t < 80) || rub.pts[0]; if (end.t - first.t < 16) first = [...rub.pts].reverse().find(q => end.t - q.t >= 16) || rub.pts[0];
  const ms = Math.max(16, end.t - first.t); return [(end.x - first.x) / ms, (first.y - end.y) / ms];
}
function across(end, serve) { const [vx, vy] = pace(end); return pushed(prefs.push, vx, vy, serve, prefs.sens); }
function meet(b, box, t, s, serve, off) {
  const r = racketFrom(s.stick, s.v, serve), help = SWIPE[prefs.assist];
  rub.spent = true; rub.hit = { t, x: b.x - box.left, y: b.y - box.top, k: s.k };
  return { off, shot: () => ({ r, assist: !simple() ? prefs.assist : serve ? help.serve : help.hit }) };
}
function slideInput(i) {
  const f = FACES[prefs.face], hit = swipeHit(), h = view.hand;
  return { x: 0, y: 0, a: i.a, b: false, touch: true, phys: true, swipe: true, assist: prefs.assist, at: pitch.phase === 'ready' ? spot : { x: h.x, y: h.y, z: h.z }, stand: view.stand(me()), eye: view.cams.bat.position, stick: simple() ? { x: f.x, y: f.y, hand: 'fore' } : stick, hit };
}
function drawArrow(x, y, dx, dy) {
  const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n, h = Math.min(24, 8 + n * 0.3), ex = x + dx, ey = y + dy;
  for (const [c, w] of [['#0b1230', 13], ['#ffe14a', 7]]) { pen.strokeStyle = pen.fillStyle = c; pen.lineWidth = w; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(ex, ey); pen.moveTo(ex - ux * h - uy * h * 0.7, ey - uy * h + ux * h * 0.7); pen.lineTo(ex, ey); pen.lineTo(ex - ux * h + uy * h * 0.7, ey - uy * h - ux * h * 0.7); pen.stroke(); }
}
function drawRub() {
  const p = me(), t = performance.now(), c = pitch.phase === 'toss' && p.role === 'field' || p.role === 'bat' && pitch.phase === 'serve' && pitch.ball.z > -0.4 || p.role === 'field' && pitch.phase === 'return';
  pen.lineCap = pen.lineJoin = 'round';
  // the ball's target: thin while it cannot be hit yet, thick and yellow when it can
  if (c && !wide) { const [x, y] = view.onScreen(p.role, pitch.ball), on = pitch.open(p); pen.globalAlpha = on ? 1 : 0.55; pen.strokeStyle = on ? '#ffe14a' : '#fff'; pen.lineWidth = on ? 5 : 2; pen.beginPath(); pen.arc(x, y, 20, 0, 7); pen.stroke(); }
  if (!rub) { pen.globalAlpha = 1; return; }
  const box = ink.getBoundingClientRect(), pts = rub.pts.filter(q => t - q.t < 260), end = rub.pts[rub.pts.length - 1];
  if (simple()) for (let i = 1; i < pts.length; i++) { const a = 1 - (t - pts[i].t) / 260; pen.globalAlpha = a; pen.strokeStyle = '#ffe14a'; pen.lineWidth = 3 + 9 * a; pen.beginPath(); pen.moveTo(pts[i - 1].x - box.left, pts[i - 1].y - box.top); pen.lineTo(pts[i].x - box.left, pts[i].y - box.top); pen.stroke(); }
  else if (rub.v && rub.from) {
    // the racket's speed across the net, from where the finger pressed: longer is faster. It stays as it was at the hit, or at its fastest after a miss.
    const len = Math.hypot(rub.v.right, rub.v.up) * 20, was = rub.arrow, held = !rub.hit && (rub.up || t - rub.from > SWUNG), since = rub.hit ? rub.hit.t : held ? rub.end ??= t : t, a = 1 - Math.max(0, t - since - 150) / 350;
    if (!held || !was) rub.arrow = { len, dx: rub.v.right * 20, dy: -rub.v.up * 20 };
    if (a > 0 && rub.arrow.len > 4) { pen.globalAlpha = a; drawArrow(rub.x - box.left, rub.y - box.top, rub.arrow.dx, rub.arrow.dy); }
  }
  // how far the racket reaches around the finger. Dashed once this press has been swung.
  if (!rub.up) { pen.globalAlpha = rub.spent ? 0.4 : 0.9; pen.strokeStyle = '#ffeecb'; pen.lineWidth = 4; pen.setLineDash(rub.spent ? [6, 8] : []); pen.beginPath(); pen.arc(end.x - box.left, end.y - box.top, SWIPE[prefs.assist].reach, 0, 7); pen.stroke(); pen.setLineDash([]); }
  if (rub.hit) { const a = 1 - (t - rub.hit.t) / 380; if (a > 0) { pen.globalAlpha = a; pen.strokeStyle = rub.hit.k >= 1 ? '#ff5a3d' : '#fff'; pen.lineWidth = 6; pen.beginPath(); pen.arc(rub.hit.x, rub.hit.y, 20 + (1 - a) * (30 + 50 * rub.hit.k), 0, 7); pen.stroke(); } }
  pen.globalAlpha = 1;
}

// ---------- stepping aside ----------
// Two quick taps near the left or right edge of the screen move the player one place that way: from the middle to the side
// line of the table, or from the far side back to the middle. Every pitch starts in the middle.
const DOUBLE = 280, TAP = 220;          // ms between the two taps, and the longest a tap may last
let lastTap = null, down = null, later = null, stepped = null;
const sideOf = x => { const r = pad.getBoundingClientRect(), u = (x - r.left) / r.width; return u < 1 / 3 ? -1 : u > 2 / 3 ? 1 : 0; };
function step(d) {
  if (state !== 'play' || mode !== 'solo' || wide || R.fielder(g) === 0 && pitch.phase === 'toss') return;      // the server stays with the toss
  later = null; stepped = { d, t: performance.now() }; const to = Math.max(-1, Math.min(1, (view.lane || 0) + d)); if (to === view.lane) return;
  view.lane = to; spot = rub = stroke = null; placeHome(); try { navigator.vibrate?.(8); } catch { /* not supported */ }
}
// Is this press the second half of a double tap? Then it is a step, and never a swing.
function doubleTap(e) {
  const t = performance.now(), side = sideOf(e.clientX), was = lastTap; lastTap = null; down = { x: e.clientX, y: e.clientY, t, id: e.pointerId };
  if (!was || !side || was.side !== side || t - was.t > DOUBLE || Math.hypot(e.clientX - was.x, e.clientY - was.y) > 90 || wide || R.fielder(g) === 0 && pitch.phase === 'toss') return false;
  if (slides() && !simple() && pitch.open(me())) { const o = ink.getBoundingClientRect(), [x, y] = view.onScreen(me().role, pitch.ball); if (Math.hypot(x + o.left - e.clientX, y + o.top - e.clientY) < SWIPE[prefs.assist].reach) return false; }      // the ball is right there: hit it
  down = null; step(side); return true;
}
function tapEnd(e) { if (down?.id === e.pointerId) { const t = performance.now(); if (t - down.t < TAP && Math.hypot(e.clientX - down.x, e.clientY - down.y) < START) lastTap = { x: down.x, y: down.y, t, side: sideOf(down.x) }; down = null; } }
function drawStep(w, h) {
  if (!stepped) return; const u = (performance.now() - stepped.t) / 420; if (u > 1) { stepped = null; return; }
  const x = stepped.d < 0 ? 40 - u * 16 : w - 40 + u * 16, y = h * 0.5; pen.globalAlpha = 1 - u; pen.strokeStyle = '#ffeecb'; pen.lineWidth = 7; pen.lineCap = pen.lineJoin = 'round';
  for (const o of [0, 18]) { pen.beginPath(); pen.moveTo(x - stepped.d * (12 + o), y - 20); pen.lineTo(x + stepped.d * (4 - o), y); pen.lineTo(x - stepped.d * (12 + o), y + 20); pen.stroke(); } pen.globalAlpha = 1;
}

// Power slider: the speed toward the net. Stays where it is put.
const power = $('power');
function setPush(v) { prefs.push = Math.max(0, Math.min(1, v)); $('knob').style.left = $('fill').style.width = `${prefs.push * 100}%`; const n = Math.round(prefs.push * 100); $('pushText').textContent = `${n}%`; power.setAttribute('aria-valuenow', n); }
function pushTo(e) { const r = $('rail').getBoundingClientRect(); setPush((e.clientX - r.left) / r.width); }
power.addEventListener('pointerdown', e => { e.preventDefault(); try { power.setPointerCapture(e.pointerId); } catch { /* already gone */ } pushTo(e); });
power.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) pushTo(e); });
power.addEventListener('pointerup', keepPrefs);
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) stickEl.addEventListener(t, e => { if (stick.id === e.pointerId) { stick.id = null; setStick(0, 0); } });

const me = () => R.batter(g) === 0 ? pitch.bat : pitch.field;
const charge = () => stroke && !stroke.done && !stroke.toss ? Math.min(1, stroke.held / CHARGE) : 0;
pad.addEventListener('pointerdown', e => {
  if (state !== 'play' || mode !== 'solo' || lesson?.demo || !slides() && stroke && !stroke.done && now(e) - stroke.last < 500) return;   // one finger at a time, but never get stuck on a lost one
  e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  if (doubleTap(e)) return;
  if (slides()) return rubDown(e);
  fingerDown(e.clientX, e.clientY, e.pointerId, now(e));
});
// The three things a finger does. The tutorial's demonstration plays through these too.
function fingerDown(x, y, id, t) {
  stroke = swipe(x, y); stroke.id = id; stroke.last = t; stroke.held = 0;
  view.unzoom(); spot = stroke.spot = view.locate(pitch, me(), x, y);        // the racket's place is fixed here; sliding only shapes the swing
  if (R.fielder(g) === 0 && pitch.phase === 'ready') stroke.toss = true;      // this touch picks where to serve from and tosses the ball
}
pad.addEventListener('pointermove', e => {
  if (slides()) { if (rub?.id === e.pointerId && (e.pointerType !== 'mouse' || e.buttons)) rubMove(e); return; }
  if (!stroke || stroke.id !== e.pointerId || stroke.done) return;
  extend(stroke, e.clientX, e.clientY);
  stroke.last = now(e);
});
pad.addEventListener('pointerup', e => {
  tapEnd(e); if (slides()) return rubUp(e);
  if (!stroke || stroke.id !== e.pointerId || stroke.done) return;
  fingerUp(e.clientX, e.clientY);
});
function fingerUp(x, y) {
  const s = stroke, k = charge(); extend(s, x, y); s.done = true; s.end = performance.now();
  if (state !== 'play') return;
  if (s.toss) { const go = () => { pressed[0].a = true; }; if (pitch.phase === 'ready') { if (s.id !== 'demo' && sideOf(s.x0)) later = { t: performance.now() + DOUBLE + 10, go }; else go(); } return; }
  const due = pitch.cue(me()); if (lesson) lesson.due = due ?? ((me().role === 'bat' ? pitch.ball.z > me().z : pitch.ball.z < me().z) ? -1 : 1);
  if (!pitch.swingable(me())) return;    // nothing to hit yet: that was only placing the racket
  eye = { x: view.cams.bat.position.x, y: view.cams.bat.position.y, z: view.cams.bat.position.z };
  const v = velocity(k, drag(s), pitch.phase === 'toss', prefs.sens), serve = pitch.phase === 'toss', tilt = { x: stick.x, y: stick.y, hand: stick.hand }; s.v = v;
  if (lesson) lesson.swing = { v, fill: k, drag: drag(s), stick: tilt, hand: tilt.hand, lane: view.lane || 0 };
  shot = () => ({ r: racketFrom(tilt, v, serve), assist: helpNow() });
}
const helpNow = () => lesson ? 'beginner' : prefs.assist;
for (const t of ['pointercancel', 'lostpointercapture']) pad.addEventListener(t, e => { rubUp(e); if (stroke?.id === e.pointerId && !stroke.done) { stroke.done = true; stroke.end = performance.now(); } });
// iOS starts its long-press selection and magnifier from touchstart, whatever the styles and pointer events say,
// so touches are claimed here. Buttons keep theirs, or they would stop clicking; menus keep theirs, so they can scroll.
const claim = e => { if (state === 'play' && !e.target.closest?.('button') && e.cancelable) e.preventDefault(); };
for (const t of ['touchstart', 'touchmove', 'touchend']) document.addEventListener(t, claim, { passive: false });
for (const t of ['selectstart', 'dragstart', 'contextmenu', 'gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault());
function arrow(x, y, ax, ay, full) {
  if (Math.hypot(ax, ay) < 8) return; const a = Math.atan2(ay, ax); pen.strokeStyle = full ? '#ff5a3d' : '#ffe14a'; pen.lineWidth = 7; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x + ax, y + ay);
  for (const d of [2.5, -2.5]) { pen.moveTo(x + ax, y + ay); pen.lineTo(x + ax + Math.cos(a + d) * 17, y + ay + Math.sin(a + d) * 17); } pen.stroke();
}
// When the ball will arrive outside the picture, point to the side the view should move to
function drawEdge(w) {
  const p = me(), c = p.role === 'bat' ? pitch.phase === 'serve' && pitch.ball.z > 0 : pitch.phase === 'return'; if (!c) return;
  const at = pitch.crossing(p); if (!at) return; const [x, y] = view.onScreen(p.role, { x: at.x, y: at.y, z: p.z }); if (x > 24 && x < w - 24) return;
  const d = x < 24 ? -1 : 1, ex = d < 0 ? 16 : w - 16, ey = Math.max(150, Math.min(ink.clientHeight - 210, y)); pen.fillStyle = '#ffe14a'; pen.beginPath(); pen.moveTo(ex, ey); pen.lineTo(ex - d * 26, ey - 22); pen.lineTo(ex - d * 26, ey + 22); pen.fill();
  if (view.lane !== d) { pen.font = '600 15px "Barlow Semi Condensed", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif'; pen.textAlign = d < 0 ? 'left' : 'right'; pen.lineWidth = 4; pen.strokeStyle = '#0b1230'; const tx = d < 0 ? 12 : w - 12; pen.strokeText(L('Tap twice'), tx, ey + 44); pen.fillText(L('Tap twice'), tx, ey + 44); }
}
function drawInk() {
  const w = ink.clientWidth, h = ink.clientHeight; if (ink.width !== w || ink.height !== h) { ink.width = w; ink.height = h; }
  pen.clearRect(0, 0, w, h); if (state !== 'play' || mode !== 'solo') return;
  drawStep(w, h);
  if (slides()) { drawEdge(w); return drawRub(); }
  if (!stroke || stroke.done) drawEdge(w);
  if (!stroke) return;
  const fade = stroke.done ? 1 - (performance.now() - stroke.end) / 650 : 1; if (fade <= 0 || stroke.toss && !lesson?.demo) return;
  const [x, y] = view.onScreen(me().role, stroke.spot);
  pen.lineCap = 'round'; pen.globalAlpha = fade;
  // serving: a line across at the height the ball will be struck, to where the toss comes down
  if (stroke.spot.serve && !stroke.done && pitch.phase === 'toss') { const [bx, by] = view.onScreen('field', { x: pitch.ball.x, y: stroke.spot.y, z: pitch.ball.z }); pen.strokeStyle = '#ffeecb'; pen.lineWidth = 3; pen.setLineDash([7, 8]); pen.beginPath(); pen.moveTo(Math.min(x, bx) - 90, by); pen.lineTo(Math.max(x, bx) + 90, by); pen.stroke(); pen.setLineDash([]); }
  if (!stroke.done) {
    // forward speed: a ring that fills around the finger while it is held
    const k = charge(), due = pitch.cue(me()), hot = due != null && Math.abs(due) < 0.035; pen.lineWidth = 9; pen.strokeStyle = hot ? '#fff' : 'rgba(11,18,48,.55)'; pen.beginPath(); pen.arc(x, y, 54, 0, 7); pen.stroke();
    pen.strokeStyle = k >= 1 ? '#ff5a3d' : '#ffe14a'; pen.beginPath(); pen.arc(x, y, 54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); pen.stroke();
    // timing: a white ring closes onto it, drawn wide enough to see past the thumb
    if (due != null && due < 0.45 && due > -0.05) { pen.lineWidth = hot ? 7 : 4; pen.strokeStyle = hot ? '#ffe14a' : '#fff'; pen.beginPath(); pen.arc(x, y, 63 + Math.max(0, due) * 260, 0, 7); pen.stroke(); }
  } else if (stroke.v) {
    // the swing that was made: a disc for forward, an arrow for up and across
    const { fwd } = stroke.v; pen.fillStyle = '#ffe14a'; pen.beginPath(); pen.arc(x, y, 5 + fwd * 2.2, 0, 7); pen.fill();
  }
  // the arrow is the swing: from where the finger pressed to where it is, or where it let go. Red once it is at full strength.
  const d = drag(stroke), box = ink.getBoundingClientRect(); if (d.right || d.up) arrow(stroke.x0 - box.left, stroke.y0 - box.top, d.right, -d.up, Math.hypot(d.right, d.up) >= FULL / prefs.sens);
  if (lesson?.demo) { pen.globalAlpha = stroke.done ? fade * 0.5 : 0.85; pen.fillStyle = '#ffeecb'; pen.strokeStyle = '#1b2136'; pen.lineWidth = 3; pen.beginPath(); pen.arc(stroke.x - box.left, stroke.y - box.top, 24, 0, 7); pen.fill(); pen.stroke(); }
  pen.globalAlpha = 1;
}
const keys = p => { const h = held[p], i = { x: (h.r ? 1 : 0) - (h.l ? 1 : 0), y: (h.u ? 1 : 0) - (h.d ? 1 : 0), a: pressed[p].a, b: pressed[p].b }; pressed[p].a = pressed[p].b = false; return i; };

function input(p, dt) {
  if (p === 1 && lesson?.steps.length && (R.batter(g) === 1 || pitch.phase === 'return')) return { x: 0, y: 0, a: false, b: false, phys: true };   // the machine only serves
  if (p === 1 && ai) return ai.input(pitch, R.batter(g) === 1 ? pitch.bat : pitch.field, dt);
  if (later && performance.now() >= later.t) { const go = later.go; later = lastTap = null; if (pitch.phase === 'ready') go(); }
  const i = keys(p); if (mode !== 'solo') return i;
  if (stick.id == null && (i.x || i.y || keyStick)) { const k = 0.7 / Math.max(1, Math.hypot(i.x, i.y)); setStick(i.x * k, i.y * k); keyStick = !!(i.x || i.y); }   // W A S D work the stick on a computer, short of the rim
  if (slides()) return slideInput(i);
  const o = { stand: view.stand(me()), x: 0, y: 0, a: i.a, b: false, touch: true, phys: true, assist: helpNow(), at: spot, eye: stroke?.done && eye || view.cams.bat.position, stick, charge: charge() }; if (shot) { o.a = true; o.shot = shot; shot = null; } return o;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  if (state === 'play') tick(dt);
  view.inset = mode === 'solo' && innerHeight > 500 ? 110 : 0; view.swipe = slides(); view.own = me().role; view.holding = !view.swipe && !!stroke && !stroke.done; view.pull = { beginner: 60, amateur: 60, expert: 35, master: 0 }[helpNow()]; view.guide = mode === 'solo' && helpNow() !== 'master'; drawInk();
  view.render(pitch, state === 'paused' ? 0 : dt, state === 'title' ? 'title' : wide ? 'wide' : mode === 'solo' ? 'solo' : 'split', R.batter(g) === 0 ? 'bat' : 'field');
}
function tick(dt) {
  const bat = R.batter(g);
  if (lesson?.steps.length && !drillTick(dt)) return;
  if (stroke && !stroke.done) stroke.held += dt * pitch.slow;
  pitch.update(dt, input(bat, dt), input(1 - bat, dt));
  // once a hit has beaten the fielder, open up to one wide camera
  if (!wide && (wideIn > 0 || pitch.phase === 'return' && pitch.ball.z < pitch.field.z - 0.35)) wide = true;
  document.body.classList.toggle('wide', wide);
  drawHints();
  if (lesson?.steps.length) return;
  if (pitch.phase === 'dead' && (wait -= dt) <= 0) {
    if (lesson && (result.scored || result.halfOver || result.gameOver)) { document.body.classList.remove('wide'); return endLevel(R.runs(g, 0) > 0); }
    const r = result; if (r.gameOver) finalScreen(); else if (r.halfOver) swapScreen(); else newPitch(false); document.body.classList.remove('wide'); }
}

// ---------- home and language ----------
const click = (id, f) => $(id).addEventListener('click', f);
function home() { lesson = null; delete document.body.dataset.lesson; document.body.classList.remove('wide'); state = 'title'; g = R.newGame(); mode = 'solo'; document.body.dataset.mode = 'solo'; retext(); startHalf(); show('title'); }
function retext() {
  translatePage(); showHand(); setMute(muted);
  const s = load(); $('continue').hidden = !s; if (s) $('continue').textContent = L('Resume, {0}', L(s.g.half ? 'bottom {0}' : 'top {0}', ORD(s.g.inning)));
  $('learn').textContent = prefs.done.length ? L('Tutorial, {0} of {1} done', prefs.done.length, LESSONS.length) : L('Tutorial'); drawScore();
}

// ---------- tutorial ----------
let picked = 0;
function lessonList() {
  if (lesson) { lesson = null; delete document.body.dataset.lesson; } document.body.classList.remove('wide'); state = 'title'; g = R.newGame(); startHalf();
  $('levels').innerHTML = LESSONS.map((l, i) => `<li><button class="lv" data-i="${i}"><b>${i + 1}</b><span>${pick(l.name)}</span><em>${prefs.done.includes(LESSONS[i].id) ? L('cleared') : ''}</em></button></li>`).join('');
  show('lessons'); const next = LESSONS.findIndex((_, i) => !prefs.done.includes(LESSONS[i].id)); $('levels').querySelectorAll('button')[Math.max(0, next)].focus({ preventScroll: true });
}
$('levels').addEventListener('click', e => { const b = e.target.closest('button'); if (b) openLevel(+b.dataset.i); });
function openLevel(i) { picked = i; card(L('Level {0}', i + 1), pick(LESSONS[i].name), pick(LESSONS[i].how), `${L('Goal')}：${pick(LESSONS[i].goal)}`, L('Start'), () => play(false), LESSONS[i].steps.length > 0); }
let onGo = null;
function card(no, name, how, goal, go, act, demo) {
  begin(null, 'solo', { ...LESSONS[picked], at: 0, n: 0 }); state = 'lesson'; onGo = act;
  $('lessonNo').textContent = no; $('lessonName').textContent = name; $('lessonHow').textContent = how; $('goal').textContent = lang === 'zh' ? goal : goal.replace('：', ': '); $('goal').hidden = !goal; $('lessonGo').textContent = go; $('lessonDemo').hidden = !demo; show('lesson');
}
click('lessonGo', () => { audio(); onGo(); }); click('lessonDemo', () => { audio(); play(true); });
function play(demo) { begin(null, 'solo', { ...LESSONS[picked], at: 0, n: 0, demo, tries: 0 }); }
const stepNow = () => lesson.steps[Math.min(lesson.at, lesson.steps.length - 1)];
function drawBar() {
  const s = stepNow(); $('lname').textContent = `${L('Level {0}', picked + 1)} ${pick(lesson.name)}`; $('demoTag').hidden = !lesson.demo;
  const total = lesson.steps.reduce((a, q) => a + q.n, 0), got = lesson.steps.slice(0, lesson.at).reduce((a, q) => a + q.n, 0) + (lesson.at < lesson.steps.length ? lesson.n : 0);
  $('dots').innerHTML = lesson.demo ? '' : Array.from({ length: total }, (_, i) => `<i class="${i < got ? 'on' : ''}"></i>`).join(''); $('dots').setAttribute('aria-label', `${got} / ${total}`); void s;
}
// Set up one practice ball.
function drillPitch() {
  const s = stepNow(), b = lesson.ball = s.ball(lesson.n); Object.assign(lesson, { over: 0, swing: null, due: undefined, hit: null, lead: lesson.role === 'field' ? 1.1 : 0, plan: null, said: s.say });
  if (lesson.demo) { stroke = null; setStick(0, 0); }
  drawBar();
  if (lesson.role === 'bat') { ai.plan(pitch); Object.assign(ai, { kind: b.kind, x: b.x, y: b.y, serveErr: 0, spot: 0 }); }
  if (lesson.role === 'field') {
    // the batter's return, struck from the far end
    const from = { x: 0.1, y: 1, z: 1.75 }; Object.assign(pitch.ball, aim(from, b.tx, -0.75, 5.2, { top: 120 }), from); lesson.shot = { ...pitch.ball }; pitch.phase = 'return'; pitch.touches = 1;
  }
}
// Runs before the pitch moves. False holds everything still.
function drillTick(dt) {
  if (lesson.lead > 0) { lesson.lead -= dt; drawHints(); return false; }
  if (lesson.demo && !lesson.over) demoTick();
  if (lesson.over && (lesson.over -= dt) <= 0) {
    if (lesson.at >= lesson.steps.length) { if (lesson.demo) openLevel(picked); else endLevel(true); return false; }
    document.body.classList.remove('wide'); newPitch(true); return false;
  }
  return true;
}
function endLevel(won) {
  const last = picked === LESSONS.length - 1; if (won && !prefs.done.includes(LESSONS[picked].id)) { prefs.done.push(LESSONS[picked].id); keepPrefs(); }
  if (won) { sound.organ(); view.cheer = 1; }
  if (!won) return card(L('Level {0}', picked + 1), L('Not this time'), L('Three outs before you scored. Have another go.'), '', L('Try again'), () => play(false), false);
  const all = prefs.done.length === LESSONS.length;
  if (last) return card(L('Level {0}', picked + 1), L(all ? 'Tutorial complete!' : 'Level cleared!'), L('You know every control now. Try a full game.'), '', L('Play the computer'), () => begin(null, 'solo'), false);
  const n = picked + 1; card(L('Level {0}', picked + 1), L('Level cleared!'), pick(LESSONS[picked].name), '', L('Next level'), () => openLevel(n), false);
}
// One practice ball is settled: well done, or what to change.
function settle(ok, text) {
  if (lesson.over) return; lesson.over = lesson.role === 'serve' || !ok ? 1.9 : 1.6; lesson.fb = text || '';
  if (ok) { lesson.tries = 0; if (++lesson.n >= (lesson.demo ? Math.min(2, stepNow().n) : stepNow().n)) { lesson.at++; lesson.n = 0; } tone(880, 0.15, 0.12, 'sine', 1320); }
  else if (lesson.demo && ++lesson.tries > 4) { lesson.at = lesson.steps.length; }
  banner(L(ok ? 'Nice!' : 'Next one'), text || '', ok ? 'for' : 'against'); drawBar();
}
const spinSaid = b => lesson.steps[lesson.at]?.tell ? pick(b.kind === 'top' ? ['這球是上旋', 'That was topspin'] : ['這球是下旋', 'That was backspin']) : '';
// True when the event was dealt with here, false to let the usual sounds and sparks play.
function drillEvent(type, d) {
  const s = stepNow(), b = lesson.ball;
  if (type === 'bounce') {
    if (lesson.role === 'bat' && pitch.phase === 'return' && d.e === 'field-side' && !pitch.far && !lesson.over) {
      if (b.leave) settle(false, L('That one was short. Keep holding and let it bounce twice.')); else if (s.timed && Math.abs(lesson.hit.err) > 0.6) settle(false, why('', b)); else if (s.ok(lesson.swing, b)) settle(true, spinSaid(b)); else settle(false, pick(typeof s.miss === 'function' ? s.miss(b) : s.miss));
    }
    if (lesson.role === 'serve' && pitch.phase === 'serve' && d.e === 'bat-side' && pitch.near === 1 && !pitch.far && !pitch.netTouch) { if (s.ok(lesson.swing, b)) settle(true); else settle(false, pick(s.miss)); }
    return false;
  }
  if (type === 'hit') { if (who(d.p) === 0) { lesson.hit = d; if (lesson.swing) lesson.swing.z = pitch.ball.z; } return false; }
  if (type !== 'call') return false;
  if (lesson.over) return true;
  if (lesson.role === 'field' && d.call === 'caught') { settle(true); return true; }
  if (d.why === 'Double bounce' && b.leave && !lesson.hit) { settle(true, L('Double bounce')); return true; }
  settle(false, why(d.why, b)); return true;
}
function why(reason, b) {
  if (lesson.role === 'serve') return L(reason === 'Missed the toss' || reason === 'Dropped the toss' ? 'You let go too soon or too late to hit the toss.' : /net/.test(reason) ? 'The serve hit the net. Hold a little longer.' : 'The serve missed. Hold for less time and keep the stick centred.');
  if (!lesson.hit) return L(stroke && !stroke.done ? 'Let go too late. Lift as the ring turns yellow.' : lesson.due === undefined ? 'No swing. Press the ring, then let go to swing.' : lesson.due < 0 ? 'Let go too late. Lift as the ring turns yellow.' : 'Let go too early. Wait until the white ring is closed.');
  if (Math.abs(lesson.hit.err) > 0.6) return L(lesson.hit.err > 0 ? 'Let go too early. Wait until the white ring is closed.' : 'Let go too late. Lift as the ring turns yellow.');
  return L(/net/.test(reason) ? 'Too low. Drag the arrow up a little, or push the stick down a little.' : reason === 'Return fell short' ? 'Not enough speed. Hold a little longer.' : 'Off the table. Push the stick up a little, or hold for less time.');
}
// The demonstration: a ghost finger that plays the level through the same three calls as a real one.
function demoTick() {
  const p = me(), s = stepNow(), d = typeof s.demo === 'function' ? s.demo(lesson.ball) : s.demo, t = performance.now(), box = ink.getBoundingClientRect();
  const down = (x, y) => { fingerDown(x, y, 'demo', t); }, need = Math.max(0.12, d.hold * CHARGE);
  if (d.hand && stick.hand !== d.hand && pitch.phase === 'ready') switchHand();
  if (stroke && !stroke.done) {
    stroke.last = t; if (stroke.toss) { if (stroke.held > 0.06 || pitch.now === 0 && t - stroke.t0 > 260) fingerUp(stroke.x, stroke.y); return; }
    const k = Math.min(1, stroke.held / (need * 0.8)), [ax, ay] = d.arrow || [0, 0]; extend(stroke, stroke.x0 + ax * k, stroke.y0 - ay * k);
    const due = pitch.cue(p); if (due == null || due <= 0.012) fingerUp(stroke.x, stroke.y); return;
  }
  if (lesson.swing) return;
  if (lesson.role === 'serve' && pitch.phase === 'ready') { lesson.plan = lesson.plan || t + 900; if (t > lesson.plan) { const [x, y] = view.onScreen(p.role, { x: 0, y: 1, z: -1.6 }); down(x + box.left, y + box.top); stroke.t0 = t; } return; }
  if (lesson.ball.leave) return;
  const early = d.z && pitch.phase === 'serve' && pitch.ball.z > 0 ? pitch.pathAt(d.z) : null; if (d.z && !early) return;
  const due = early ? early.t : pitch.cue(p); if (due == null) return;
  const c = early || (pitch.phase === 'toss' ? { x: pitch.ball.x, y: 1.02, z: -1.6 } : pitch.crossing(p) && { ...pitch.crossing(p), z: p.z }); if (!c) return;
  if (d.stick && due < need + 0.2) setStick(...d.stick);
  if (d.step && pitch.phase === 'serve' && !view.lane) { step(Math.sign(pitch.ball.vx * p.face) || 1); return; }
  if (due <= need + 0.01) { const [x, y] = view.onScreen(p.role, { x: c.x, y: c.y, z: c.z }); down(x + box.left, y + box.top); }
}

// ---------- start ----------
click('start', () => begin(null, 'solo')); click('two', () => begin(null, 'two')); click('go', () => { audio(); state = 'play'; show(null); document.activeElement?.blur(); });
click('resume', () => pause(false)); click('restart', () => begin(null)); click('pauseHome', home); click('finalHome', home); click('listHome', home); click('learn', lessonList); click('toList', lessonList); click('lessonList', lessonList);
click('continue', () => { const s = load(); if (s) begin(s.g, s.mode || 'two'); }); click('again', () => begin()); click('mute', () => { audio(); setMute(!muted); $('mute').blur(); }); click('pause', () => { $('pause').blur(); pause(true); });
const hot = window.claude?.hot;
function boot(kept) {
  if (kept?.g) try { localStorage.setItem(SAVE, JSON.stringify(kept)); } catch { /* private window */ }
  for (const r of document.querySelectorAll('[name=lang]')) { r.checked = r.value === lang; r.addEventListener('change', () => { prefs.lang = r.value; keepPrefs(); setLang(r.value); retext(); }); }
  for (const r of document.querySelectorAll('[name=level]')) { r.checked = r.value === prefs.level; r.addEventListener('change', () => { prefs.level = r.value; keepPrefs(); }); }
  for (const r of document.querySelectorAll('[data-pref=assist]')) { r.checked = r.value === prefs.assist; r.addEventListener('change', () => { prefs.assist = r.value; keepPrefs(); for (const q of document.querySelectorAll('[data-pref=assist]')) q.checked = q.value === prefs.assist; if (state === 'paused' && pitch.phase === 'ready') pitch.slow = ASSIST[prefs.assist].slow; }); }
  for (const key of ['control', 'power']) for (const r of document.querySelectorAll(`[data-pref=${key}]`)) { r.checked = r.value === prefs[key]; r.addEventListener('change', () => { prefs[key] = r.value; keepPrefs(); for (const q of document.querySelectorAll(`[data-pref=${key}]`)) q.checked = q.value === prefs[key]; spot = stroke = shot = rub = null; setStick(0, 0); stick.hand = 'fore'; showHand(); setControl(); drawHints(); }); }
  setPush(prefs.push);
  showFace(); $('sens').value = prefs.sens; $('sens').addEventListener('input', () => { prefs.sens = +$('sens').value; keepPrefs(); });
  $('two').hidden = $('twoKeys').hidden = phone;
  retext(); startHalf(); show('title'); document.fonts?.load('72px Graduate').then(drawScore, () => {}); requestAnimationFrame(frame);
}
hot?.snapshot?.(() => ({ g: state === 'title' || lesson ? null : g, mode })); if (hot?.ready) hot.ready(boot); else boot(hot?.data);
window.pongbase = { get ai() { return ai; }, get pitch() { return pitch; }, get game() { return g; }, get state() { return state; }, get lesson() { return lesson; }, level: i => openLevel(i), view };
