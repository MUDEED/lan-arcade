'use strict';
// Worms: turn-based artillery on destructible terrain. 2-4 players, last worm standing wins.
// World is 1000 x 600, y points down. Terrain is a height map: H[x] = ground surface y at column x.
module.exports = (ctx) => {
  const { clamp, r1 } = ctx;
  const W = 1000;
  const WH = 600;
  const GRAV = 520;
  const EXP_R = 46;
  const TURN_MS = 25000;

  let H;
  let tv = 0;
  let tanks;
  let turn;
  let phase; // lobby | aim | fly | wait
  let turnEnds;
  let waitUntil;
  let flyStart;
  let wind;
  let proj;
  let boom;
  let boomId = 0;

  const alive = (s) => !!tanks[s] && tanks[s].alive && ctx.present(s);
  const aliveList = () => [0, 1, 2, 3].filter(alive);
  const colY = (x) => H[clamp(Math.round(x), 0, W - 1)];

  function genTerrain() {
    H = new Int16Array(W);
    const p1 = Math.random() * 6.28;
    const p2 = Math.random() * 6.28;
    const p3 = Math.random() * 6.28;
    for (let x = 0; x < W; x++) {
      const h = 380 + 55 * Math.sin(x * 0.006 + p1) + 38 * Math.sin(x * 0.014 + p2) + 16 * Math.sin(x * 0.033 + p3);
      H[x] = clamp(Math.round(h), 250, 520);
    }
    tv++;
  }

  function init() {
    genTerrain();
    const sides = ctx.presentSides();
    tanks = [null, null, null, null];
    sides.forEach((s, i) => {
      const x = sides.length === 1 ? 500 : Math.round(110 + (780 * i) / (sides.length - 1));
      tanks[s] = { x, y: H[x], a: x < 500 ? 55 : 125, p: 60, hp: 100, alive: true };
    });
    turn = -1;
    phase = 'lobby';
    proj = null;
    boom = null;
    wind = 0;
  }

  const terrainMsg = () => ({ t: 'terrain', v: tv, h: Array.from(H) });

  function newTurn(side) {
    turn = side;
    wind = Math.round((Math.random() * 2 - 1) * 50);
    phase = 'aim';
    turnEnds = Date.now() + TURN_MS;
    proj = null;
  }

  function nextTurn() {
    for (let i = 1; i <= 4; i++) {
      const s = (turn + i + 4) % 4;
      if (alive(s)) return newTurn(s);
    }
  }

  function begin() {
    const a = aliveList();
    newTurn(a[Math.floor(Math.random() * a.length)]);
    ctx.broadcast(terrainMsg());
  }

  function explode(ex, ey, now) {
    const x0 = Math.max(0, Math.floor(ex - EXP_R));
    const x1 = Math.min(W - 1, Math.ceil(ex + EXP_R));
    for (let x = x0; x <= x1; x++) {
      const dx = x - ex;
      const h = Math.sqrt(Math.max(0, EXP_R * EXP_R - dx * dx));
      if (H[x] < ey + h && H[x] > ey - h) H[x] = Math.min(WH - 10, Math.round(ey + h));
    }
    const reach = EXP_R + 22;
    for (let s = 0; s < 4; s++) {
      if (!alive(s)) continue;
      const t = tanks[s];
      const d = Math.hypot(t.x - ex, t.y - 8 - ey);
      if (d < reach) {
        t.hp -= Math.max(8, Math.round(60 * (1 - d / reach)));
        if (t.hp <= 0) {
          t.hp = 0;
          t.alive = false;
        }
      }
    }
    boom = { id: ++boomId, x: r1(ex), y: r1(ey), r: EXP_R };
    tv++;
    ctx.broadcast(terrainMsg());
    proj = null;
    phase = 'wait';
    waitUntil = now + 1500;
  }

  function simulate(dt, now) {
    proj.vx += wind * dt;
    proj.vy += GRAV * dt;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    if (proj.x < -60 || proj.x > W + 60 || proj.y > WH + 60) {
      proj = null;
      phase = 'wait';
      waitUntil = now + 900;
      return;
    }
    for (let s = 0; s < 4; s++) {
      if (!alive(s) || (s === turn && now - flyStart < 300)) continue;
      const t = tanks[s];
      if (Math.hypot(proj.x - t.x, proj.y - (t.y - 8)) < 16) return explode(proj.x, proj.y, now);
    }
    const xi = Math.floor(proj.x);
    if (xi >= 0 && xi < W && proj.y >= H[xi]) explode(proj.x, proj.y, now);
  }

  function step(dt, now) {
    for (const t of tanks) if (t && t.alive) t.y = colY(t.x);
    if (phase === 'aim') {
      if (now > turnEnds) nextTurn();
    } else if (phase === 'fly') {
      for (let k = 0; k < 2 && proj; k++) simulate(dt / 2, now);
    } else if (phase === 'wait' && now >= waitUntil) {
      const a = aliveList();
      if (a.length <= 1) ctx.endGame(a.length ? a[0] : -1);
      else nextTurn();
    }
  }

  function onMessage(c, m) {
    if (m.t === 'needTerrain') return ctx.sendTo(c, terrainMsg());
    const s = c.side;
    if (s < 0 || s !== turn || phase !== 'aim' || ctx.state() !== 'playing') return;
    const t = tanks[s];
    if (m.t === 'aim' && Number.isFinite(m.a) && Number.isFinite(m.p)) {
      t.a = clamp(m.a, 0, 180);
      t.p = clamp(m.p, 5, 100);
    } else if (m.t === 'fire') {
      const r = (t.a * Math.PI) / 180;
      const sp = t.p * 8.5;
      proj = {
        x: t.x + Math.cos(r) * 22,
        y: t.y - 8 - Math.sin(r) * 22,
        vx: Math.cos(r) * sp,
        vy: -Math.sin(r) * sp,
      };
      phase = 'fly';
      flyStart = Date.now();
    }
  }

  function onLeave(side) {
    if (tanks[side]) tanks[side].alive = false;
    const a = aliveList();
    if (a.length <= 1) return ctx.endGame(a.length ? a[0] : -1);
    if (turn === side && phase === 'aim') nextTurn();
  }

  function snapshot() {
    const now = Date.now();
    return {
      tv,
      tanks: tanks.map((t) => (t ? { x: t.x, y: t.y, a: r1(t.a), p: r1(t.p), hp: t.hp, alive: t.alive } : null)),
      turn,
      phase,
      timer: phase === 'aim' ? Math.max(0, Math.ceil((turnEnds - now) / 1000)) : 0,
      wind,
      proj: proj ? [r1(proj.x), r1(proj.y)] : null,
      boom,
      alive: [0, 1, 2, 3].map(alive),
      hud: tanks.map((t, s) => (ctx.present(s) ? (t && t.alive ? `HP ${t.hp}` : 'out') : '')),
    };
  }

  return { init, begin, step, onMessage, onLeave, snapshot };
};
