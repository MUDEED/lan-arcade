(() => {
  'use strict';
  // /tv = spectator screen (no control).   / = player (phone or PC).
  const isTV = location.pathname.startsWith('/tv');
  const COLORS = ['#ff5252', '#4aa3ff', '#4cd964', '#ffd54a'];
  const NAMES = ['RED', 'BLUE', 'GREEN', 'YELLOW'];
  const MODE_NAMES = { hockey: 'Air Hockey', archery: 'Archery', worms: 'Worms', spear: 'Spear Duel' };
  const HALF = 500, PAD_LEN = 170, PAD_TOP = 450, PAD_T = 26, R = 18;
  const PAD_RANGE = HALF - PAD_LEN / 2;

  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d');
  const startBtn = document.getElementById('startBtn');
  const fireBtn = document.getElementById('fireBtn');
  const modeBar = document.getElementById('modeBar');
  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  addEventListener('resize', resize);
  resize();

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let ws = null, mySide = -1, urls = [], snap = null, snapAt = 0, connected = false;
  let ter = { v: -1, h: null }, lastTerReq = 0;
  let hTarget = 0;                 // hockey paddle target -1..1
  let aim = { x: 0, y: 150 };      // archery aim
  let wAim = { a: 60, p: 60 };     // worms aim
  let dirty = false;
  const dispPads = [0, 0, 0, 0];
  const popups = [];
  let prevArrows = 0, wTx = 500, wasMyTurn = false;
  const seenBooms = new Set(), fxs = [];
  const WEAPON_NAMES = { bazooka: 'Bazooka', grenade: 'Grenade', arrow: 'Arrow', rain: 'Bomb Rain', teleport: 'Teleport' };
  let aimInit = false, prevSt = '', lastEvId = 0;
  const flash = [0, 0, 0, 0];
  const spearPops = [];

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?role=${isTV ? 'tv' : 'player'}`);
    ws.onopen = () => { connected = true; };
    ws.onclose = () => { connected = false; mySide = -1; setTimeout(connect, 1000); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'hello') urls = m.urls || [];
      else if (m.t === 'you') { mySide = m.side; hTarget = 0; aim = { x: 0, y: 150 }; aimInit = false; }
      else if (m.t === 'terrain') ter = { v: m.v, h: m.h };
      else if (m.t === 's') { snap = m; snapAt = performance.now(); }
    };
  }
  connect();
  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  // ---------- scale helpers ----------
  const sq = () => Math.min(W, H) / 1060;                 // square scenes (hockey, archery)
  const sw = () => Math.min(W / 1000, H / 640);           // worms scene (1000x600)

  // ---------- input ----------
  let ptr = null;
  function onPointer(e, down) {
    if (isTV || mySide < 0 || !snap) return;
    const g = snap.g;
    if (snap.mode === 'hockey') {
      hTarget = clamp((e.clientX - W / 2) / sq() / PAD_RANGE, -1, 1);
      dirty = true;
    } else if (snap.mode === 'archery') {
      if (ptr && !down && (e.buttons || e.pointerType === 'touch')) {
        aim.x = clamp(aim.x + ((e.clientX - ptr.x) / sq()) * 1.7, -450, 450);
        aim.y = clamp(aim.y + ((e.clientY - ptr.y) / sq()) * 1.7, -420, 420);
        dirty = true;
      }
    } else if (snap.mode === 'worms') {
      const t = g.tanks && g.tanks[mySide];
      if (t && g.turn === mySide && g.phase === 'aim' && (down || e.buttons || e.pointerType === 'touch')) {
        const s = sw();
        const sx = (e.clientX - W / 2) / s + 500;
        const sy = (e.clientY - H / 2) / s + 300;
        if (t.w === 'rain' || t.w === 'teleport') {
          wTx = clamp(sx, 10, 990);
        } else {
          const dx = sx - t.x, dy = t.y - 8 - sy;
          let a = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (a < 0) a = dx >= 0 ? 0 : 180;
          wAim = { a, p: clamp(Math.hypot(dx, dy) / 2.4, 5, 100) };
        }
        dirty = true;
      }
    }
    else if (snap.mode === 'spear') {
      const fx = g.figs && g.figs[mySide];
      if (fx != null && (down || e.buttons || e.pointerType === 'touch')) {
        const s = sw();
        const sx = (e.clientX - W / 2) / s + 500;
        const sy = (e.clientY - H / 2) / s + 300;
        const dx = sx - fx, dy = 450 - sy;
        let a = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (a < 0) a = dx >= 0 ? 0 : 180;
        wAim = { a, p: clamp(Math.hypot(dx, dy) / 2.4, 5, 100) };
        aimInit = true;
        dirty = true;
      }
    }
    ptr = { x: e.clientX, y: e.clientY };
  }
  cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch (_) {} ptr = { x: e.clientX, y: e.clientY }; onPointer(e, true); });
  cv.addEventListener('pointermove', (e) => onPointer(e, false));
  cv.addEventListener('pointerup', () => { ptr = null; });
  cv.addEventListener('pointercancel', () => { ptr = null; });

  const keys = {};
  addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (snap && snap.mode === 'worms' && !isTV && '12345'.includes(e.key) && e.key.length === 1) {
      send({ t: 'weapon', w: ['bazooka', 'grenade', 'arrow', 'rain', 'teleport'][Number(e.key) - 1] });
    }
    if (e.key === ' ' || e.key === 'Enter') {
      if (fireBtn.style.display !== 'none') fireBtn.click();
      else if (startBtn.style.display !== 'none') startBtn.click();
      e.preventDefault();
    }
  });
  addEventListener('keyup', (e) => { keys[e.key] = false; });

  setInterval(() => {
    if (isTV || mySide < 0 || !snap) return;
    const l = keys.ArrowLeft || keys.a || keys.A, r = keys.ArrowRight || keys.d || keys.D;
    const u = keys.ArrowUp || keys.w || keys.W, dn = keys.ArrowDown || keys.s || keys.S;
    const mode = snap.mode;
    if (mode === 'hockey') {
      if (l || r) { hTarget = clamp(hTarget + (r ? 0.05 : 0) - (l ? 0.05 : 0), -1, 1); dirty = true; }
      if (dirty) send({ t: 'in', x: hTarget });
    } else if (mode === 'archery') {
      if (l || r || u || dn) {
        aim.x = clamp(aim.x + (r ? 9 : 0) - (l ? 9 : 0), -450, 450);
        aim.y = clamp(aim.y + (dn ? 9 : 0) - (u ? 9 : 0), -420, 420);
        dirty = true;
      }
      if (dirty) send({ t: 'aim', x: aim.x, y: aim.y });
    } else if (mode === 'worms') {
      const g = snap.g;
      const me = g.tanks && g.tanks[mySide];
      const myTurn = g.turn === mySide && g.phase === 'aim' && snap.st === 'playing';
      if (myTurn && me) {
        if (!wasMyTurn) { wAim = { a: me.a, p: me.p }; wTx = me.tx; }
        if (me.w === 'rain' || me.w === 'teleport') {
          if (l || r) { wTx = clamp(wTx + (r ? 6 : 0) - (l ? 6 : 0), 10, 990); dirty = true; }
        } else if (l || r || u || dn) {
          wAim.a = clamp(wAim.a + (l ? 1 : 0) - (r ? 1 : 0), 0, 180);
          wAim.p = clamp(wAim.p + (u ? 1 : 0) - (dn ? 1 : 0), 5, 100);
          dirty = true;
        }
        if (dirty) send({ t: 'aim', a: wAim.a, p: wAim.p, tx: wTx });
      } else if (me) {
        wAim = { a: me.a, p: me.p };
        wTx = me.tx;
      }
      wasMyTurn = myTurn;
    }
    else if (mode === 'spear') {
      const g = snap.g;
      if (snap.st === 'countdown' && prevSt !== 'countdown') aimInit = false;
      prevSt = snap.st;
      if (!aimInit && g.aim && g.aim[mySide]) { wAim = { a: g.aim[mySide].a, p: g.aim[mySide].p }; aimInit = true; }
      if (l || r || u || dn) {
        wAim.a = clamp(wAim.a + (l ? 1 : 0) - (r ? 1 : 0), 0, 180);
        wAim.p = clamp(wAim.p + (u ? 1 : 0) - (dn ? 1 : 0), 5, 100);
        dirty = true;
      }
      if (dirty) send({ t: 'aim', a: wAim.a, p: wAim.p });
    }
    dirty = false;
  }, 16);

  startBtn.addEventListener('click', () => {
    send({ t: 'start' });
    try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); } catch (_) {}
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch (_) {}
  });
  fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); send({ t: 'fire' }); });
  fireBtn.addEventListener('click', () => { if (!('ontouchstart' in window)) send({ t: 'fire' }); });
  const weaponBar = document.getElementById('weaponBar');
  weaponBar.addEventListener('click', (e) => {
    const w = e.target && e.target.dataset && e.target.dataset.w;
    if (w) send({ t: 'weapon', w });
  });
  modeBar.addEventListener('click', (e) => {
    const m = e.target && e.target.dataset && e.target.dataset.m;
    if (m) send({ t: 'mode', mode: m });
  });

  // ---------- drawing helpers ----------
  function text(str, x, y, size, color, align) {
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(3, size / 8);
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineJoin = 'round';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color || '#fff';
    ctx.fillText(str, x, y);
  }

  // ---------- hockey ----------
  function drawHockey(now) {
    const g = snap.g;
    const rotSide = !isTV && mySide >= 0 ? mySide : 0;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((rotSide * Math.PI) / 2);
    ctx.scale(sq(), sq());
    ctx.fillStyle = '#121826';
    ctx.fillRect(-HALF, -HALF, 2 * HALF, 2 * HALF);
    ctx.strokeStyle = 'rgba(255,255,255,.08)';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 130, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-HALF, 0); ctx.lineTo(HALF, 0); ctx.moveTo(0, -HALF); ctx.lineTo(0, HALF); ctx.stroke();
    for (let s = 0; s < 4; s++) {
      ctx.save();
      ctx.rotate((-s * Math.PI) / 2);
      const al = g.alive[s];
      ctx.lineCap = 'round';
      ctx.strokeStyle = al ? COLORS[s] + '66' : '#46506a';
      ctx.lineWidth = al ? 10 : 16;
      ctx.beginPath(); ctx.moveTo(-HALF + 6, HALF - 4); ctx.lineTo(HALF - 6, HALF - 4); ctx.stroke();
      if (al) {
        let x;
        if (s === mySide && !isTV) x = hTarget * PAD_RANGE;
        else { dispPads[s] += (g.pads[s] - dispPads[s]) * 0.5; x = dispPads[s]; }
        ctx.fillStyle = COLORS[s];
        ctx.shadowColor = COLORS[s];
        ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.roundRect(x - PAD_LEN / 2, PAD_TOP, PAD_LEN, PAD_T, 10); ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
    if (snap.st === 'playing' || snap.st === 'countdown') {
      const dt = Math.min(0.06, (now - snapAt) / 1000);
      const blink = g.serving && Math.floor(now / 150) % 2 === 0;
      ctx.fillStyle = blink ? '#8892a8' : '#fff';
      ctx.shadowColor = '#fff';
      ctx.shadowBlur = 20;
      ctx.beginPath(); ctx.arc(g.puck[0] + g.v[0] * dt, g.puck[1] + g.v[1] * dt, R, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  // ---------- archery ----------
  const RING = (pts) => (pts >= 9 ? '#ffd54a' : pts >= 7 ? '#e5484d' : pts >= 5 ? '#3b82d6' : pts >= 3 ? '#1b1b22' : '#f1f1f1');
  function drawArchery(now) {
    const g = snap.g;
    if (g.arrows.length < prevArrows) popups.length = 0;
    if (g.arrows.length > prevArrows) {
      const a = g.arrows[g.arrows.length - 1];
      popups.push({ x: a[4] ? a[1] : g.tx + a[1], y: a[4] ? a[2] : g.ty + a[2], pts: a[3], s: a[0], t0: now });
    }
    prevArrows = g.arrows.length;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(sq(), sq());
    const grad = ctx.createLinearGradient(0, -500, 0, 500);
    grad.addColorStop(0, '#16253b'); grad.addColorStop(0.7, '#25402f'); grad.addColorStop(1, '#1d3325');
    ctx.fillStyle = grad;
    ctx.fillRect(-HALF, -HALF, 1000, 1000);
    const { tx, ty, R: TR } = g;
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 14; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, ty + TR * 0.6); ctx.lineTo(tx, 420); ctx.stroke();
    for (let i = 10; i >= 1; i--) {
      ctx.fillStyle = RING(11 - i);
      ctx.beginPath(); ctx.arc(tx, ty, (TR * i) / 10, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
    for (let i = 1; i <= 10; i++) { ctx.beginPath(); ctx.arc(tx, ty, (TR * i) / 10, 0, Math.PI * 2); ctx.stroke(); }
    for (const a of g.arrows) {
      const x = a[4] ? a[1] : tx + a[1], y = a[4] ? a[2] : ty + a[2];
      ctx.fillStyle = COLORS[a[0]]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    for (let s = 0; s < 4; s++) {
      const c = g.cross[s];
      if (!c) continue;
      const mine = s === mySide && !isTV;
      const r = mine ? 30 : 20;
      ctx.strokeStyle = COLORS[s]; ctx.lineWidth = mine ? 6 : 4;
      ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
      ctx.moveTo(c[0] - r * 1.5, c[1]); ctx.lineTo(c[0] + r * 1.5, c[1]);
      ctx.moveTo(c[0], c[1] - r * 1.5); ctx.lineTo(c[0], c[1] + r * 1.5);
      ctx.stroke();
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i], age = (now - p.t0) / 1000;
      if (age > 1) { popups.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - age;
      text(p.pts ? `+${p.pts}` : 'miss', p.x, p.y - 30 - age * 60, 52, COLORS[p.s]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- worms ----------
  function drawWorms(now) {
    const g = snap.g;
    if (ter.v !== g.tv && now - lastTerReq > 700) { lastTerReq = now; send({ t: 'needTerrain' }); }
    for (const b of g.booms) {
      if (seenBooms.has(b[0])) continue;
      seenBooms.add(b[0]);
      if (seenBooms.size > 300) seenBooms.clear();
      fxs.push({ x: b[1], y: b[2], r: b[3], kind: b[4], at: now });
    }
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(sw(), sw());
    ctx.translate(-500, -300);
    ctx.beginPath(); ctx.rect(0, 0, 1000, 600); ctx.clip();
    const sky = ctx.createLinearGradient(0, 0, 0, 600);
    sky.addColorStop(0, '#12233d'); sky.addColorStop(1, '#3b5f86');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1000, 600);
    if (ter.h) {
      const h = ter.h;
      ctx.beginPath(); ctx.moveTo(0, 600);
      for (let x = 0; x < 1000; x += 2) ctx.lineTo(x, h[x]);
      ctx.lineTo(999, h[999]); ctx.lineTo(1000, 600); ctx.closePath();
      ctx.fillStyle = '#6b4a2f'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, h[0]);
      for (let x = 2; x < 1000; x += 2) ctx.lineTo(x, h[x]);
      ctx.strokeStyle = '#5fae4e'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
    }
    for (let s = 0; s < 4; s++) {
      const t = g.tanks[s];
      if (!t || !t.alive) continue;
      const cx = t.x, cy = t.y - 10;
      const ang = (t.a * Math.PI) / 180;
      ctx.strokeStyle = '#222'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * 26, cy - Math.sin(ang) * 26); ctx.stroke();
      ctx.fillStyle = COLORS[s]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + (t.a < 90 ? 4 : -4), cy - 3, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx + (t.a < 90 ? 5 : -5), cy - 3, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(cx - 20, cy - 38, 40, 7);
      ctx.fillStyle = t.hp > 50 ? '#4cd964' : t.hp > 25 ? '#ffd54a' : '#ff5252';
      ctx.fillRect(cx - 20, cy - 38, (40 * t.hp) / 100, 7);
      if (s === g.turn && g.phase === 'aim') {
        const bob = Math.sin(now / 160) * 4;
        ctx.fillStyle = COLORS[s];
        ctx.beginPath(); ctx.moveTo(cx, cy - 46 + bob); ctx.lineTo(cx - 8, cy - 58 + bob); ctx.lineTo(cx + 8, cy - 58 + bob); ctx.closePath(); ctx.fill();
        if (t.w === 'rain' || t.w === 'teleport') {
          // target marker: vertical line to the ground at the chosen spot
          const tx = s === mySide && !isTV ? wTx : t.tx;
          const gy = ter.h ? ter.h[clamp(Math.round(tx), 0, 999)] : 450;
          ctx.setLineDash([6, 8]); ctx.strokeStyle = t.w === 'rain' ? '#ffb020' : '#4aa3ff'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(tx, 10); ctx.lineTo(tx, gy); ctx.stroke(); ctx.setLineDash([]);
          if (t.w === 'rain') {
            ctx.fillStyle = '#ffb020';
            for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(tx + (i - 2) * 45, 24, 7, 0, Math.PI * 2); ctx.fill(); }
          } else {
            ctx.strokeStyle = '#4aa3ff'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(tx, gy - 10, 14, 0, Math.PI * 2); ctx.stroke();
          }
        } else {
          // aim preview: dotted line, length = power
          const len = 20 + t.p * 1.3;
          ctx.setLineDash([2, 9]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(cx + Math.cos(ang) * 30, cy - Math.sin(ang) * 30);
          ctx.lineTo(cx + Math.cos(ang) * (30 + len), cy - Math.sin(ang) * (30 + len)); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    for (const p of g.projs) {
      const [type, x, y, vx, vy] = p;
      if (type === 'arrow') {
        const a = Math.atan2(vy, vx);
        ctx.strokeStyle = '#f2e6c8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * 26, y - Math.sin(a) * 26); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
      } else if (type === 'grenade') {
        ctx.fillStyle = '#4c8a3c'; ctx.strokeStyle = '#1d3a16'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (Math.floor(now / 120) % 2 === 0) { ctx.fillStyle = '#ff5252'; ctx.beginPath(); ctx.arc(x, y - 8, 3, 0, Math.PI * 2); ctx.fill(); }
      } else if (type === 'bomb') {
        ctx.fillStyle = '#8a8fa3'; ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = '#ffe9a8'; ctx.shadowColor = '#ffb020'; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      }
    }
    for (let i = fxs.length - 1; i >= 0; i--) {
      const f = fxs[i], age = (now - f.at) / 500;
      if (age >= 1) { fxs.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - age;
      ctx.fillStyle = f.kind === 1 ? '#4aa3ff' : '#ff9a2e';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.6 + 0.7 * age), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- spear duel ----------
  function drawSpear(now) {
    const g = snap.g;
    if (g.ev && g.ev.id !== lastEvId) {
      lastEvId = g.ev.id;
      flash[g.ev.tgt] = now;
      spearPops.push({ ...g.ev, t0: now });
    }
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(sw(), sw());
    ctx.translate(-500, -300);
    ctx.beginPath(); ctx.rect(0, 0, 1000, 600); ctx.clip();
    const sky = ctx.createLinearGradient(0, 0, 0, 500);
    sky.addColorStop(0, '#1a2540'); sky.addColorStop(1, '#6b86a8');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1000, 600);
    ctx.fillStyle = '#5a4630'; ctx.fillRect(0, 500, 1000, 100);
    ctx.fillStyle = '#5fae4e'; ctx.fillRect(0, 498, 1000, 8);

    const spearLine = (x, y, ang, len, color) => {
      ctx.strokeStyle = '#d9c9a3'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * 9, y + Math.sin(ang) * 9);
      ctx.lineTo(x - Math.cos(ang) * 4 + Math.sin(ang) * 5, y - Math.sin(ang) * 4 - Math.cos(ang) * 5);
      ctx.lineTo(x - Math.cos(ang) * 4 - Math.sin(ang) * 5, y - Math.sin(ang) * 4 + Math.cos(ang) * 5);
      ctx.closePath(); ctx.fill();
    };
    for (const k of g.stuck) spearLine(k[0], k[1], k[2], 34, COLORS[k[3]]);

    for (let s = 0; s < 4; s++) {
      const fx = g.figs[s];
      if (fx == null) continue;
      const hit = now - flash[s] < 250;
      const col = hit ? '#ffffff' : COLORS[s];
      ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(fx, 468); ctx.lineTo(fx - 9, 500); ctx.moveTo(fx, 468); ctx.lineTo(fx + 9, 500);
      ctx.moveTo(fx, 440); ctx.lineTo(fx, 468); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(fx, 430, 12, 0, Math.PI * 2); ctx.fill();
      const am = g.aim[s];
      if (am) {
        const ang = (am.a * Math.PI) / 180;
        const hx = fx + Math.cos(ang) * 20, hy = 450 - Math.sin(ang) * 20;
        ctx.strokeStyle = col; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(fx, 446); ctx.lineTo(hx, hy); ctx.stroke();
        if (g.left[s] > 0) spearLine(hx + Math.cos(ang) * 22, hy - Math.sin(ang) * 22, -ang, 40, COLORS[s]);
        if (s === mySide && !isTV && snap.st === 'playing') {
          // short aim preview so the arc can be judged but not solved
          const sp = am.p * 9.5;
          let x = hx, y = hy, vx = Math.cos(ang) * sp, vy = -Math.sin(ang) * sp;
          ctx.fillStyle = '#fff';
          for (let i = 0; i < 14; i++) {
            for (let j = 0; j < 3; j++) { vy += 520 * 0.014; x += vx * 0.014; y += vy * 0.014; }
            ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    }
    for (const sp of g.spears) spearLine(sp[0], sp[1], Math.atan2(sp[3], sp[2]), 40, COLORS[sp[4]]);

    for (let i = spearPops.length - 1; i >= 0; i--) {
      const p = spearPops[i], age = (now - p.t0) / 1000;
      if (age > 1.1) { spearPops.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, 1.4 - age);
      const head = p.part === 'head';
      text(head ? `HEAD! +${p.pts}` : `${p.part} +${p.pts}`, p.x, p.y - 40 - age * 50, head ? 46 : 30, head ? '#ffd54a' : COLORS[p.s]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- HUD + messages ----------
  function drawHud() {
    const g = snap.g;
    const big = isTV ? Math.min(W, H) / 16 : Math.min(W, H) / 14;
    const present = [0, 1, 2, 3].filter((s) => snap.present[s]);
    const n = Math.max(1, present.length);
    const slotW = Math.min(W / n, big * 7);
    const x0 = W / 2 - (slotW * n) / 2 + slotW / 2;
    present.forEach((s, i) => {
      const x = x0 + i * slotW;
      const dead = snap.st !== 'lobby' && !g.alive[s];
      ctx.globalAlpha = dead ? 0.35 : 1;
      text(NAMES[s] + (s === mySide && !isTV ? ' (you)' : ''), x, big * 0.6, big * 0.5, COLORS[s]);
      text(g.hud[s] || '', x, big * 1.3, big * 0.5, COLORS[s]);
      ctx.globalAlpha = 1;
    });
  }

  function drawMessages() {
    const g = snap.g;
    const cx = W / 2, cy = H / 2, big = Math.min(W, H) / 10;
    const lobby = snap.st === 'lobby';
    const n = snap.present.filter(Boolean).length;
    const mode = snap.mode;
    const player = !isTV && mySide >= 0;

    startBtn.style.display = lobby && player && n >= 2 ? 'block' : 'none';
    modeBar.style.display = lobby && player ? 'flex' : 'none';
    for (const b of modeBar.children) b.classList.toggle('on', b.dataset.m === mode);
    const canFire = player && snap.st === 'playing' &&
      (((mode === 'archery' || mode === 'spear') && g.left[mySide] > 0) || (mode === 'worms' && g.turn === mySide && g.phase === 'aim'));
    fireBtn.style.display = canFire ? 'block' : 'none';
    const myT = mode === 'worms' && player ? g.tanks && g.tanks[mySide] : null;
    const showWeapons = !!myT && myT.alive && snap.st === 'playing' && g.turn === mySide && g.phase === 'aim';
    weaponBar.style.display = showWeapons ? 'flex' : 'none';
    if (showWeapons) {
      for (const b of weaponBar.children) {
        const w = b.dataset.w;
        const ammo = w === 'bazooka' ? '\u221e' : myT.ammo[w];
        const label = `${WEAPON_NAMES[w]} ${ammo}`;
        if (b.textContent !== label) b.textContent = label;
        b.disabled = ammo === 0;
        b.classList.toggle('on', myT.w === w);
      }
    }

    if (lobby) {
      ctx.fillStyle = 'rgba(8,10,16,.72)';
      ctx.fillRect(0, cy - big * 1.9, W, big * 3.8);
      if (isTV) {
        text(`Game: ${MODE_NAMES[mode]}`, cx, cy - big * 1.35, big * 0.6, '#4aa3ff');
        text('Join with your phone', cx, cy - big * 0.6, big * 0.5);
        text(urls[0] || location.origin, cx, cy + big * 0.25, big * 0.62, '#4cd964');
        text(`Players: ${n}/4   ·   ${n >= 2 ? 'Press START on a phone' : 'Need at least 2 players'}`, cx, cy + big * 1.2, big * 0.4, '#cfd6e6');
      } else if (mySide >= 0) {
        text(`You are ${NAMES[mySide]}`, cx, cy - big * 1.0, big * 0.7, COLORS[mySide]);
        text(`${MODE_NAMES[mode]} · Players: ${n}/4`, cx, cy - big * 0.1, big * 0.42, '#cfd6e6');
        text(n >= 2 ? 'Pick a game above, then START' : 'Waiting for another player…', cx, cy + big * 0.7, big * 0.36, '#cfd6e6');
        const hint = mode === 'hockey' ? 'Drag left / right' : mode === 'archery' ? 'Drag to aim, tap FIRE' : mode === 'spear' ? 'Turn sideways. Drag to aim, FIRE. Head = 5!' : 'Turn sideways. Pick a weapon, drag to aim, FIRE';
        text(hint, cx, cy + big * 1.35, big * 0.32, '#8892a8');
      } else {
        text('Game is full', cx, cy, big * 0.6);
      }
    } else if (snap.st === 'countdown') {
      text(String(snap.count), cx, cy, big * 2.4);
      text(MODE_NAMES[mode], cx, cy + big * 1.8, big * 0.5, '#cfd6e6');
    } else if (snap.st === 'over') {
      const w = snap.winner;
      ctx.fillStyle = 'rgba(8,10,16,.72)';
      ctx.fillRect(0, cy - big * 1.2, W, big * 2.4);
      text(w >= 0 ? `${NAMES[w]} wins!` : 'Draw', cx, cy - big * 0.2, big * 0.9, w >= 0 ? COLORS[w] : '#fff');
      text('Back to lobby…', cx, cy + big * 0.7, big * 0.36, '#cfd6e6');
    } else if (snap.st === 'playing') {
      if (mode === 'worms') {
        const t = g.turn >= 0 ? NAMES[g.turn] : '';
        if (g.phase === 'aim') {
          const tk = g.tanks[g.turn];
          text(`${t}'s turn  ${g.timer}s  \u00b7  ${tk ? WEAPON_NAMES[tk.w] : ''}`, cx, big * 2.3, big * 0.42, COLORS[g.turn]);
        }
        const wnd = g.wind, arrows = Math.min(4, Math.ceil(Math.abs(wnd) / 13));
        text(`Wind ${wnd === 0 ? '-' : (wnd < 0 ? '←' : '→').repeat(arrows)}`, cx, big * 2.9, big * 0.34, '#cfd6e6');
        if (!isTV && H > W * 1.15) text('Rotate phone sideways', cx, H - big * 0.7, big * 0.4, '#ffd54a');
      } else if (mode === 'spear') {
        if (!isTV && H > W * 1.15) text('Rotate phone sideways', cx, H - big * 0.7, big * 0.4, '#ffd54a');
      } else if (!isTV && mySide >= 0 && !g.alive[mySide]) {
        text('You are out – watch!', cx, H - big * 0.8, big * 0.4);
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!connected || !snap) {
      text('Connecting…', W / 2, H / 2, Math.min(W, H) / 12);
      return;
    }
    if (snap.mode === 'hockey') drawHockey(now);
    else if (snap.mode === 'archery') drawArchery(now);
    else if (snap.mode === 'spear') drawSpear(now);
    else drawWorms(now);
    drawHud();
    drawMessages();
  }
  requestAnimationFrame(frame);
})();
