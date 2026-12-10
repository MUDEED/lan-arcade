# Family Arcade - Air Hockey, Archery, Worms, Spear Duel (LAN, 2-4 players)

No installs besides Node.js (https://nodejs.org, version 18 or newer). No npm packages needed.

## Run
1. Unzip this folder on your laptop/PC.
2. Open a terminal in the folder and run:  `node server.js`
3. It prints two addresses. Example:
   - Phones / PC:  http://192.168.1.50:3000
   - TV screen:    http://192.168.1.50:3000/tv
4. Everyone must be on the same Wi-Fi. Open the first address in Chrome on each phone.
   Open the TV address in the TV's browser (or cast a Chrome tab to the TV).
5. On a phone pick a game (Air Hockey / Archery / Worms / Spear Duel) at the top, then tap START.

## Games and controls
- **Air Hockey** (2-4 players): drag left/right. Your paddle is always at the bottom of your screen.
  5 hearts each; the puck passing your paddle costs one. Last one standing wins.
- **Archery** (2-4 players, all at once): drag to move your crosshair (it sways, so time it), tap FIRE.
  6 arrows each, rings score 1-10, highest total wins.
- **Worms** (2-4 players, turn-based): turn the phone sideways. On your turn pick a weapon (buttons on the left),
  aim, then tap FIRE. Wind pushes shots. Explosions dig the ground. Last worm alive wins. 25 seconds per turn.
  - Bazooka: unlimited rocket, medium crater. Drag from your worm to aim (direction = angle, distance = power).
  - Grenade (4): bounces and explodes after 3 seconds, huge blast.
  - Arrow (6): fast and flat, 35 damage on a direct hit, barely marks the ground.
  - Bomb Rain (2): drag to pick a spot; 5 bombs fall around it.
  - Teleport (2): drag to pick a spot; your worm jumps there.
  - PC keys 1-5 pick weapons.
- **Spear Duel** (2-4 players, real time): turn the phone sideways. Drag from your fighter to aim
  (direction = angle, distance = power), tap FIRE. Figures pace back and forth, so time your throw.
  Hit zones: HEAD = 5 (critical), body = 2, legs = 1. 8 spears each, highest score wins
  (ties: most head hits).
- PC keyboard: Left/Right (A/D) and Up/Down (W/S) to aim, Space or Enter = FIRE / START.

## Troubleshooting
- Phone can't open the page: Windows firewall may ask to allow Node.js - choose "Private networks".
- Still blocked: turn off "AP / client isolation" in the router, and don't use the Guest Wi-Fi.
- Different port: `PORT=8080 node server.js` (Windows PowerShell: `$env:PORT=8080; node server.js`).
- Hockey hearts: `LIVES=3 node server.js`.

## Adding another game
Copy `games/archery.js` as a template (it exports init, begin, step, onMessage, onLeave, snapshot), register it
in `server.js` (MODES), and add a draw function in `public/client.js`.
