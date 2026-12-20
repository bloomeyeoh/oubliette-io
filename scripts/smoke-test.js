'use strict';
/* OUBLIETTE.IO smoke test: boots the real server against a throwaway data
   dir and exercises accounts, dungeon locking, hotbar moves/splits,
   a live boss kill (Boss Key + Song Coins), Key Forge unlock, and save
   persistence across a restart. Run with: npm test */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const ROOT = path.join(__dirname, '..');
const PORT = 3477;
const BASE = 'http://127.0.0.1:' + PORT;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'oubliette-test-'));
let server = null;
let failures = 0;

function check(name, cond, extra) {
  if (cond) console.log('  ok  - ' + name);
  else { failures++; console.log('  FAIL- ' + name + (extra ? ' :: ' + extra : '')); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function startServer() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), OUBLIETTE_DATA_DIR: DATA_DIR, DATABASE_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => process.stdout.write('[srv] ' + d));
  server.stderr.on('data', d => process.stderr.write('[srv!] ' + d));
}
async function stopServer() {
  if (!server) return;
  const p = server;
  server = null;
  p.kill();
  await new Promise(r => p.on('exit', r));
  await sleep(300);
}
async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch (e) {}
    await sleep(300);
  }
  throw new Error('server did not come up');
}
async function api(pathname, body, token) {
  const res = await fetch(BASE + pathname, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
function connectWS(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws?token=' + encodeURIComponent(token));
    const client = { ws, welcome: null, snapshot: null, toasts: [], saves: [] };
    ws.on('message', raw => {
      let msg; try { msg = JSON.parse(raw); } catch { return; }
      if (msg.type === 'welcome') { client.welcome = msg; client.save = msg.save; }
      else if (msg.type === 'snapshot') client.snapshot = msg;
      else if (msg.type === 'toast') client.toasts.push(msg);
      else if (msg.type === 'saveSync') { client.save = msg.save; client.saves.push(msg.save); }
    });
    ws.on('error', reject);
    ws.on('open', () => resolve(client));
  });
}
const send = (c, obj) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(obj)); };
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(150);
  }
  throw new Error('timeout waiting for: ' + label);
}

/* --- tiny BFS over dungeon floors (mirrors the server's pathfinder) --- */
function findPath(layout, x0, y0, x1, y1) {
  const CELL = 44, W = layout.width, H = layout.height;
  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
  const inFloor = (x, y) => layout.floors.some(f => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h);
  const cellOK = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return false;
    const px = cx * CELL + 22, py = cy * CELL + 22, s = 12;
    return inFloor(px, py) && inFloor(px - s, py) && inFloor(px + s, py) && inFloor(px, py - s) && inFloor(px, py + s);
  };
  const nearest = (x, y) => {
    let best = null, bd = 1e18;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      if (!cellOK(cx, cy)) continue;
      const px = cx * CELL + 22, py = cy * CELL + 22, dd = (px - x) ** 2 + (py - y) ** 2;
      if (dd < bd) { bd = dd; best = { cx, cy }; }
    }
    return best;
  };
  const s = nearest(x0, y0), e = nearest(x1, y1);
  if (!s || !e) return null;
  const prev = new Int32Array(cols * rows).fill(-2);
  const sIdx = s.cy * cols + s.cx, eIdx = e.cy * cols + e.cx;
  prev[sIdx] = -1;
  const q = [sIdx]; let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (cur === eIdx) break;
    const cx = cur % cols, cy = Math.floor(cur / cols);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!cellOK(nx, ny)) continue;
      const ni = ny * cols + nx;
      if (prev[ni] !== -2) continue;
      prev[ni] = cur; q.push(ni);
    }
  }
  if (prev[eIdx] === -2) return null;
  const cells = [];
  let cur = eIdx;
  while (cur !== -1) { cells.push({ x: (cur % cols) * CELL + 22, y: Math.floor(cur / cols) * CELL + 22 }); cur = prev[cur]; }
  cells.reverse();
  cells.push({ x: x1, y: y1 });
  return cells;
}

(async () => {
  const suffix = Math.floor(Math.random() * 90000 + 10000);
  const userA = 'SmokeA' + suffix, userB = 'SmokeB' + suffix;
  console.log('data dir:', DATA_DIR);
  try {
    startServer();
    await waitHealth();
    console.log('== accounts ==');
    const ra = await api('/api/auth/register', { username: userA, password: 'testpass1' });
    check('register A', ra.status === 200 && ra.data.token, JSON.stringify(ra.data));
    const rb = await api('/api/auth/register', { username: userB, password: 'testpass2' });
    check('register B', rb.status === 200 && rb.data.token);
    const tokenA = ra.data.token, tokenB = rb.data.token;
    const s0 = ra.data.save;
    check('new save: only Dungeon 1 unlocked', Array.isArray(s0.unlockedDungeons) && s0.unlockedDungeons.join() === '1', JSON.stringify(s0.unlockedDungeons));
    check('new save: 0 Song Coins', s0.songCoins === 0);
    check('new save: hotbar laid out (potion slot 1)', Array.isArray(s0.hotbar) && s0.hotbar.length === 9 && s0.hotbar[0] && s0.hotbar[0].kind === 'potion', JSON.stringify(s0.hotbar));
    check('new save: potion stacks sum to potions', (s0.potionStacks || []).reduce((a, s) => a + s.count, 0) === s0.potions);
    const dup = await api('/api/auth/register', { username: userA, password: 'whatever1' });
    check('duplicate username rejected', dup.status === 409);
    const badLogin = await api('/api/auth/login', { username: userA, password: 'wrongpass' });
    check('wrong password rejected', badLogin.status === 401);
    const login = await api('/api/auth/login', { username: userA, password: 'testpass1' });
    check('login works', login.status === 200);

    console.log('== forge refuses without materials ==');
    const forge0 = await api('/api/forge', { fromLevel: 1 }, tokenA);
    check('forge without Boss Key rejected (400)', forge0.status === 400 && /Boss Key/.test(forge0.data.error || ''), JSON.stringify(forge0.data));

    console.log('== multiplayer lobby + locked dungeon gate ==');
    const cA = await connectWS(tokenA);
    const cB = await connectWS(tokenB);
    await waitFor(() => cA.welcome && cB.welcome, 5000, 'welcomes');
    check('welcome carries lobby layout (3400x2200)', cA.welcome.lobby && cA.welcome.lobby.width === 3400 && cA.welcome.lobby.forge && cA.welcome.lobby.forge.x > 2000);
    check('welcome carries dungeon layouts', cA.welcome.dungeons.length === 20 && cA.welcome.dungeons[0].layout && cA.welcome.dungeons[0].layout.floors.length > 5);
    check('welcome dungeons carry song costs', cA.welcome.dungeons[1].songCost === 70, String(cA.welcome.dungeons[1].songCost));
    await sleep(600);
    const seenByA = (cA.snapshot.players || []).map(p => p.name);
    check('two players see each other in lobby', seenByA.includes(userA) && seenByA.includes(userB), seenByA.join(','));
    const aBefore = (cA.snapshot.players.find(p => p.name === userA) || {}).x;
    cA.toasts.length = 0;
    send(cA, { type: 'enterDungeon', level: 2 });
    await sleep(800);
    check('Dungeon 2 entry refused while locked', cA.snapshot.zone === 'lobby' && cA.toasts.some(t => /locked/.test(t.text)), cA.snapshot.zone + ' | ' + cA.toasts.map(t => t.text).join(' / '));
    send(cA, { type: 'input', up: false, down: false, left: false, right: true, aim: 0 });
    await sleep(700);
    const aAfter = (cA.snapshot.players.find(p => p.name === userA) || {}).x;
    send(cA, { type: 'input', up: false, down: false, left: false, right: false, aim: 0 });
    check('movement syncs (A moved east)', aAfter > aBefore + 40, aBefore + ' -> ' + aAfter);
    send(cA, { type: 'enterDungeon', level: 1 });
    await waitFor(() => cA.snapshot.zone === 'dungeon1', 5000, 'enter dungeon 1');
    check('Dungeon 1 enterable', true);
    send(cB, { type: 'enterDungeon', level: 1 });
    await waitFor(() => cB.snapshot.zone === 'dungeon1', 5000, 'B enters dungeon 1');
    await sleep(500);
    const namesInD1 = (cA.snapshot.players || []).map(p => p.name);
    check('both players co-present in Dungeon 1 instance', namesInD1.includes(userA) && namesInD1.includes(userB), namesInD1.join(','));
    send(cA, { type: 'enterLobby' }); send(cB, { type: 'enterLobby' });
    await sleep(600);

    console.log('== hotbar moves / split / use ==');
    // A is online (lobby). Split 1 potion from resources into slot 5.
    const me1 = await api('/api/me', null, tokenA);
    const potionsBefore = me1.data.save.potions;
    const mv1 = await api('/api/inventory/move', { from: { area: 'potion' }, to: { area: 'hotbar', index: 5 }, count: 1 }, tokenA);
    check('split potion to hotbar slot 6', mv1.status === 200 && mv1.data.save.hotbar[5] && mv1.data.save.hotbar[5].kind === 'potion', JSON.stringify(mv1.data.error || ''));
    check('split keeps total potions', mv1.data.save.potions === potionsBefore, potionsBefore + ' -> ' + mv1.data.save.potions);
    const stack6 = potionStackById(mv1.data.save, mv1.data.save.hotbar[5].stackId);
    check('split stack has exactly 1', stack6 && stack6.count === 1);
    // move starter weapon (bag index 0) to hotbar slot 7, then USE it (equip)
    const weaponId = mv1.data.save.inventory[0].id;
    const mv2 = await api('/api/inventory/move', { from: { area: 'bag', index: 0 }, to: { area: 'hotbar', index: 6 } }, tokenA);
    check('bag weapon moved to hotbar slot 7', mv2.status === 200 && mv2.data.save.hotbar[6] && mv2.data.save.hotbar[6].itemId === weaponId, JSON.stringify(mv2.data.error || ''));
    const use1 = await api('/api/inventory/useHotbar', { slot: 6 }, tokenA);
    check('useHotbar equips the weapon', use1.status === 200 && use1.data.save.equipped.weapon === weaponId);
    // drink the split potion via its hotbar slot
    const use2 = await api('/api/inventory/useHotbar', { slot: 5 }, tokenA);
    check('useHotbar drinks potion (total -1, slot cleared)', use2.status === 200 && use2.data.save.potions === potionsBefore - 1 && !use2.data.save.hotbar[5], JSON.stringify(use2.data.save && { p: use2.data.save.potions, h5: use2.data.save.hotbar[5] }));
    const badMove = await api('/api/inventory/move', { from: { area: 'bag', index: 999 }, to: { area: 'hotbar', index: 0 } }, tokenA);
    check('invalid bag move rejected', badMove.status === 400);
    const badSlot = await api('/api/inventory/useHotbar', { slot: 5 }, tokenA);
    check('using empty slot rejected', badSlot.status === 400);

    cA.ws.close(); cB.ws.close();
    await sleep(800);

    console.log('== seed hero gear, restart, earn Boss Key + Song Coins in real combat ==');
    await stopServer();
    const storePath = path.join(DATA_DIR, 'store.json');
    const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    const key = Object.keys(store.users).find(k => k.toLowerCase() === userA.toLowerCase());
    const sv = store.users[key].save;
    sv.level = 12;
    const w = sv.inventory.find(i => i.id === sv.equipped.weapon);
    const a = sv.inventory.find(i => i.id === sv.equipped.armor);
    if (w) w.power = 120;
    if (a) a.power = 80;
    delete sv.potionStacks;
    sv.potions = 8;
    fs.writeFileSync(storePath, JSON.stringify(store));
    startServer();
    await waitHealth();
    const relogin = await api('/api/auth/login', { username: userA, password: 'testpass1' });
    const tokenA2 = relogin.data.token;
    const c = await connectWS(tokenA2);
    await waitFor(() => c.welcome, 5000, 'welcome after restart');
    const layout = c.welcome.dungeons[0].layout;
    send(c, { type: 'enterDungeon', level: 1 });
    await waitFor(() => c.snapshot && c.snapshot.zone === 'dungeon1', 5000, 'enter D1 for combat');
    let pathCache = null, pathTarget = null, lastAttack = 0, lastPos = null, lastMoveAt = Date.now();
    const combatDeadline = Date.now() + 150000;
    let earned = null;
    while (Date.now() < combatDeadline) {
      const snap = c.snapshot;
      if (!snap) { await sleep(120); continue; }
      if (snap.zone === 'lobby') { // died -> go back in
        send(c, { type: 'enterDungeon', level: 1 });
        await sleep(600);
        continue;
      }
      const me = snap.players.find(p => p.id === snap.you);
      const boss = snap.mobs.find(m => m.isBoss);
      const meApi = await api('/api/me', null, tokenA2);
      const mySave = meApi.data.save;
      earned = mySave;
      if ((mySave.keys['1'] || 0) >= 1 && (mySave.songCoins || 0) >= 70) break;
      // heal if hurt
      if (snap.youInfo && snap.youInfo.hp < snap.youInfo.maxHp * 0.45 && mySave.potions > 0) {
        const pSlot = (mySave.hotbar || []).findIndex(r => r && r.kind === 'potion');
        if (pSlot >= 0) await api('/api/inventory/useHotbar', { slot: pSlot }, tokenA2);
      }
      const hasKey = (mySave.keys['1'] || 0) >= 1;
      let target = null;
      if (!hasKey && boss) target = boss;
      else {
        // farm nearest living mob for Song Coins
        let bd = 1e18;
        for (const m of snap.mobs) { if (m.isBoss) continue; const dd = Math.hypot(m.x - me.x, m.y - me.y); if (dd < bd) { bd = dd; target = m; } }
      }
      if (!target || !me) { await sleep(200); continue; }
      const d = Math.hypot(target.x - me.x, target.y - me.y);
      if (d < 150) {
        send(c, { type: 'input', up: false, down: false, left: false, right: false, aim: Math.atan2(target.y - me.y, target.x - me.x) });
        if (Date.now() - lastAttack > 220) { lastAttack = Date.now(); send(c, { type: 'attack', aim: Math.atan2(target.y - me.y, target.x - me.x) }); }
      } else {
        if (!pathCache || !pathTarget || Math.hypot(pathTarget.x - target.x, pathTarget.y - target.y) > 90) {
          pathCache = findPath(layout, me.x, me.y, target.x, target.y);
          pathTarget = { x: target.x, y: target.y };
        }
        let wp = pathCache && pathCache.length ? pathCache[0] : target;
        while (pathCache && pathCache.length && Math.hypot(pathCache[0].x - me.x, pathCache[0].y - me.y) < 34) pathCache.shift();
        if (pathCache && pathCache.length) wp = pathCache[0];
        // Both-axis steering toward validated path centres: the server
        // resolves axes separately, so the free axis slides the player
        // into the passable lane at corridor mouths (dominant-axis-only
        // input wedges there). Stuck recovery below handles rare cases.
        const mdx = wp.x - me.x, mdy = wp.y - me.y;
        const inp = { type: 'input', up: false, down: false, left: false, right: false, aim: Math.atan2(target.y - me.y, target.x - me.x) };
        if (mdx > 6) inp.right = true; else if (mdx < -6) inp.left = true;
        if (mdy > 6) inp.down = true; else if (mdy < -6) inp.up = true;
        // stuck recovery: sidestep toward the waypoint's column/row, re-route
        if (lastPos && Math.hypot(me.x - lastPos.x, me.y - lastPos.y) < 4 && Date.now() - lastMoveAt > 1300) {
          pathCache = null; lastMoveAt = Date.now();
          inp.up = inp.down = inp.left = inp.right = false;
          if (Math.abs(mdx) >= 10) { if (mdx > 0) inp.right = true; else inp.left = true; }
          else inp.right = true; // pinch at a corridor mouth: shuffle sideways into it
        } else if (!lastPos || Math.hypot(me.x - lastPos.x, me.y - lastPos.y) >= 4) {
          lastPos = { x: me.x, y: me.y }; lastMoveAt = Date.now();
        }
        send(c, inp);
      }
      await sleep(130);
    }
    check('boss kill granted Dungeon 1 Boss Key', earned && (earned.keys['1'] || 0) >= 1, JSON.stringify(earned && earned.keys));
    check('combat earned >= 70 Song Coins', earned && (earned.songCoins || 0) >= 70, String(earned && earned.songCoins));
    const coinsBefore = earned ? earned.songCoins : 0;

    console.log('== walk to the Key Forge and forge Dungeon 2 ==');
    send(c, { type: 'enterLobby' });
    await waitFor(() => c.snapshot.zone === 'lobby', 5000, 'back in lobby');
    const forgePos = c.welcome.lobby.forge;
    const walkDeadline = Date.now() + 60000;
    while (Date.now() < walkDeadline) {
      const me = c.snapshot.players.find(p => p.id === c.snapshot.you);
      if (!me) { await sleep(150); continue; }
      const d = Math.hypot(forgePos.x - me.x, forgePos.y - me.y);
      if (d <= 190) break;
      const fdx = forgePos.x - me.x, fdy = forgePos.y - me.y;
      const finp = { type: 'input', up: false, down: false, left: false, right: false, aim: 0 };
      if (Math.abs(fdx) > Math.abs(fdy)) { if (fdx > 8) finp.right = true; else if (fdx < -8) finp.left = true; }
      else { if (fdy > 8) finp.down = true; else if (fdy < -8) finp.up = true; }
      send(c, finp);
      await sleep(130);
    }
    const meFinal = c.snapshot.players.find(p => p.id === c.snapshot.you);
    check('reached Key Forge (<210px)', meFinal && Math.hypot(forgePos.x - meFinal.x, forgePos.y - meFinal.y) <= 210, meFinal && Math.round(Math.hypot(forgePos.x - meFinal.x, forgePos.y - meFinal.y)));
    const forged = await api('/api/forge', { fromLevel: 1 }, tokenA2);
    check('forge succeeds at the forge', forged.status === 200 && forged.data.unlockedLevel === 2, JSON.stringify(forged.data.error || ''));
    if (forged.status === 200) {
      check('forge consumed 70 Song Coins', forged.data.save.songCoins === coinsBefore - 70, coinsBefore + ' -> ' + forged.data.save.songCoins);
      check('forge consumed the Boss Key', (forged.data.save.keys['1'] || 0) === (earned.keys['1'] || 0) - 1);
    }
    const forgeAgain = await api('/api/forge', { fromLevel: 1 }, tokenA2);
    check('re-forge of unlocked dungeon rejected', forgeAgain.status === 400);
    const forge2 = await api('/api/forge', { fromLevel: 2 }, tokenA2);
    check('forge Dungeon 3 without its Boss Key rejected', forge2.status === 400);
    send(c, { type: 'enterDungeon', level: 2 });
    const inD2 = await waitFor(() => c.snapshot.zone === 'dungeon2', 4000, 'enter dungeon 2').catch(() => null);
    check('Dungeon 2 now enterable', !!inD2);
    await sleep(500); // outlast the server's zone-change cooldown
    send(c, { type: 'enterLobby' });
    await waitFor(() => c.snapshot.zone === 'lobby', 4000, 'back in lobby before D3 attempt');
    c.toasts.length = 0;
    send(c, { type: 'enterDungeon', level: 3 });
    await sleep(800);
    check('Dungeon 3 still locked (no chain-jumping)', c.snapshot.zone === 'lobby', c.snapshot.zone);
    c.ws.close();
    await sleep(600);

    console.log('== persistence across restart ==');
    await stopServer();
    startServer();
    await waitHealth();
    const relogin2 = await api('/api/auth/login', { username: userA, password: 'testpass1' });
    const sv2 = relogin2.data.save;
    check('unlock persisted after restart', (sv2.unlockedDungeons || []).includes(2), JSON.stringify(sv2.unlockedDungeons));
    check('Song Coin balance persisted', sv2.songCoins === coinsBefore - 70, sv2.songCoins + ' vs ' + (coinsBefore - 70));
    check('hotbar persisted (weapon slot 7)', sv2.hotbar[6] && sv2.hotbar[6].kind === 'item');
    const meB = await api('/api/me', null, tokenB);
    check('other account unaffected (still only D1)', (meB.data.save.unlockedDungeons || []).join() === '1');
  } catch (e) {
    failures++;
    console.error('SMOKE ERROR:', e && e.stack || e);
  } finally {
    await stopServer();
    if (failures === 0) {
      try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
      console.log('\nSMOKE TEST PASSED');
    } else {
      console.log('\nSMOKE TEST FAILED (' + failures + ' failures), data kept at', DATA_DIR);
    }
    process.exit(failures ? 1 : 0);
  }
})();
function potionStackById(save, id) { return (save.potionStacks || []).find(s => s.id === id) || null; }
