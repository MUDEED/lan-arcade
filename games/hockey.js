'use strict';
// 4-sided air hockey. Arena 1000x1000 centered on (0,0), y down.
// Sides: 0 bottom, 1 right, 2 top, 3 left. Each side is processed in a local frame where it is the bottom edge.
module.exports = (ctx) => {
  const { clamp, r1, LIVES } = ctx;
  const HALF = 500;
  const R = 18;
  const PAD_LEN = 170;
  const PAD_TOP = 450;
  const PAD_T = 26;
  const PAD_RANGE = HALF - PAD_LEN / 2;
  const PAD_SPEED = 2400;
  const START_SPEED = 430;
  const MIN_SPEED = 360;
  const MAX_SPEED = 1250;

  let pads;
  let puck;
  let serveAt;

  const alive = (s) => ctx.present(s) && pads[s].lives > 0;
  const aliveList = () => [0, 1, 2, 3].filter(alive);

  function rot(x, y, k) {
    for (let i = 0; i < k; i++) [x, y] = [-y, x];
    return [x, y];
  }
  const unrot = (x, y, k) => rot(x, y, (4 - k) % 4);

  function init() {
    pads = [0, 1, 2, 3].map((s) => ({ x: 0, target: 0, vx: 0, lives: ctx.present(s) ? LIVES : 0 }));
    puck = { x: 0, y: 0, vx: 0, vy: 0 };
    serveAt = 0;
  }

  function serve(delayMs) {
    const a = Math.random() * Math.PI * 2;
    puck.x = 0;
    puck.y = 0;
    puck.vx = Math.cos(a) * START_SPEED;
    puck.vy = Math.sin(a) * START_SPEED;
    serveAt = Date.now() + delayMs;
  }

  function begin() {
    serve(600);
  }

  function finishIfDone() {
    const a = aliveList();
    if (a.length <= 1) {
      ctx.endGame(a.length ? a[0] : -1);
      return true;
    }
    return false;
  }

  function goal(side) {
    pads[side].lives = Math.max(0, pads[side].lives - 1);
    Object.assign(puck, { x: 0, y: 0, vx: 0, vy: 0 });
    if (finishIfDone()) serveAt = 0;
    else serve(1300);
  }

  function collideSide(side) {
    let [x, y] = rot(puck.x, puck.y, side);
    let [vx, vy] = rot(puck.vx, puck.vy, side);
    let changed = false;
    const pad = pads[side];

    if (alive(side)) {
      const cx = clamp(x, pad.x - PAD_LEN / 2, pad.x + PAD_LEN / 2);
      const cy = clamp(y, PAD_TOP, PAD_TOP + PAD_T);
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        let nx;
        let ny;
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          nx = dx / d;
          ny = dy / d;
          x = cx + nx * R;
          y = cy + ny * R;
        } else {
          nx = 0;
          ny = -1;
          y = PAD_TOP - R;
        }
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          vx -= 2 * vn * nx;
          vy -= 2 * vn * ny;
          vx += pad.vx * 0.35;
          const cur = Math.hypot(vx, vy) || 1;
          const k = clamp(cur * 1.04, MIN_SPEED, MAX_SPEED) / cur;
          vx *= k;
          vy *= k;
        }
        changed = true;
      }
      if (y - R > HALF) {
        goal(side);
        return true;
      }
    } else if (y + R > HALF && vy > 0) {
      y = HALF - R;
      vy = -vy;
      changed = true;
    }

    if (changed) {
      [puck.x, puck.y] = unrot(x, y, side);
      [puck.vx, puck.vy] = unrot(vx, vy, side);
    }
    return false;
  }

  function step(dt, now) {
    for (const p of pads) {
      const nx = p.x + clamp(p.target - p.x, -PAD_SPEED * dt, PAD_SPEED * dt);
      p.vx = (nx - p.x) / dt;
      p.x = nx;
    }
    if (now < serveAt) return;
    puck.x += puck.vx * dt;
    puck.y += puck.vy * dt;
    for (let s = 0; s < 4; s++) if (collideSide(s)) return;
    const sp = Math.hypot(puck.vx, puck.vy);
    if (sp > 0 && sp < MIN_SPEED) {
      puck.vx *= MIN_SPEED / sp;
      puck.vy *= MIN_SPEED / sp;
    }
    if (Math.abs(puck.x) > HALF + 200 || Math.abs(puck.y) > HALF + 200) serve(500);
  }

  function onMessage(c, m) {
    if (c.side >= 0 && m.t === 'in' && typeof m.x === 'number' && Number.isFinite(m.x)) {
      pads[c.side].target = clamp(m.x, -1, 1) * PAD_RANGE;
    }
  }

  function onLeave(side) {
    pads[side].lives = 0;
    finishIfDone();
  }

  function snapshot() {
    const now = Date.now();
    return {
      puck: [r1(puck.x), r1(puck.y)],
      v: now < serveAt ? [0, 0] : [r1(puck.vx), r1(puck.vy)],
      serving: now < serveAt,
      pads: pads.map((p) => r1(p.x)),
      alive: [0, 1, 2, 3].map(alive),
      hud: pads.map((p, s) => (ctx.present(s) ? '♥'.repeat(p.lives) || '-' : '')),
    };
  }

  return { init, begin, step, onMessage, onLeave, snapshot };
};
