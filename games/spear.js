'use strict';
// Spear Duel: everybody throws spears at everybody else's moving figure, in real time.
// Hit zones: head = 5 (critical), body = 2, legs = 1. 8 spears each. Highest score wins,
// ties are broken by number of head hits. Scene is 1000 x 600, ground at y = 500.
module.exports = (ctx) => {
  const { clamp, r1 } = ctx;
  const GROUND = 500;
  const GRAV = 520;
  const SPEARS = 8;
  const COOLDOWN = 900; // ms between throws per player
  const SPEED_K = 9.5; // power (5..100) -> speed

  let st;

  const figX = (s, t) => {
    const f = st.fig[s];
    return f ? f.base + 40 * Math.sin(t * f.spd + f.ph) : null;
  };

  function init() {
    const sides = ctx.presentSides();
    const n = sides.length;
    st = {
      t: 0,
      fig: [null, null, null, null],
      aim: [null, null, null, null],
      spears: [],
      stuck: [],
      score: [0, 0, 0, 0],
      left: [0, 0, 0, 0],
      last: [0, 0, 0, 0],
      hits: [0, 1, 2, 3].map(() => [0, 0, 0]), // head, body, legs
      ev: null,
      evId: 0,
      doneAt: 0,
    };
    sides.forEach((s, i) => {
      const base = n === 1 ? 500 : Math.round(130 + (740 * i) / (n - 1));
      st.fig[s] = { base, spd: 0.9 + 0.15 * i, ph: i * 1.7 };
      st.aim[s] = { a: base < 500 ? 40 : 140, p: 60 };
      st.left[s] = SPEARS;
    });
  }

  function begin() {}

  function partHit(x, y, fx) {
    if (Math.hypot(x - fx, y - (GROUND - 70)) < 14) return ['head', 5, 0];
    if (Math.abs(x - fx) < 13 && y >= GROUND - 62 && y <= GROUND - 32) return ['body', 2, 1];
    if (Math.abs(x - fx) < 11 && y > GROUND - 32 && y <= GROUND) return ['legs', 1, 2];
    return null;
  }

  function stepSpears(dt) {
    for (let i = st.spears.length - 1; i >= 0; i--) {
      const sp = st.spears[i];
      let dead = false;
      for (let k = 0; k < 4 && !dead; k++) {
        const h = dt / 4;
        sp.vy += GRAV * h;
        sp.x += sp.vx * h;
        sp.y += sp.vy * h;
        for (let t = 0; t < 4 && !dead; t++) {
          if (t === sp.s || !st.fig[t] || !ctx.present(t)) continue;
          const fx = figX(t, st.t);
          const hit = partHit(sp.x, sp.y, fx);
          if (hit) {
            st.score[sp.s] += hit[1];
            st.hits[sp.s][hit[2]] += 1;
            st.ev = { id: ++st.evId, s: sp.s, tgt: t, part: hit[0], pts: hit[1], x: r1(sp.x), y: r1(sp.y) };
            dead = true;
          }
        }
        if (dead) break;
        if (sp.y >= GROUND) {
          st.stuck.push([r1(sp.x), GROUND, r1(Math.atan2(sp.vy, sp.vx)), sp.s]);
          if (st.stuck.length > 40) st.stuck.shift();
          dead = true;
        } else if (sp.x < -80 || sp.x > 1080 || sp.y > 800) dead = true;
      }
      if (dead) st.spears.splice(i, 1);
    }
  }

  function step(dt, now) {
    st.t += dt;
    stepSpears(dt);
    const present = ctx.presentSides();
    if (!present.length || st.spears.length || !present.every((s) => st.left[s] === 0)) return;
    if (!st.doneAt) {
      st.doneAt = now;
      return;
    }
    if (now - st.doneAt < 1500) return;
    let best = -1;
    let tie = false;
    const key = (s) => st.score[s] * 100 + st.hits[s][0];
    for (const s of present) {
      if (best < 0 || key(s) > key(best)) {
        best = s;
        tie = false;
      } else if (key(s) === key(best)) tie = true;
    }
    ctx.endGame(tie ? -1 : best);
  }

  function onMessage(c, m) {
    const s = c.side;
    if (s < 0 || !st.fig[s]) return;
    if (m.t === 'aim' && Number.isFinite(m.a) && Number.isFinite(m.p)) {
      st.aim[s] = { a: clamp(m.a, 0, 180), p: clamp(m.p, 5, 100) };
    } else if (m.t === 'fire' && ctx.state() === 'playing') {
      const now = Date.now();
      if (st.left[s] <= 0 || now - st.last[s] < COOLDOWN) return;
      const { a, p } = st.aim[s];
      const r = (a * Math.PI) / 180;
      const fx = figX(s, st.t);
      const sp = p * SPEED_K;
      st.spears.push({
        s,
        x: fx + Math.cos(r) * 20,
        y: GROUND - 50 - Math.sin(r) * 20,
        vx: Math.cos(r) * sp,
        vy: -Math.sin(r) * sp,
      });
      st.left[s] -= 1;
      st.last[s] = now;
    }
  }

  function onLeave(side) {
    st.left[side] = 0;
    st.fig[side] = null;
  }

  function snapshot() {
    return {
      figs: [0, 1, 2, 3].map((s) => (st.fig[s] && ctx.present(s) ? r1(figX(s, st.t)) : null)),
      aim: st.aim.map((a) => (a ? { a: r1(a.a), p: r1(a.p) } : null)),
      spears: st.spears.map((sp) => [r1(sp.x), r1(sp.y), r1(sp.vx), r1(sp.vy), sp.s]),
      stuck: st.stuck,
      score: st.score,
      left: st.left,
      hits: st.hits,
      ev: st.ev,
      alive: [0, 1, 2, 3].map((s) => ctx.present(s)),
      hud: [0, 1, 2, 3].map((s) =>
        ctx.present(s) ? `${st.score[s]} pts · ${st.left[s]} left` : ''
      ),
    };
  }

  return { init, begin, step, onMessage, onLeave, snapshot };
};
