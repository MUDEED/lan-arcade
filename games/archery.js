'use strict';
// Archery: one moving target, everybody shoots at the same time. 6 arrows each, highest score wins.
// Scene is 1000x1000 centered on (0,0). Each player steers an aim point; it sways, so timing matters.
module.exports = (ctx) => {
  const { clamp, r1 } = ctx;
  const ARROWS = 6;
  const R = 240; // target radius
  const COOLDOWN = 900; // ms between shots per player

  let st;
  const target = (t) => ({ x: 250 * Math.sin(t * 0.7), y: -40 + 50 * Math.sin(t * 0.45 + 1) });
  const sway = (s, t) => [
    34 * Math.sin(t * 1.9 + s * 1.7) + 16 * Math.sin(t * 3.1 + s),
    30 * Math.cos(t * 1.5 + s * 2.3) + 14 * Math.cos(t * 2.7 + s * 0.5),
  ];

  function init() {
    st = {
      t: 0,
      aim: [0, 1, 2, 3].map(() => [0, 150]),
      arrows: [],
      score: [0, 0, 0, 0],
      left: [0, 1, 2, 3].map((s) => (ctx.present(s) ? ARROWS : 0)),
      last: [0, 0, 0, 0],
      doneAt: 0,
    };
  }

  const cross = (s) => {
    const sw = sway(s, st.t);
    return [clamp(st.aim[s][0] + sw[0], -480, 480), clamp(st.aim[s][1] + sw[1], -460, 460)];
  };

  function begin() {}

  function step(dt, now) {
    st.t += dt;
    const present = ctx.presentSides();
    if (!present.length || !present.every((s) => st.left[s] === 0)) return;
    if (!st.doneAt) {
      st.doneAt = now;
      return;
    }
    if (now - st.doneAt < 1800) return;
    let best = -1;
    let bestScore = -1;
    let tie = false;
    for (const s of present) {
      if (st.score[s] > bestScore) {
        bestScore = st.score[s];
        best = s;
        tie = false;
      } else if (st.score[s] === bestScore) tie = true;
    }
    ctx.endGame(tie ? -1 : best);
  }

  function fire(s, now) {
    const c = cross(s);
    const px = c[0] + (Math.random() - 0.5) * 12;
    const py = c[1] + (Math.random() - 0.5) * 12;
    const tg = target(st.t);
    const dx = px - tg.x;
    const dy = py - tg.y;
    const d = Math.hypot(dx, dy);
    const pts = d < R ? Math.max(1, 10 - Math.floor(d / (R / 10))) : 0;
    st.arrows.push({ s, x: pts ? dx : px, y: pts ? dy : py, pts, abs: !pts });
    st.score[s] += pts;
    st.left[s] -= 1;
    st.last[s] = now;
  }

  function onMessage(c, m) {
    const s = c.side;
    if (s < 0) return;
    if (m.t === 'aim' && Number.isFinite(m.x) && Number.isFinite(m.y)) {
      st.aim[s] = [clamp(m.x, -450, 450), clamp(m.y, -420, 420)];
    } else if (m.t === 'fire' && ctx.state() === 'playing') {
      const now = Date.now();
      if (st.left[s] > 0 && now - st.last[s] >= COOLDOWN) fire(s, now);
    }
  }

  function onLeave(side) {
    st.left[side] = 0;
  }

  function snapshot() {
    const tg = target(st.t);
    return {
      tx: r1(tg.x),
      ty: r1(tg.y),
      R,
      cross: [0, 1, 2, 3].map((s) => (ctx.present(s) && st.left[s] > 0 ? cross(s).map(r1) : null)),
      arrows: st.arrows.map((a) => [a.s, r1(a.x), r1(a.y), a.pts, a.abs ? 1 : 0]),
      score: st.score,
      left: st.left,
      alive: [0, 1, 2, 3].map((s) => ctx.present(s)),
      hud: [0, 1, 2, 3].map((s) => (ctx.present(s) ? `${st.score[s]} pts · ${st.left[s]} left` : '')),
    };
  }

  return { init, begin, step, onMessage, onLeave, snapshot };
};
