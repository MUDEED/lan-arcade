'use strict';
// Family Arcade - zero-dependency Node.js server (HTTP + WebSocket + lobby).
// Games live in ./games/*.js.  Run:  node server.js
// Players open http://<this-pc-ip>:3000   TV opens http://<this-pc-ip>:3000/tv

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const LIVES = Number(process.env.LIVES) || 5;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;

function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${PORT}`);
    }
  }
  return out;
}

// ---------- HTTP (static files) ----------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/' || p === '/tv') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------- minimal WebSocket ----------
const clients = new Set();
let nextId = 0;

function sendFrame(socket, op, payload) {
  if (socket.destroyed || !socket.writable) return;
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x80 | op, len]);
  else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | op;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | op;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}
const send = (c, obj) => sendFrame(c.socket, 1, Buffer.from(JSON.stringify(obj)));
const broadcast = (obj) => {
  const msg = Buffer.from(JSON.stringify(obj));
  for (const c of clients) sendFrame(c.socket, 1, msg);
};

function parseFrames(c) {
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const op = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) {
      if (b.length < 4) return;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) return;
      len = Number(b.readBigUInt64BE(2));
      off = 10;
    }
    if (len > 65536) return c.socket.destroy();
    const total = off + (masked ? 4 : 0) + len;
    if (b.length < total) return;
    let payload = b.subarray(off + (masked ? 4 : 0), total);
    if (masked) {
      const mask = b.subarray(off, off + 4);
      payload = Buffer.from(payload);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    c.buf = b.subarray(total);
    if (op === 8) return c.socket.end();
    if (op === 9) sendFrame(c.socket, 10, payload);
    else if (op === 1) handleMessage(c, payload.toString('utf8'));
  }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') return socket.destroy();
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);
  const url = new URL(req.url, 'http://x');
  const c = {
    id: ++nextId,
    socket,
    buf: Buffer.alloc(0),
    role: url.searchParams.get('role') === 'tv' ? 'tv' : 'player',
    side: -1,
  };
  clients.add(c);
  socket.on('data', (d) => {
    c.buf = Buffer.concat([c.buf, d]);
    parseFrames(c);
  });
  socket.on('close', () => onClose(c));
  socket.on('error', () => socket.destroy());
  send(c, { t: 'hello', urls: lanUrls() });
  assignWaiting();
});

// ---------- lobby / game flow ----------
// Seats (sides): 0 RED, 1 BLUE, 2 GREEN, 3 YELLOW. Two players sit opposite each other.
const SLOT_ORDER = [0, 2, 1, 3];
const slots = [0, 1, 2, 3].map(() => ({ client: null }));
const game = { state: 'lobby', mode: 'hockey', startAt: 0, overAt: 0, winner: -1 };

const presentSides = () => [0, 1, 2, 3].filter((s) => slots[s].client);
const presentCount = () => presentSides().length;

function endGame(winner) {
  if (game.state !== 'playing') return;
  game.state = 'over';
  game.winner = winner;
  game.overAt = Date.now() + 7000;
}

const ctx = {
  LIVES,
  clamp,
  r1,
  present: (s) => !!slots[s].client,
  presentSides,
  state: () => game.state,
  endGame,
  broadcast,
  sendTo: send,
};

const MODES = {
  hockey: require('./games/hockey')(ctx),
  archery: require('./games/archery')(ctx),
  worms: require('./games/worms')(ctx),
  spear: require('./games/spear')(ctx),
};
const mode = () => MODES[game.mode];
mode().init();

function assignWaiting() {
  if (game.state !== 'lobby') return;
  let changed = false;
  for (const c of clients) {
    if (c.role !== 'player' || c.side >= 0) continue;
    const free = SLOT_ORDER.find((s) => !slots[s].client);
    if (free === undefined) break;
    slots[free].client = c;
    c.side = free;
    changed = true;
    send(c, { t: 'you', side: free });
  }
  if (changed) mode().init();
}

function onClose(c) {
  if (!clients.has(c)) return;
  clients.delete(c);
  if (c.side >= 0) {
    const side = c.side;
    slots[side].client = null;
    if (game.state === 'playing' || game.state === 'countdown') {
      mode().onLeave(side);
      if (game.state === 'countdown' && presentCount() < 2) game.state = 'lobby';
      if (game.state === 'playing' && presentCount() < 2) endGame(presentSides()[0] ?? -1);
    } else if (game.state === 'lobby') {
      mode().init();
    }
  }
  assignWaiting();
}

function startGame() {
  if (game.state !== 'lobby' || presentCount() < 2) return;
  mode().init();
  game.winner = -1;
  game.state = 'countdown';
  game.startAt = Date.now() + 3000;
}

function handleMessage(c, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  if (!m || typeof m !== 'object') return;
  if (m.t === 'start' && c.side >= 0) startGame();
  else if (m.t === 'mode' && c.side >= 0 && game.state === 'lobby' && MODES[m.mode]) {
    game.mode = m.mode;
    mode().init();
  } else mode().onMessage(c, m);
}

function step(dt) {
  const now = Date.now();
  if (game.state === 'countdown') {
    if (now >= game.startAt) {
      game.state = 'playing';
      mode().begin();
    }
  } else if (game.state === 'playing') {
    mode().step(dt, now);
  } else if (game.state === 'over' && now >= game.overAt) {
    game.state = 'lobby';
    game.winner = -1;
    mode().init();
    assignWaiting();
  }
}

function snapshot() {
  const now = Date.now();
  return {
    t: 's',
    st: game.state,
    mode: game.mode,
    present: [0, 1, 2, 3].map((s) => !!slots[s].client),
    count: game.state === 'countdown' ? Math.max(1, Math.ceil((game.startAt - now) / 1000)) : 0,
    winner: game.winner,
    g: mode().snapshot(),
  };
}

let last = Date.now();
let tickNo = 0;
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000) || 1 / 60;
  last = now;
  step(dt);
  if (++tickNo % 2 === 0 && clients.size) broadcast(snapshot());
}, 1000 / 60);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nFamily Arcade is running.  Games: Air Hockey, Archery, Worms, Spear Duel\n');
  const urls = lanUrls();
  if (!urls.length) console.log(`  Open: http://localhost:${PORT}`);
  for (const u of urls) {
    console.log(`  Phones / PC :  ${u}`);
    console.log(`  TV screen   :  ${u}/tv`);
  }
  console.log('\nAll devices must be on the same Wi-Fi. Press Ctrl+C to stop.\n');
});
