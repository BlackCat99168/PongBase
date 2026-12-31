// The tutorial. id is what is saved when a level is cleared, so never reuse one. Every text is [Chinese, English].
// role: what the player does. slow: game speed. Each step asks for n good balls.
//   ball(i): what the machine sends for the i-th good ball. ok(s): did the swing s do what was asked? miss: said when it did not.
//   s = { z: where the ball was hit, v: {fwd, up, right}, fill: 0..1, drag: {right, up} px, stick: {x, y}, hand, lane }
//   timed: the timing has to be right too, not just the result.
//   demo: how the demonstration plays it: hold 0..1, arrow [right, up] px, stick [x, y], hand, step.
const top = { kind: 'top', x: 0, y: 0 }, back = { kind: 'back', x: 0, y: 0 };
export const LESSONS = [
  { id: 0, name: ['放開的時機', 'When to let go'], role: 'bat', slow: 0.36,
    how: ['電腦發球過來，白圈會慢慢縮小。按住圓圈，白圈縮到最小、變成黃色時放開。先不用管力道和旋轉。', 'The computer serves and a white ring starts to close. Press the ring, and let go when it is smallest and turns yellow. Forget power and spin for now.'],
    goal: ['把 3 球打回對面桌上', 'Return 3 balls onto the far side'],
    steps: [{ n: 3, timed: true, say: ['按住圓圈，縮到最小時放開', 'Press the ring, let go as it closes'], ball: () => top, ok: () => true, demo: { hold: 0.6, arrow: [0, 40] } }] },
  { id: 1, name: ['按住的長度', 'How long to hold'], role: 'bat', slow: 0.38,
    how: ['按住時，圓環會慢慢填滿。填得越滿，往前揮得越快，球也飛得越遠。想用力打，就要提早按下去。', 'While you hold, the ring fills up. The fuller it is, the faster you swing forward and the further the ball goes. To hit hard, press early.'],
    goal: ['輕打 2 球，再全力打 2 球', '2 soft returns, then 2 at full power'],
    steps: [
      { n: 2, say: ['輕打：圓環填不到一半就放開', 'Soft: let go before the ring is half full'], ball: () => top, ok: s => s.fill < 0.55, miss: ['有打回去，但按太久了，晚一點再按下', 'It landed, but you held too long. Press later'], demo: { hold: 0.35, arrow: [0, 40] } },
      { n: 2, say: ['全力：圓環填滿變紅再放開', 'Full power: fill the ring until it is red'], ball: () => top, ok: s => s.fill > 0.85, miss: ['有打回去，但圓環還沒滿，早一點按下', 'It landed, but the ring was not full. Press earlier'], demo: { hold: 1, arrow: [0, 60], stick: [0, 0.2] } }] },
  { id: 2, name: ['拉出箭頭', 'Draw the arrow'], role: 'bat', slow: 0.4,
    how: ['按住後手指往外拉，會出現箭頭。箭頭從按下的點連到手指，方向就是球拍揮動的方向。往上拉打出上旋，球會往下掉，比較不會出界。', 'Drag after you press and an arrow appears, from where you pressed to your finger. That is the way the racket swings. Dragging up gives topspin, which pulls the ball down onto the table.'],
    goal: ['往上拉打回 2 球，往左或右拉打回 2 球', '2 returns dragging up, 2 dragging left or right'],
    steps: [
      { n: 2, say: ['往上拉出箭頭，再放開', 'Drag an arrow up, then let go'], ball: () => top, ok: s => s.drag.up > 35, miss: ['有打回去，但箭頭沒有往上拉', 'It landed, but the arrow did not point up'], demo: { hold: 0.7, arrow: [0, 80] } },
      { n: 2, say: ['往左或往右拉出箭頭，再放開', 'Drag an arrow left or right, then let go'], ball: () => top, ok: s => Math.abs(s.drag.right) > 30, miss: ['有打回去，但箭頭沒有往左或右拉', 'It landed, but the arrow did not point sideways'], demo: { hold: 0.7, arrow: [45, 45] } }] },
  { id: 3, name: ['調整拍面', 'Tilt the racket'], role: 'bat', slow: 0.4,
    how: ['左手搖桿控制拍面。上旋球碰到球拍會往上彈，搖桿往上推，拍面前傾把它壓住。下旋球會往下掉，搖桿往下推一點，把它托起來。放開前搖桿要一直推著。', 'The left stick tilts the racket. Topspin jumps up off it, so push the stick up to close the face. Backspin drops off it, so push the stick down a little to lift the ball. Keep the stick pushed until you let go.'],
    goal: ['壓住 2 個上旋球，托起 2 個下旋球', 'Close on 2 topspin balls, lift 2 backspin balls'],
    steps: [
      { n: 2, say: ['上旋球來了：搖桿往上推，再揮拍', 'Topspin: push the stick up, then swing'], ball: () => top, ok: s => s.stick.y > 0.15, miss: ['有打回去，但放開時搖桿沒有往上推', 'It landed, but the stick was not up when you let go'], demo: { hold: 0.7, arrow: [0, 60], stick: [0, 0.35] } },
      { n: 2, say: ['下旋球來了：搖桿往下推一點，再揮拍', 'Backspin: push the stick down a little, then swing'], ball: () => back, ok: s => s.stick.y < -0.1, miss: ['有打回去，但放開時搖桿沒有往下推', 'It landed, but the stick was not down when you let go'], demo: { hold: 0.6, arrow: [0, 50], stick: [0, -0.25] } }] },
  { id: 4, name: ['看懂發球旋轉', 'Read the serve'], role: 'bat', slow: 0.42,
    how: ['電腦拋球時鏡頭會拉近，看球拍往哪裡揮。往上揮是上旋，搖桿往上。往下切是下旋，搖桿往下一點。這一關不會先告訴你是哪一種。', 'The camera leans in on the toss. Watch which way the racket swings. Up is topspin: stick up. A chop down is backspin: stick down a little. This level will not tell you which is coming.'],
    goal: ['看對旋轉並打回 4 球', 'Read and return 4 serves'],
    steps: [{ n: 4, say: ['看球拍揮動的方向，決定搖桿往上或往下', 'Watch the swing, then choose stick up or down'], ball: () => Math.random() < 0.5 ? top : back, ok: (s, b) => b.kind === 'top' ? s.stick.y > 0.1 : s.stick.y < -0.05,
      miss: b => b.kind === 'top' ? ['那球是往上揮的上旋，搖桿要往上', 'That was topspin, swung up. The stick goes up'] : ['那球是往下切的下旋，搖桿要往下', 'That was backspin, chopped down. The stick goes down'], tell: true, demo: b => b.kind === 'top' ? { hold: 0.7, arrow: [0, 60], stick: [0, 0.35] } : { hold: 0.6, arrow: [0, 50], stick: [0, -0.25] } }] },
  { id: 5, name: ['反手與橫移', 'Backhand and stepping'], role: 'bat', slow: 0.4,
    how: ['點一下左邊的搖桿，切換正手和反手。球往側邊跑、快要看不到時，在畫面的那一側連點兩下，角色就會橫移到球桌邊線，再按住圓圈。畫面邊緣的黃色箭頭會告訴你往哪邊移。在另一側連點兩下會回到中間。', 'Tap the left stick to switch between forehand and backhand. When a ball runs wide, tap twice near that edge of the screen to step to the side line, then press the ring. A yellow arrow at the edge shows which way to go. Tap twice on the other side to come back.'],
    goal: ['用反手打回 2 球，橫移後打回 2 球', '2 backhand returns, 2 after stepping aside'],
    steps: [
      { n: 2, say: ['點一下搖桿換成反手，再打回去', 'Tap the stick for backhand, then return it'], ball: () => ({ kind: 'top', x: 1, y: 0 }), ok: s => s.hand === 'back', miss: ['有打回去，但用的是正手，先點一下搖桿', 'It landed, but with the forehand. Tap the stick first'], demo: { hold: 0.6, arrow: [0, 45], hand: 'back' } },
      { n: 2, say: ['在球的那一側連點兩下橫移，再打回去', 'Tap twice on the ball’s side to step there, then return it'], ball: i => i % 2 ? { kind: 'left', x: 1, y: 0 } : { kind: 'right', x: -1, y: 0 }, ok: s => s.lane !== 0, miss: ['有打回去，但沒有橫移', 'It landed, but you had not stepped aside'], demo: { hold: 0.6, arrow: [0, 45], hand: 'fore', step: true } }] },
  { id: 6, name: ['放過壞球', 'Let bad serves go'], role: 'bat', slow: 0.42,
    how: ['太短的發球會在你這邊彈兩次，算壞球，兩個壞球就保送。看起來很短的球不要揮，什麼都不按，或一直按著不放。其他的球還是要打回去。', 'A serve that is too short bounces twice on your side and counts as a ball. Two balls is a walk. Do not swing at those: leave the screen alone, or keep holding. Return the rest.'],
    goal: ['放過 2 個短球，打回 2 個好球', 'Leave 2 short serves, return 2 good ones'],
    steps: [{ n: 4, say: ['短球放過，其他的打回去', 'Leave the short ones, return the rest'], ball: i => [top, { kind: 'back', x: 0, y: -1, leave: true }, { kind: 'back', x: 0, y: -1, leave: true }, top][i], ok: () => true, demo: { hold: 0.6, arrow: [0, 40] } }] },
  { id: 10, name: ['搶先攻擊', 'Attack early'], role: 'bat', slow: 0.38,
    how: ['放開時，球拍會從後面一路伸到網前，碰到球就會打出去。所以不用等球離開桌子，球一彈起來，直接按在黃點路徑的前段就能打。球再高也打得到。越早打，守備的反應時間越短。揮空不算好球，球落地前可以一直再按、再揮。', 'When you let go, the racket reaches from behind you all the way to the net and hits the ball wherever it meets it. You need not wait for the ball to leave the table: press an early part of the dotted path. No ball is too high. The earlier you hit, the less time the fielder has. A miss is not a strike: press and swing again until the ball is dead.'],
    goal: ['球還在桌上時打回 3 球', 'Return 3 balls while they are still over the table'],
    steps: [{ n: 3, say: ['按在桌面上方的黃點路徑，搖桿往上推一點，早一點放開', 'Press the dotted path over the table, stick up a little, and let go early'], ball: () => top, ok: s => s.z < 1.37, miss: ['有打回去，但球已經離開桌面了，按在更前面的路徑上', 'It landed, but the ball had left the table. Press further up the path'], demo: { hold: 0.45, arrow: [0, 40], stick: [0, 0.4], z: 1.05 } }] },
  { id: 7, name: ['投球', 'Pitching'], role: 'serve', slow: 0.42,
    how: ['換你發球。點一下桌子後方把球拋起來，球落下時按住，圓圈縮到最小時放開。按的位置高低就是擊球高度。球要先在自己這邊彈一次，過網後再落到對面。按越久球越快，但也越容易出桌。掛網或沒上桌算觸身球，擦網後落到對面算壞球。', 'Your turn to serve. Tap to toss the ball. As it falls, press and hold, and let go when the ring closes. How high you press is how high you hit it. It has to bounce once on your side, clear the net and land on the other. Longer is faster, and more likely to miss. Into the net or off the table is hit by pitch. Clipping the net and landing across is a ball.'],
    goal: ['投出 3 個合法的發球，再投出 2 個強力發球', 'Make 3 legal serves, then 2 hard ones'],
    steps: [{ n: 3, say: ['點一下拋球，再按住，圓圈縮到最小時放開', 'Tap to toss, then hold and let go as the ring closes'], ball: () => ({}), ok: () => true, demo: { hold: 0.5 } },
      { n: 2, say: ['強力發球：圓環填超過三分之二再放開，搖桿往上比較不會出桌', 'Hard serve: fill the ring past two thirds. Stick up keeps it on the table'], ball: () => ({}), ok: s => s.fill > 0.66, miss: ['有發進，但力道不夠，早一點按下', 'It was in, but too soft. Press earlier'], demo: { hold: 0.8, stick: [0, 0.6] } }] },
  { id: 8, name: ['守備', 'Fielding'], role: 'field', slow: 0.38,
    how: ['打者把球打回來了。球在你這邊彈起後，按住圓圈，縮到最小時放開，把球打回對面桌上就是接殺。守備時輕輕打就夠了。', 'The batter has hit it back. After it bounces on your side, press the ring and let go as it closes. Put it back on the far side and the batter is out. A gentle swing is enough.'],
    goal: ['接殺 3 球', 'Make 3 outs'],
    steps: [{ n: 3, say: ['按住圓圈，縮到最小時放開', 'Press the ring, let go as it closes'], ball: i => ({ tx: [0, 0.3, -0.3][i % 3] }), ok: () => true, demo: { hold: 0.35, arrow: [0, 35] } }] },
  { id: 9, name: ['實戰半局', 'Half an inning'], role: 'game', slow: 0.5,
    how: ['把學到的全部用上。電腦用簡單難度投球並防守，規則和正式比賽一樣：兩好球三振，兩壞球保送。', 'Put it all together. The computer pitches and fields on Easy, with the real rules: two strikes is an out, two balls is a walk.'],
    goal: ['三出局前得到 1 分', 'Score 1 run before three outs'], steps: [] },
];
