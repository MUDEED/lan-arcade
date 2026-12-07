# Family Arcade - Air Hockey, Archery, Worms (LAN, 2-4 players)

No installs besides Node.js (https://nodejs.org, version 18 or newer). No npm packages needed.

## Run
1. Unzip this folder on your laptop/PC.
2. Open a terminal in the folder and run:  `node server.js`
3. It prints two addresses. Example:
   - Phones / PC:  http://192.168.1.50:3000
   - TV screen:    http://192.168.1.50:3000/tv
4. Everyone must be on the same Wi-Fi. Open the first address in Chrome on each phone.
   Open the TV address in the TV's browser (or cast a Chrome tab to the TV).
5. On a phone pick a game (Air Hockey / Archery / Worms) at the top, then tap START.

## Games and controls
- **Air Hockey** (2-4 players): drag left/right. Your paddle is always at the bottom of your screen.
  5 hearts each; the puck passing your paddle costs one. Last one standing wins.
- **Archery** (2-4 players, all at once): drag to move your crosshair (it sways, so time it), tap FIRE.
  6 arrows each, rings score 1-10, highest total wins.
- **Worms** (2-4 players, turn-based): turn the phone sideways. On your turn drag from your worm to aim
  (direction = angle, distance = power), then tap FIRE. Wind pushes the shot. Explosions dig the ground.
  Last worm alive wins. 25 seconds per turn.
- PC keyboard: Left/Right (A/D) and Up/Down (W/S) to aim, Space or Enter = FIRE / START.

## Troubleshooting
- Phone can't open the page: Windows firewall may ask to allow Node.js - choose "Private networks".
- Still blocked: turn off "AP / client isolation" in the router, and don't use the Guest Wi-Fi.
- Different port: `PORT=8080 node server.js` (Windows PowerShell: `$env:PORT=8080; node server.js`).
- Hockey hearts: `LIVES=3 node server.js`.

## Adding another game
Copy `games/archery.js` as a template (it exports init, begin, step, onMessage, onLeave, snapshot), register it
in `server.js` (MODES), and add a draw function in `public/client.js`.
