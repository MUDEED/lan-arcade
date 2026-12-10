'use strict';
// Worms: turn-based artillery on destructible terrain. 2-4 players, last worm standing wins.
// World is 1000 x 600, y points down. Terrain is a height map: H[x] = ground surface y at column x.
//
// Weapons (pick one each turn):
//   bazooka   - rocket, big crater (unlimited)
//   grenade   - bounces around, explodes after 3 s, huge blast (4)
//   arrow     - fast and flat, 35 damage on a direct hit, only scratches the ground (6)
//   rain      - bomb rain: 5 bombs fall around a spot you pick (2)
//   teleport  - jump your worm to a spot you pick (2)
module.exports = (ctx) => {
  const { clamp, r1 } = ctx;
  const W = 1000;
  const WH = 600;
  const GRAV = 520;
  const TURN_MS = 25000;
  const FUSE_MS = 3000;
  const START_AMMO = { grenade: 4, arrow: 6, rain: 2, teleport: 2 };
  const WEAPONS = ['bazooka', 'grenade', 'arrow', 'rain', 'teleport'];

  let H;
  let tv = 0;
  let tanks;
  let turn;
  let phase; // lobby | aim | fly | wait
  let turnEnds;
  let waitUntil;
  let flyStart;
  let wind;
  let projs;
  let pending;
  let booms;
  let boomId = 0;
  let terrDirty = false;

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
      tanks[s] = {
        x, y: H[x], a: x < 500 ? 55 : 125, p: 60, hp: 100, alive: true,
        weapon: 'bazooka', tx: 500, ammo: { ...START_AMMO },
      };
    });
    turn = -1;
    phase = 'lobby';
    projs = [];
    pending = [];
    booms = [];
    wind = 0;
    terrDirty = false;
  }

  const terrainMsg = () => ({ t: 'terrain', v: tv, h: Array.from(H) });

  function newTurn(side) {
    turn = side;
    wind = Math.round((Math.random() * 2 - 1) * 50);
    phase = 'aim';
    turnEnds = Date.now() + TURN_MS;
    projs = [];
    pending = [];
    const t = tanks[side];
    t.tx = clamp(t.x + (t.x < 500 ? 200 : -200), 20, 980); // sensible default target for rain / teleport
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

  const addBoom = (x, y, r, kind, now) => {
    booms.push({ id: ++boomId, x: r1(x), y: r1(y), r, kind, at: now });
  };

  function hurt(t, dmg) {
    t.hp -= dmg;
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
    }
  }

  // r = crater radius (0 = no crater), maxDmg = damage at the centre (0 = harmless)
  function explode(ex, ey, r, maxDmg, now) {
    if (r > 0) {
      const x0 = Math.max(0, Math.floor(ex - r));
      const x1 = Math.min(W - 1, Math.ceil(ex + r));
      for (let x = x0; x <= x1; x++) {
        const dx = x - ex;
        const h = Math.sqrt(Math.max(0, r * r - dx * dx));
        if (H[x] < ey + h && H[x] > ey - h) H[x] = Math.min(WH - 10, Math.round(ey + h));
      }
      terrDirty = true;
    }
    if (maxDmg > 0) {
      const reach = r + 22;
      for (let s = 0; s < 4; s++) {
        if (!alive(s)) continue;
        const t = tanks[s];
        const d = Math.hypot(t.x - ex, t.y - 8 - ey);
        if (d < reach) hurt(t, Math.max(6, Math.round(maxDmg * (1 - d / reach))));
      }
    }
    addBoom(ex, ey, Math.max(r, 14), 0, now);
  }

  const tankHit = (p, radius, now) => {
    for (let s = 0; s < 4; s++) {
      if (!alive(s) || (s === p.owner && now - p.born < 300)) continue;
      const t = tanks[s];
      if (Math.hypot(p.x - t.x, p.y - (t.y - 8)) < radius) return s;
    }
    return -1;
  };

  // returns true when the projectile is finished
  function simProj(p, dt, now) {
    if (p.type === 'bomb') {
      p.vx += wind * 0.3 * dt;
      p.vy += GRAV * 1.1 * dt;
    } else if (p.type === 'arrow') {
      p.vy += GRAV * 0.3 * dt;
    } else if (p.type === 'grenade') {
      p.vy += GRAV * dt;
    } else {
      p.vx += wind * dt;
      p.vy += GRAV * dt;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.x < -60 || p.x > W + 60 || p.y > WH + 60) return true;

    const xi = Math.floor(p.x);
    const onMap = xi >= 0 && xi < W;

    if (p.type === 'grenade') {
      if (now - p.born >= FUSE_MS) {
        explode(p.x, p.y, 62, 70, now);
        return true;
      }
      if (onMap && p.y >= H[xi]) {
        const sl = (H[clamp(xi + 4, 0, W - 1)] - H[clamp(xi - 4, 0, W - 1)]) / 8;
        const nl = Math.hypot(sl, 1);
        const nx = sl / nl;
        const ny = -1 / nl;
        const vn = p.vx * nx + p.vy * ny;
        if (vn < 0) {
          p.vx -= 1.5 * vn * nx;
          p.vy -= 1.5 * vn * ny;
          p.vx *= 0.85;
          if (Math.hypot(p.vx, p.vy) < 30) p.vx = p.vy = 0;
        }
        p.y = H[xi] - 1;
      }
      return false;
    }

    if (p.type === 'arrow') {
      const s = tankHit(p, 14, now);
      if (s >= 0) {
        hurt(tanks[s], 35);
        addBoom(p.x, p.y, 16, 0, now);
        return true;
      }
      if (onMap && p.y >= H[xi]) {
        explode(p.x, p.y, 10, 0, now);
        return true;
      }
      return false;
    }

    // rocket or bomb
    const big = p.type === 'rocket';
    if (tankHit(p, 16, now) >= 0 || (onMap && p.y >= H[xi])) {
      if (big) explode(p.x, p.y, 46, 60, now);
      else explode(p.x, p.y, 34, 40, now);
      return true;
    }
    return false;
  }

  function step(dt, now) {
    for (const t of tanks) if (t && t.alive) t.y = colY(t.x);
    booms = booms.filter((b) => now - b.at < 2000);

    if (phase === 'aim') {
      if (now > turnEnds) nextTurn();
    } else if (phase === 'fly') {
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].at <= now) {
          projs.push({ type: 'bomb', x: pending[i].x, y: -30, vx: 0, vy: 80, born: now, owner: turn });
          pending.splice(i, 1);
        }
      }
      for (let k = 0; k < 2; k++) {
        for (let i = projs.length - 1; i >= 0; i--) {
          if (simProj(projs[i], dt / 2, now)) projs.splice(i, 1);
        }
      }
      if ((!projs.length && !pending.length) || now - flyStart > 15000) {
        projs = [];
        pending = [];
        phase = 'wait';
        waitUntil = now + 1500;
      }
    } else if (phase === 'wait' && now >= waitUntil) {
      const a = aliveList();
      if (a.length <= 1) ctx.endGame(a.length ? a[0] : -1);
      else nextTurn();
    }

    if (terrDirty) {
      terrDirty = false;
      tv++;
      ctx.broadcast(terrainMsg());
    }
  }

  function fire(s, now) {
    const t = tanks[s];
    const w = t.weapon;
    const finite = w !== 'bazooka';
    if (finite) t.ammo[w] -= 1;
    const r = (t.a * Math.PI) / 180;
    const spawn = (type, speed) => {
      projs.push({
        type,
        x: t.x + Math.cos(r) * 22,
        y: t.y - 8 - Math.sin(r) * 22,
        vx: Math.cos(r) * speed,
        vy: -Math.sin(r) * speed,
        born: now,
        owner: s,
      });
    };
    if (w === 'teleport') {
      t.x = clamp(Math.round(t.tx), 20, 980);
      t.y = colY(t.x);
      addBoom(t.x, t.y - 8, 28, 1, now);
      phase = 'wait';
      waitUntil = now + 1200;
    } else {
      if (w === 'rain') {
        for (let i = 0; i < 5; i++) {
          pending.push({ at: now + 200 + i * 230, x: clamp(t.tx + (i - 2) * 45 + (Math.random() - 0.5) * 20, 5, 995) });
        }
      } else if (w === 'grenade') spawn('grenade', t.p * 7.5);
      else if (w === 'arrow') spawn('arrow', t.p * 11);
      else spawn('rocket', t.p * 8.5);
      phase = 'fly';
      flyStart = now;
    }
    if (finite && t.ammo[w] <= 0) t.weapon = 'bazooka';
  }

  function onMessage(c, m) {
    if (m.t === 'needTerrain') return ctx.sendTo(c, terrainMsg());
    const s = c.side;
    if (s < 0 || s !== turn || phase !== 'aim' || ctx.state() !== 'playing') return;
    const t = tanks[s];
    if (m.t === 'aim' && Number.isFinite(m.a) && Number.isFinite(m.p)) {
      t.a = clamp(m.a, 0, 180);
      t.p = clamp(m.p, 5, 100);
      if (Number.isFinite(m.tx)) t.tx = clamp(m.tx, 0, W);
    } else if (m.t === 'weapon') {
      if (WEAPONS.includes(m.w) && (m.w === 'bazooka' || t.ammo[m.w] > 0)) t.weapon = m.w;
    } else if (m.t === 'fire') {
      fire(s, Date.now());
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
      tanks: tanks.map((t) =>
        t ? { x: t.x, y: t.y, a: r1(t.a), p: r1(t.p), hp: t.hp, alive: t.alive, w: t.weapon, ammo: t.ammo, tx: r1(t.tx) } : null
      ),
      turn,
      phase,
      timer: phase === 'aim' ? Math.max(0, Math.ceil((turnEnds - now) / 1000)) : 0,
      wind,
      projs: projs.map((p) => [p.type, r1(p.x), r1(p.y), r1(p.vx), r1(p.vy)]),
      booms: booms.filter((b) => now - b.at < 800).map((b) => [b.id, b.x, b.y, b.r, b.kind]),
      alive: [0, 1, 2, 3].map(alive),
      hud: tanks.map((t, s) => (ctx.present(s) ? (t && t.alive ? `HP ${t.hp}` : 'out') : '')),
    };
  }

  return { init, begin, step, onMessage, onLeave, snapshot };
};
