// A finger's stroke: where it pressed and where it is now. CSS pixels, y grows downward.
// The swing is the straight arrow between the two. How fast the finger got there, or whether it paused, makes no difference.
export const swipe = (x, y) => ({ x0: x, y0: y, x, y });
export const extend = (s, x, y) => { s.x = x; s.y = y; };
export const DEAD = 10;                 // a thumb rolls this far while just pressing
// right and up are positive
export function drag(s) { const right = s.x - s.x0, up = s.y0 - s.y; return Math.hypot(right, up) < DEAD ? { right: 0, up: 0 } : { right, up }; }
