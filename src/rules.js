// Baseball bookkeeping: count, outs, bases, runs, innings. No physics here.
export const INNINGS = 9, STRIKES = 2, BALLS = 2, OUTS = 3;

export function newGame() {
  return {
    inning: 1, half: 0,            // half 0 = top (player 0 = away bats), 1 = bottom
    strikes: 0, balls: 0, outs: 0,
    bases: [false, false, false],
    line: [[], []],                // runs per inning; undefined = not batted
    hits: [0, 0], hr: [0, 0], so: [0, 0],
    over: false, winner: null,     // winner: 0, 1 or 'draw'
  };
}
export const batter = g => g.half;
export const fielder = g => 1 - g.half;
export const runs = (g, p) => g.line[p].reduce((a, b) => a + (b || 0), 0);

// Everyone on base, and the batter, moves up n bases.
function advanceAll(g, n) {
  let scored = 0;
  const next = [false, false, false], moves = [];
  for (let b = 2; b >= -1; b--) {
    if (b >= 0 && !g.bases[b]) continue;
    const to = b + n;
    moves.push([b, Math.min(to, 3)]);
    if (to >= 3) scored++; else next[to] = true;
  }
  g.bases = next;
  return { scored, moves };
}
// Walk or hit by pitch: the batter takes first, only forced runners move.
function advanceForced(g) {
  const moves = [];
  let scored = 0, b = 0;
  while (b < 3 && g.bases[b]) b++;
  for (let i = b - 1; i >= 0; i--) moves.push([i, i + 1]);
  moves.push([-1, 0]);
  if (b === 3) scored = 1; else g.bases[b] = true;
  g.bases[0] = true;
  return { scored, moves };
}

const HITS = { single: 1, double: 2, homer: 4 };

// call: strike | ball | hbp | caught | single | double | homer
// Mutates g and returns what happened, for the display.
export function apply(g, call) {
  if (g.over) throw new Error('game is over');
  const me = batter(g), r = { call, scored: 0, moves: [], strikeout: false, walk: false, halfOver: false, gameOver: false, walkoff: false };
  if (g.line[me].length < g.inning) g.line[me].push(0);
  let nextBatter = true;
  const take = m => { r.scored = m.scored; r.moves = m.moves; };
  if (call === 'strike') {
    if (++g.strikes >= STRIKES) { r.strikeout = true; g.outs++; g.so[1 - me]++; } else nextBatter = false;
  } else if (call === 'ball') {
    if (++g.balls >= BALLS) { r.walk = true; take(advanceForced(g)); } else nextBatter = false;
  } else if (call === 'hbp') take(advanceForced(g));
  else if (call === 'caught') g.outs++;
  else if (HITS[call]) { g.hits[me]++; if (call === 'homer') g.hr[me]++; take(advanceAll(g, HITS[call])); }
  else throw new Error('unknown call ' + call);

  g.line[me][g.inning - 1] += r.scored;
  if (nextBatter) g.strikes = g.balls = 0;

  const a = runs(g, 0), h = runs(g, 1), last = g.inning === INNINGS;
  const finish = () => { g.over = r.gameOver = true; g.winner = a === h ? 'draw' : a > h ? 0 : 1; };
  if (last && g.half === 1 && h > a) { r.walkoff = true; finish(); }
  else if (g.outs >= OUTS) {
    r.halfOver = true;
    if (last && (g.half === 1 || h > a)) finish();
  }
  return r;
}

// Called after the display has shown the third out.
export function nextHalf(g) {
  g.outs = g.strikes = g.balls = 0;
  g.bases = [false, false, false];
  if (g.half === 0) g.half = 1; else { g.half = 0; g.inning++; }
}
