'use strict';
/* ============================================================
   OUBLIETTE.IO — vector MMO dungeon crawler
   Express + WebSocket authoritative server.
   Postgres on Render via DATABASE_URL; falls back to a local
   JSON store (data/store.json) so it runs anywhere with no setup.
   ============================================================ */
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.GAME_SECRET || 'dev-secret-change-me-on-render';
const DATA_DIR = process.env.OUBLIETTE_DATA_DIR || path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

/* ---------------- rarities / dungeons ---------------- */
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
const RARITY_COLORS = ['#a7b0ba', '#4ade80', '#38bdf8', '#c084fc', '#fbbf24', '#fb7185'];
const PACK_PRICE = [50, 120, 300, 750, 1800, 4500];

function designatedRarity(level) {
  if (level <= 2) return 0;
  if (level <= 5) return 1;
  if (level <= 8) return 2;
  if (level <= 11) return 3;
  if (level <= 15) return 4;
  return 5;
}

// name, floor, wall, accent, mob names, boss
const DUNGEON_DEFS = [
  ['Ember Burrow',        '#3a2a22', '#241811', '#f97316', ['Cinderimp', 'Ash Rat', 'Ember Slime'], 'King Cindraxis'],
  ['Mossdeep Hollows',    '#22301f', '#141f12', '#84cc16', ['Mossfang', 'Bog Sprite', 'Root Grub'], 'The Verdant Maw'],
  ['Sunken Crypts',       '#27303a', '#161d24', '#2dd4bf', ['Drowned Wight', 'Crypt Skitter', 'Grave Eel'], 'Sirensong Warden'],
  ['Thornwood Maze',      '#2c2417', '#1a1409', '#a3e635', ['Thornling', 'Briar Wolf', 'Spore Witch'], 'Queen Briarthorn'],
  ['Frostbite Grotto',    '#26343f', '#152027', '#7dd3fc', ['Rime Hound', 'Ice Wisp', 'Frost Goblin'], 'Ymir the Pale'],
  ['Ashen Foundry',       '#33231f', '#1d110d', '#fb923c', ['Slag Golem', 'Forge Imp', 'Cinder Knight'], 'Archsmith Vulkar'],
  ['Umbral Library',      '#2b2438', '#171221', '#a78bfa', ['Bookwyrm', 'Shadow Squire', 'Inkfiend'], 'The Archlector'],
  ['Coral Abyss',         '#17303a', '#0b1b22', '#22d3ee', ['Reef Horror', 'Brine Serpent', 'Coral Crab'], 'Mother of Tides'],
  ['Obsidian Rift',       '#26242e', '#121117', '#818cf8', ['Riftling', 'Shard Golem', 'Void Stalker'], 'General Nyxara'],
  ['Verdant Ruins',       '#24331f', '#121d0e', '#4ade80', ['Ruin Sentinel', 'Vine Horror', 'Mossback Titan'], 'Thalassa the Rooted'],
  ['Stormspire',          '#2a2f45', '#141726', '#60a5fa', ['Storm Hawk', 'Cloud Serpent', 'Tempest Knight'], 'Zephyrion, Stormlord'],
  ['Bloodmoon Fen',       '#38222b', '#1e1016', '#f87171', ['Fen Lurker', 'Moonwolf', 'Blood Leech'], 'Vespera, Fen Queen'],
  ['Crystal Caverns',     '#2b2740', '#16121f', '#e879f9', ['Crystal Scarab', 'Prism Wraith', 'Geode Brute'], 'The Resonant Heart'],
  ['Dread Hollow',        '#2a1f2a', '#150f15', '#f472b6', ['Dread Pupil', 'Gloom Herald', 'Hollow King\u2019s Guard'], 'Hollow King Malachar'],
  ['Solar Forge',         '#3a2f1c', '#211809', '#facc15', ['Sunforge Imp', 'Gilded Golem', 'Flare Phoenix'], 'Aurelion the Dawnforged'],
  ['Void Sanctum',        '#221f33', '#0f0d1a', '#a78bfa', ['Void Acolyte', 'Null Hound', 'Umbral Titan'], 'High Voidcaller Sathis'],
  ['Infernal Crown',      '#3d1f1a', '#200f0b', '#ef4444', ['Infernal Guard', 'Magma Hound', 'Crown Revenant'], 'Emperor Pyraxes'],
  ['Abyssal Throne',      '#1f2a3d', '#0d1420', '#38bdf8', ['Abyss Knight', 'Trench Horror', 'Throne Warden'], 'Lord Abyssion'],
  ['Astral Labyrinth',    '#292447', '#131021', '#c084fc', ['Star Revenant', 'Astral Serpent', 'Cosmos Devourer'], 'The Labyrinth Mind'],
  ['THE OUBLIETTE',       '#2e1a24', '#160a10', '#fb7185', ['Oubliette Keeper', 'Prison Horror', 'The Forgotten'], 'THE JAILER OF ENDINGS'],
];
const DUNGEONS = DUNGEON_DEFS.map((d, i) => {
  const level = i + 1;
  return {
    level, name: d[0], floor: d[1], wall: d[2], accent: d[3],
    mobNames: d[4], bossName: d[5],
    rarity: designatedRarity(level),
    mobCount: Math.min(12 + level, 30),
    width: 2900 + level * 55, height: 1850 + level * 35,
    recLevel: 1 + (level - 1) * 3,
  };
});

/* ------------- dungeon layout generation (deterministic, seeded) -------------
   Every dungeon is a set of interconnected rooms joined by L-corridors
   (spanning tree + loop shortcuts), plus a hidden treasure room off the
   main path. The same layout object drives server collision/pathfinding
   and is sent to clients in the welcome packet for rendering. */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LAYOUT_STYLES = [
  { name: 'maze',     rooms: 13, rw: [300, 440], rh: [260, 380], corr: 92,  loops: 1, props: [2, 0, 4, 3, 5] },
  { name: 'ruins',    rooms: 9,  rw: [460, 680], rh: [360, 520], corr: 124, loops: 3, props: [5, 0, 1, 4, 3] },
  { name: 'crypt',    rooms: 11, rw: [380, 560], rh: [300, 440], corr: 108, loops: 2, props: [2, 4, 3, 0, 1] },
  { name: 'arena',    rooms: 7,  rw: [560, 840], rh: [420, 600], corr: 144, loops: 2, props: [1, 4, 0, 3, 2] },
  { name: 'abyss',    rooms: 10, rw: [400, 600], rh: [320, 480], corr: 100, loops: 4, props: [1, 0, 2, 5, 3] },
];
function genDungeonLayout(level) {
  const d = DUNGEONS[level - 1];
  const W = d.width, H = d.height;
  const rng = mulberry32(level * 9973 + 12345);
  const rr = (a, b) => a + rng() * (b - a);
  const ri = (a, b) => Math.floor(rr(a, b + 1));
  const st = LAYOUT_STYLES[(level - 1) % LAYOUT_STYLES.length];
  const rooms = [], floors = [];
  const finish = (r) => { r.cx = r.x + r.w / 2; r.cy = r.y + r.h / 2; return r; };
  const hits = (r, gap) => rooms.some(o => !(r.x + r.w + gap < o.x || o.x + o.w + gap < r.x || r.y + r.h + gap < o.y || o.y + o.h + gap < r.y));
  const spawnRoom = finish({ x: W / 2 - 340, y: H - 540, w: 680, h: 400, kind: 'spawn' });
  const bossW = st.name === 'arena' ? 1120 : 960;
  const bossRoom = finish({ x: W / 2 - bossW / 2, y: 110, w: bossW, h: 540, kind: 'boss' });
  rooms.push(spawnRoom, bossRoom);
  floors.push({ x: spawnRoom.x, y: spawnRoom.y, w: spawnRoom.w, h: spawnRoom.h });
  floors.push({ x: bossRoom.x, y: bossRoom.y, w: bossRoom.w, h: bossRoom.h });
  let tries = 0;
  while (rooms.length < st.rooms && tries++ < 500) {
    const w = rr(st.rw[0], st.rw[1]), h = rr(st.rh[0], st.rh[1]);
    const r = finish({ x: 90 + rng() * (W - 180 - w), y: 90 + rng() * (H - 180 - h), w, h, kind: 'room' });
    if (hits(r, st.corr + 24)) continue;
    rooms.push(r);
    floors.push({ x: r.x, y: r.y, w: r.w, h: r.h });
  }
  function connect(a, b, width) {
    const x0 = Math.min(a.cx, b.cx), x1 = Math.max(a.cx, b.cx);
    const y0 = Math.min(a.cy, b.cy), y1 = Math.max(a.cy, b.cy);
    floors.push({ x: x0, y: a.cy - width / 2, w: Math.max(width, x1 - x0), h: width });
    floors.push({ x: b.cx - width / 2, y: y0, w: width, h: Math.max(width, y1 - y0) });
    floors.push({ x: b.cx - width / 2, y: a.cy - width / 2, w: width, h: width });
  }
  // spanning tree: every room connects to an earlier room (boss room is last in order
  // of placement but rooms are shuffled so paths vary); spawn connects first.
  const order = rooms.map((_, i) => i).slice(1);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const connected = [rooms[0]];
  for (const idx of order) {
    const room = rooms[idx];
    // prefer the nearest of two random already-connected rooms: sensible, navigable paths
    const cands = [connected[Math.floor(rng() * connected.length)], connected[Math.floor(rng() * connected.length)]];
    cands.sort((p, q) => Math.hypot(p.cx - room.cx, p.cy - room.cy) - Math.hypot(q.cx - room.cx, q.cy - room.cy));
    connect(cands[0], room, st.corr);
    connected.push(room);
  }
  for (let k = 0; k < st.loops; k++) {
    const a = rooms[ri(0, rooms.length - 1)], b = rooms[ri(0, rooms.length - 1)];
    if (a !== b) connect(a, b, st.corr);
  }
  // hidden treasure room: small, single narrow entrance off the nearest room
  let treasure = null;
  for (let t = 0; t < 240 && !treasure; t++) {
    const w = 330, h = 280;
    const r = finish({ x: 90 + rng() * (W - 180 - w), y: 90 + rng() * (H - 180 - h), w, h, kind: 'treasure' });
    if (hits(r, 60)) continue;
    treasure = r;
  }
  if (!treasure) { // fallback: farthest regular room holds the chest instead
    let bestR = rooms[2], bestD = -1;
    for (const r of rooms) { const dd = Math.hypot(r.cx - spawnRoom.cx, r.cy - spawnRoom.cy); if (r.kind === 'room' && dd > bestD) { bestD = dd; bestR = r; } }
    treasure = bestR;
  } else {
    rooms.push(treasure);
    floors.push({ x: treasure.x, y: treasure.y, w: treasure.w, h: treasure.h });
    let near = rooms[0], nd = 1e18;
    for (const r of rooms) { if (r === treasure) continue; const dd = Math.hypot(r.cx - treasure.cx, r.cy - treasure.cy); if (dd < nd) { nd = dd; near = r; } }
    connect(near, treasure, 68);
  }
  // props: torches on north walls, pillars in corners, scattered theme props
  const props = [];
  for (const r of rooms) {
    props.push({ x: r.x + 44, y: r.y + 40, kind: 3, s: 1 });
    props.push({ x: r.x + r.w - 44, y: r.y + 40, kind: 3, s: 1 });
    if (rng() < 0.65) {
      props.push({ x: r.x + 52, y: r.y + r.h - 52, kind: 4, s: 1 });
      props.push({ x: r.x + r.w - 52, y: r.y + r.h - 52, kind: 4, s: 1 });
    }
    const n = ri(2, 4);
    for (let i = 0; i < n; i++) {
      props.push({
        x: r.x + 70 + rng() * Math.max(10, r.w - 140),
        y: r.y + 70 + rng() * Math.max(10, r.h - 140),
        kind: st.props[ri(0, st.props.length - 1)], s: 0.7 + rng() * 0.7,
      });
    }
  }
  // mob spawn points: 3 per regular room
  const mobSpawns = [];
  for (const r of rooms) {
    if (r.kind === 'spawn' || r.kind === 'boss') continue;
    for (let i = 0; i < 3; i++) {
      mobSpawns.push({ x: r.x + 80 + rng() * Math.max(10, r.w - 160), y: r.y + 80 + rng() * Math.max(10, r.h - 160) });
    }
  }
  return {
    style: st.name, width: W, height: H,
    rooms: rooms.map(r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), cx: Math.round(r.cx), cy: Math.round(r.cy), kind: r.kind })),
    floors: floors.map(f => ({ x: Math.round(f.x), y: Math.round(f.y), w: Math.round(f.w), h: Math.round(f.h) })),
    props: props.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), kind: p.kind, s: Math.round(p.s * 100) / 100 })),
    mobSpawns: mobSpawns.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    spawn: { x: Math.round(spawnRoom.cx), y: Math.round(spawnRoom.y + spawnRoom.h - 110) },
    boss: { x: Math.round(bossRoom.cx), y: Math.round(bossRoom.cy) },
    bossRoom: { x: Math.round(bossRoom.x), y: Math.round(bossRoom.y), w: Math.round(bossRoom.w), h: Math.round(bossRoom.h) },
    vault: { x: Math.round(bossRoom.x + bossRoom.w - 120), y: Math.round(bossRoom.y + 105) },
    chest: { x: Math.round(treasure.cx), y: Math.round(treasure.cy) },
  };
}
const DUNGEON_LAYOUTS = DUNGEONS.map(d => genDungeonLayout(d.level));

/* ---------------- small utils ---------------- */
const uid = () => crypto.randomBytes(8).toString('hex');
const rnd = (a, b) => a + Math.random() * (b - a);
const irnd = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* ---------------- user store: Postgres (Render) or local JSON ---------------- */
let pgPool = null;
let usePg = false;
const memUsers = new Map(); // username -> {username, salt, passHash, save}
let memAuctions = [];

function loadFileStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      for (const [k, v] of Object.entries(raw.users || {})) memUsers.set(k, v);
      memAuctions = raw.auctions || [];
      console.log(`[store] loaded ${memUsers.size} users from local file`);
    }
  } catch (e) { console.warn('[store] file load failed:', e.message); }
}
let saveTimer = null;
function persistFileStore() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const users = {}; for (const [k, v] of memUsers) users[k] = v;
      fs.writeFileSync(STORE_FILE, JSON.stringify({ users, auctions: memAuctions }, null, 1));
    } catch (e) { console.warn('[store] persist failed:', e.message); }
  }, 300);
}

async function initStore() {
  if (process.env.DATABASE_URL) {
    try {
      const { Pool } = require('pg');
      pgPool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
      });
      await pgPool.query('SELECT 1');
      await pgPool.query(`CREATE TABLE IF NOT EXISTS users(
        username TEXT PRIMARY KEY, salt TEXT NOT NULL, pass_hash TEXT NOT NULL,
        save JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ DEFAULT now())`);
      await pgPool.query(`CREATE TABLE IF NOT EXISTS auctions(
        id TEXT PRIMARY KEY, seller TEXT NOT NULL, seller_name TEXT NOT NULL,
        item JSONB NOT NULL, price INT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
      usePg = true;
      const { rows } = await pgPool.query('SELECT id, seller, seller_name, item, price FROM auctions ORDER BY created_at ASC');
      memAuctions = rows.map(r => ({ id: r.id, seller: r.seller, sellerName: r.seller_name, item: r.item, price: r.price }));
      console.log(`[store] connected to Postgres (${memAuctions.length} auctions loaded)`);
      return;
    } catch (e) {
      console.warn('[store] Postgres unavailable, falling back to local file store:', e.message);
      pgPool = null; usePg = false;
    }
  }
  loadFileStore();
}

async function dbGetUser(username) {
  if (usePg) {
    const { rows } = await pgPool.query('SELECT username, salt, pass_hash, save FROM users WHERE username=$1', [username]);
    if (!rows[0]) return null;
    rows[0].save = normalizeSave(rows[0].save);
    return { username: rows[0].username, salt: rows[0].salt, passHash: rows[0].pass_hash, save: rows[0].save };
  }
  const rec = memUsers.get(username) || null;
  if (rec) rec.save = normalizeSave(rec.save);
  return rec;
}
async function dbPutUser(rec) {
  if (usePg) {
    await pgPool.query(
      'INSERT INTO users(username,salt,pass_hash,save) VALUES($1,$2,$3,$4) ON CONFLICT(username) DO UPDATE SET salt=EXCLUDED.salt, pass_hash=EXCLUDED.pass_hash, save=EXCLUDED.save, updated_at=now()',
      [rec.username, rec.salt, rec.passHash, JSON.stringify(rec.save)]);
  } else {
    memUsers.set(rec.username, rec);
    persistFileStore();
  }
}
async function dbSaveAuctions() {
  if (usePg) {
    await pgPool.query('DELETE FROM auctions');
    for (const a of memAuctions) {
      await pgPool.query('INSERT INTO auctions(id,seller,seller_name,item,price) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',
        [a.id, a.seller, a.sellerName, JSON.stringify(a.item), a.price]);
    }
  } else persistFileStore();
}

/* ---------------- auth ---------------- */
function hashPass(pass, salt) {
  return crypto.scryptSync(pass, salt, 64).toString('hex');
}
function signToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, t: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).u; } catch { return null; }
}

/* ---------------- items ---------------- */
const ITEM_TYPES = [
  { slot: 'weapon', cat: 'Weapon', bases: ['Short Sword', 'Longbow', 'Apprentice Staff', 'Twin Daggers', 'Battle Axe', 'War Hammer', 'Shadow Blade', 'Rune Scepter', 'Storm Lance', 'Soulreaper Scythe'], w: 42 },
  { slot: 'armor', cat: 'Armor', bases: ['Cloth Hood', 'Leather Vest', 'Iron Helm', 'Tower Shield', 'Knight\u2019s Plate', 'Runed Cuirass', 'Dragonweave Garb', 'Void Plate'], w: 38 },
  { slot: 'accessory', cat: 'Accessory', bases: ['Pebble Ring', 'Swift Amulet', 'Ember Charm', 'Frost Pendant', 'Void Idol', 'Crown Shard', 'Heart of the Deep'], w: 20 },
];
const PREFIXES = [
  ['Worn', 'Sturdy', 'Plain', 'Cracked'],
  ['Fine', 'Keen', 'Lucky', 'Tempered'],
  ['Gleaming', 'Runic', 'Frostforged', 'Thornbound'],
  ['Voidtouched', 'Stormforged', 'Soulbound', 'Umbral'],
  ['Sunforged', 'Dragonlord', 'Starforged', 'Kingsguard'],
  ['Godslayer', 'World-Eater', 'Prismatic', 'Dream-Eater'],
];
function makeItem(rarityIdx, originLevel) {
  let total = ITEM_TYPES.reduce((s, t) => s + t.w, 0), roll = Math.random() * total, type = ITEM_TYPES[0];
  for (const t of ITEM_TYPES) { roll -= t.w; if (roll <= 0) { type = t; break; } }
  const base = pick(type.bases);
  const name = pick(PREFIXES[rarityIdx]) + ' ' + base;
  const power = Math.round((3 + rarityIdx * 7 + originLevel * 1.4 + rnd(0, 8)) * (type.slot === 'armor' ? 0.85 : 1));
  const kind = (type.slot === 'weapon') ? irnd(0, 3) : (type.slot === 'armor' ? irnd(0, 2) : irnd(0, 1));
  return {
    id: uid(), name, cat: type.cat, slot: type.slot, kind,
    rarity: rarityIdx, rarityName: RARITIES[rarityIdx], color: RARITY_COLORS[rarityIdx],
    power, origin: originLevel,
    value: Math.round(20 + power * (rarityIdx + 1) * 3.2),
  };
}
function makeItemForSlot(slot, rarityIdx, originLevel) {
  for (let i = 0; i < 24; i++) {
    const it = makeItem(rarityIdx, originLevel);
    if (it.slot === slot) return it;
  }
  const it = makeItem(rarityIdx, originLevel);
  it.slot = slot; it.cat = slot === 'weapon' ? 'Weapon' : slot === 'armor' ? 'Armor' : 'Accessory';
  it.kind = slot === 'accessory' ? (it.kind % 2) : (slot === 'armor' ? (it.kind % 3) : (it.kind % 4));
  return it;
}
/* ------------- Song Coins, dungeon unlocks, potion stacks, hotbar -------------
   Song Coins are the progression currency: killing mobs/bosses earns them
   (harder dungeons pay far more), and the Key Forge spends them together
   with the previous dungeon's Boss Key to permanently unlock the next one. */
function songCostForUnlock(fromLevel) { return 40 + fromLevel * 30; }
function mobSongCoins(level, isBoss) { return isBoss ? 30 + level * 22 : 2 + level + irnd(0, 2); }
function syncPotions(save) { save.potions = (save.potionStacks || []).reduce((s, x) => s + (x ? x.count : 0), 0); }
function clearHotbarRefs(save, kind, refId) {
  if (!Array.isArray(save.hotbar)) return;
  save.hotbar = save.hotbar.map(r => (r && r.kind === kind && (r.itemId === refId || r.packId === refId || r.stackId === refId)) ? null : r);
}
function addPotions(save, n) {
  if (!Array.isArray(save.potionStacks)) save.potionStacks = [];
  let left = Math.max(0, Math.floor(n) || 0);
  for (const s of save.potionStacks) {
    if (left <= 0) break;
    const add = Math.min(64 - s.count, left);
    if (add > 0) { s.count += add; left -= add; }
  }
  while (left > 0) { const c = Math.min(64, left); save.potionStacks.push({ id: uid(), count: c }); left -= c; }
  syncPotions(save);
}
function consumePotion(save, stackId) {
  if (!Array.isArray(save.potionStacks) || !save.potionStacks.length) return false;
  let st = stackId ? save.potionStacks.find(s => s.id === stackId) : null;
  if (!st || st.count <= 0) st = save.potionStacks.find(s => s.count > 0);
  if (!st) return false;
  st.count--;
  if (st.count <= 0) {
    save.potionStacks = save.potionStacks.filter(s => s.id !== st.id);
    clearHotbarRefs(save, 'potion', st.id);
  }
  syncPotions(save);
  return true;
}
/* Bring any save (new or legacy) up to the current schema. Idempotent and
   run on every load, so old accounts migrate transparently: legacy potion
   counts become stacks, a default hotbar is laid out, Song Coins start at
   0, and dungeon unlocks are derived (Dungeon 1 always open; any Boss Key
   already owned implies the next dungeon was already reachable). */
function normalizeSave(save) {
  if (!save || typeof save !== 'object') return save;
  if (typeof save.songCoins !== 'number' || !(save.songCoins >= 0)) save.songCoins = 0;
  save.songCoins = Math.floor(save.songCoins);
  if (!Array.isArray(save.inventory)) save.inventory = [];
  if (!Array.isArray(save.packs)) save.packs = [];
  if (!save.keys || typeof save.keys !== 'object') save.keys = {};
  if (!save.equipped || typeof save.equipped !== 'object') save.equipped = { weapon: null, armor: null, accessory: null };
  if (!Array.isArray(save.unlockedDungeons) || !save.unlockedDungeons.length) {
    const u = new Set([1]);
    for (let l = 1; l < 20; l++) if ((save.keys[String(l)] || 0) > 0) u.add(l + 1);
    save.unlockedDungeons = [...u].sort((a, b) => a - b);
  } else {
    save.unlockedDungeons = [...new Set(save.unlockedDungeons.filter(l => Number.isInteger(l) && l >= 1 && l <= 20))].sort((a, b) => a - b);
    if (!save.unlockedDungeons.includes(1)) save.unlockedDungeons.unshift(1);
  }
  if (!save.chestsOpened || typeof save.chestsOpened !== 'object') save.chestsOpened = {};
  if (!Array.isArray(save.potionStacks)) {
    let n = Math.max(0, Math.floor(Number(save.potions) || 0));
    save.potionStacks = [];
    while (n > 0) { const c = Math.min(64, n); save.potionStacks.push({ id: uid(), count: c }); n -= c; }
  }
  save.potionStacks = save.potionStacks.filter(s => s && Number(s.count) > 0);
  for (const s of save.potionStacks) { s.count = Math.min(64, Math.max(1, Math.floor(Number(s.count) || 1))); if (!s.id) s.id = uid(); }
  syncPotions(save);
  if (!Array.isArray(save.hotbar)) save.hotbar = Array(9).fill(null);
  save.hotbar = save.hotbar.slice(0, 9);
  while (save.hotbar.length < 9) save.hotbar.push(null);
  const itemIds = new Set(save.inventory.map(i => i.id));
  const packIds = new Set(save.packs.map(p => p.id));
  const stackIds = new Set(save.potionStacks.map(s => s.id));
  save.hotbar = save.hotbar.map(ref => {
    if (!ref || typeof ref !== 'object') return null;
    if (ref.kind === 'item') return itemIds.has(ref.itemId) ? { kind: 'item', itemId: ref.itemId } : null;
    if (ref.kind === 'pack') return packIds.has(ref.packId) ? { kind: 'pack', packId: ref.packId } : null;
    if (ref.kind === 'potion') return stackIds.has(ref.stackId) ? { kind: 'potion', stackId: ref.stackId } : null;
    return null;
  });
  if (!save.hotbar[0] && save.potionStacks.length) save.hotbar[0] = { kind: 'potion', stackId: save.potionStacks[0].id };
  const wId = save.equipped && save.equipped.weapon;
  if (wId && itemIds.has(wId) && !save.hotbar[1]) save.hotbar[1] = { kind: 'item', itemId: wId };
  return save;
}
function starterSave() {
  const sword = makeItemForSlot('weapon', 0, 1); sword.name = 'Brave Recruit\u2019s Sword'; sword.power = 6; sword.kind = 0;
  const hood = makeItemForSlot('armor', 0, 1); hood.name = 'Lobby Hood'; hood.power = 3; hood.kind = 0;
  return normalizeSave({
    gold: 200, xp: 0, level: 1, potions: 3, songCoins: 0, kills: 0, bossKills: 0, openedPacks: 0,
    inventory: [sword, hood],
    equipped: { weapon: sword.id, armor: hood.id, accessory: null },
    packs: [
      { id: uid(), rarity: 0, boss: false, dungeon: 1 },
      { id: uid(), rarity: 1, boss: false, dungeon: 3 },
    ],
    keys: {}, // dungeonLevel(string) -> count of Boss Keys earned from that boss
    unlockedDungeons: [1],
    chestsOpened: {},
  });
}
function equippedItem(save, slot) {
  const id = save.equipped && save.equipped[slot];
  return save.inventory.find(i => i.id === id) || null;
}
function deriveStats(save) {
  const w = equippedItem(save, 'weapon'), a = equippedItem(save, 'armor'), ac = equippedItem(save, 'accessory');
  const atk = 12 + save.level * 2 + (w ? w.power : 0) + (ac ? Math.round(ac.power * 0.5) : 0);
  const def = (a ? a.power * 0.55 : 0) + (ac ? ac.power * 0.2 : 0);
  const maxHp = Math.round(100 + save.level * 14 + (a ? a.power * 2.2 : 0) + (ac ? ac.power * 1.5 : 0));
  return { atk, def, maxHp };
}

/* ---------------- world state ---------------- */
/* The grand lobby is a large scrolling town (3400x2200, sent to clients in
   the welcome packet so rendering/collision can never disagree with the
   server). Districts: dungeon-portal boulevard along the north edge,
   market + auctions west, Key Forge + minigames east, pack shrine and the
   fountain plaza in the middle, spawn plaza in the south. */
const LOBBY = { width: 3400, height: 2200 };
const LOBBY_SPAWN = { x: 1700, y: 1850 };
const LOBBY_FOUNTAIN = { x: 1700, y: 1250 };
const FORGE_POS = { x: 2880, y: 1020 };
const LOBBY_STANDS = {
  market:   { x: 520,  y: 1050, label: 'MARKET',      icon: '\u{1F3EA}', color: '#fb923c' },
  auctions: { x: 520,  y: 1580, label: 'AUCTIONS',    icon: '\u2696', color: '#facc15' },
  forge:    { x: FORGE_POS.x, y: FORGE_POS.y, label: 'KEY FORGE', icon: '\u{1F528}', color: '#fb7185' },
  games:    { x: 2880, y: 1580, label: 'MINIGAMES',   icon: '\u{1F3B2}', color: '#e879f9' },
  packs:    { x: 1700, y: 820,  label: 'PACK SHRINE', icon: '\u{1F381}', color: '#a78bfa' },
};
function lobbyPortalPos(level) {
  const col = (level - 1) % 10, row = Math.floor((level - 1) / 10);
  return { x: 460 + col * 275, y: row === 0 ? 300 : 545 };
}
// buildings / fountain footprints that block movement (drawn by the client)
const LOBBY_BLOCKERS = [
  { x: 370, y: 880, w: 300, h: 105, label: 'MARKET HALL', color: '#fb923c' },
  { x: 370, y: 1410, w: 300, h: 105, label: 'AUCTION HOUSE', color: '#facc15' },
  { x: 2730, y: 850, w: 300, h: 105, label: 'THE KEY FORGE', color: '#fb7185' },
  { x: 2730, y: 1410, w: 300, h: 105, label: 'GAME PARLOUR', color: '#e879f9' },
  { x: 1550, y: 720, w: 300, h: 95, label: 'PACK SHRINE', color: '#a78bfa' },
  { x: 1608, y: 1196, w: 184, h: 108, label: 'FOUNTAIN', color: '#38bdf8' },
  { x: 180, y: 1960, w: 260, h: 120, label: 'INN', color: '#84cc16' },
  { x: 2960, y: 1960, w: 260, h: 120, label: 'STABLES', color: '#a78bfa' },
  { x: 180, y: 180, w: 260, h: 100, label: 'WATCHTOWER', color: '#94a3b8' },
  { x: 2960, y: 180, w: 260, h: 100, label: 'BELL TOWER', color: '#94a3b8' },
];
function lobbyLayout() {
  return {
    width: LOBBY.width, height: LOBBY.height,
    spawn: LOBBY_SPAWN, fountain: LOBBY_FOUNTAIN, forge: FORGE_POS,
    stands: LOBBY_STANDS, blockers: LOBBY_BLOCKERS,
    portals: DUNGEONS.map(d => ({ level: d.level, ...lobbyPortalPos(d.level) })),
  };
}
const LOBBY_WANDER_SPOTS = [
  { x: 520, y: 1220 }, { x: 520, y: 1750 }, { x: 2880, y: 1220 }, { x: 2880, y: 1750 },
  { x: 1700, y: 980 }, { x: 1700, y: 1520 }, { x: 1700, y: 1850 },
  { x: 900, y: 430 }, { x: 1700, y: 700 }, { x: 2500, y: 430 },
  { x: 1200, y: 1250 }, { x: 2200, y: 1250 },
];
const BOT_NAMES = ['VexMarlowe', 'PippaQuill', 'DornHalfling', 'MistralNine', 'KaelThorn', 'JunoFable', 'OstroFen', 'PetraLoam', 'RivenCross', 'Silas crow'.replace(' ', ''), 'TamsinRook', 'UlaNight', 'WrenAshford', 'YaraStone', 'BramCinder', 'CleoVane', 'DmitriFrost', 'EskaRowan', 'FennicLow', 'GaiaThorn', 'HectorVale', 'IlsaMoon', 'JasperKite', 'KiraPell', 'LorcanDusk', 'MiraSolace', 'NilsThatcher', 'OdessaRune', 'PerrinAsh', 'QuinnVale', 'RosalindPike', 'StellanRye', 'TovaLin', 'UlricBane', 'VesnaHart', 'WaldoFen', 'XeniaMoss', 'YorickPell', 'ZaraQuist', 'AlderFinch', 'BlytheHolt', 'CaspianReed', 'DeliaVoss', 'EmrysThorne', 'FreyaLund', 'GideonMarr', 'HildaCrane', 'IvorFenwick', 'JettaRune', 'KorinAsh', 'LysaThorne'];
const BOT_COLORS = ['#f97316', '#84cc16', '#2dd4bf', '#a78bfa', '#f472b6', '#facc15', '#38bdf8', '#fb7185', '#4ade80', '#e879f9'];

const players = new Map();       // id -> entity (bots + connected humans)
const dungeonMobs = new Map();   // level -> [mob]
let nextEntId = 1;

function skinTone(seed) { return ['#f2c99a', '#e8b07d', '#c68642', '#8d5524', '#ffdbac'][seed % 5]; }

function makeMob(level, isBoss, id, homePoint) {
  const d = DUNGEONS[level - 1];
  const layout = DUNGEON_LAYOUTS[level - 1];
  const hpBase = Math.round((isBoss ? 520 : 70) * (1 + (level - 1) * 0.55));
  const isB = !!isBoss;
  let hx, hy;
  if (isB) { hx = layout.boss.x; hy = layout.boss.y; }
  else if (homePoint) { hx = homePoint.x; hy = homePoint.y; }
  else {
    const sp = pick(layout.mobSpawns.length ? layout.mobSpawns : [layout.spawn]);
    hx = sp.x + rnd(-36, 36); hy = sp.y + rnd(-36, 36);
  }
  return {
    id: id || uid(), level, name: isB ? d.bossName : pick(d.mobNames),
    isBoss: isB, kind: irnd(0, 4),
    x: hx, y: hy, homeX: hx, homeY: hy,
    hp: hpBase + irnd(0, Math.round(hpBase * 0.3)), maxHp: hpBase,
    dmg: Math.round((isB ? 26 : 8) * (1 + (level - 1) * 0.38)),
    speed: isB ? 62 : rnd(55, 95) + level * 1.5,
    gold: Math.round((isB ? 220 : 14) * (1 + (level - 1) * 0.5)),
    xp: Math.round((isB ? 160 : 14) * (1 + (level - 1) * 0.55)),
    songCoins: mobSongCoins(level, isB),
    size: isB ? 46 : rnd(20, 30),
    atkCd: 0, respawnAt: 0, flash: 0, seed: Math.random() * 1000,
  };
}
function initDungeonMobs(level) {
  const d = DUNGEONS[level - 1];
  const list = [makeMob(level, true)];
  for (let i = 0; i < d.mobCount; i++) list.push(makeMob(level, false));
  dungeonMobs.set(level, list);
}
for (let l = 1; l <= 20; l++) initDungeonMobs(l);

function makeBot(i) {
  const name = BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? '_' + Math.floor(i / BOT_NAMES.length) : '');
  const lvl = irnd(1, 58);
  const color = BOT_COLORS[i % BOT_COLORS.length];
  const fakeSave = starterSave();
  fakeSave.level = lvl;
  fakeSave.inventory = [makeItemForSlot('weapon', irnd(0, 5), irnd(1, 20)), makeItemForSlot('armor', irnd(0, 4), irnd(1, 20))];
  fakeSave.equipped = { weapon: fakeSave.inventory[0].id, armor: fakeSave.inventory[1].id, accessory: null };
  const st = deriveStats(fakeSave);
  return {
    id: 'bot' + i, entId: nextEntId++, name, isBot: true, username: null, save: fakeSave,
    x: rnd(200, LOBBY.width - 200), y: rnd(200, LOBBY.height - 200),
    vx: 0, vy: 0, zone: 'lobby', dungeonLevel: 0,
    hp: st.maxHp, atk: Math.round(st.atk * 0.55), def: st.def * 0.6, maxHp: st.maxHp,
    color, skin: skinTone(i), aimAngle: rnd(0, Math.PI * 2), facing: 1,
    moveTarget: null, atkCd: 0, lastHurt: 0, wanderT: rnd(0, 3),
    gold: irnd(100, 9000), level: lvl, speed: rnd(150, 205),
    lastWalk: Date.now(), itemSeed: i,
  };
}
const bots = [];
for (let i = 0; i < 50; i++) bots.push(makeBot(i));
for (const b of bots) players.set(b.id, b);

// Spread bots: guarantee >=2 per dungeon, rest in lobby
function assignBotZones() {
  const shuffled = [...bots];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  let idx = 0;
  for (let lvl = 1; lvl <= 20 && idx < shuffled.length; lvl++) {
    for (let k = 0; k < 2 && idx < shuffled.length; k++) {
      const b = shuffled[idx++];
      const sp = DUNGEON_LAYOUTS[lvl - 1].spawn;
      b.zone = 'dungeon'; b.dungeonLevel = lvl;
      b.x = sp.x + rnd(-160, 160); b.y = sp.y + rnd(-60, 60);
    }
  }
  // remaining 10 bots stay in the lobby
}
assignBotZones();
function botsInDungeon(level) { return bots.filter(b => b.zone === 'dungeon' && b.dungeonLevel === level).length; }
function placeBotInDungeon(b, lvl) {
  const sp = DUNGEON_LAYOUTS[lvl - 1].spawn;
  b.zone = 'dungeon'; b.dungeonLevel = lvl;
  b.x = sp.x + rnd(-220, 220); b.y = sp.y + rnd(-80, 40);
  b.hp = b.maxHp; b.moveTarget = null; b.wanderT = 0; b._path = null;
}
function placeBotInLobby(b) {
  b.zone = 'lobby'; b.dungeonLevel = 0;
  const spot = pick(LOBBY_WANDER_SPOTS);
  b.x = spot.x + rnd(-160, 160); b.y = spot.y + rnd(-90, 90);
  b.moveTarget = null; b.wanderT = 0; b._path = null;
}
function ensureBotsPerDungeon() {
  for (let lvl = 1; lvl <= 20; lvl++) {
    while (botsInDungeon(lvl) < 2) {
      const cand = bots.find(b => b.zone === 'lobby');
      const donor = !cand && bots.filter(b => b.zone === 'dungeon').sort((a, b2) => botsInDungeon(b2.dungeonLevel) - botsInDungeon(a.dungeonLevel))[0];
      const pickBot = cand || (donor && botsInDungeon(donor.dungeonLevel) > 2 ? donor : null);
      if (!pickBot) return;
      placeBotInDungeon(pickBot, lvl);
    }
  }
}
// Periodically swap a lobby bot with a dungeon bot — counts per dungeon never change.
let swapTimer = 0;
function rotateBots(now) {
  if (now < swapTimer) return;
  swapTimer = now + rnd(25000, 45000);
  const lobbyBot = pick(bots.filter(b => b.zone === 'lobby'));
  const dungeonBot = pick(bots.filter(b => b.zone === 'dungeon'));
  if (!lobbyBot || !dungeonBot) return;
  const lvl = dungeonBot.dungeonLevel;
  placeBotInDungeon(lobbyBot, lvl);
  placeBotInLobby(dungeonBot);
}

/* ---------------- market stock (server-side) ---------------- */
const marketStock = [];
let stockSeq = 1;
function newStockEntry(preferKind) {
  // NOTE: Boss Keys and Song Coins are deliberately NOT sold here — they
  // are earned from bosses/quests and spent at the Key Forge, so dungeon
  // progression can never be bought past.
  const kinds = preferKind ? [preferKind === 'key' ? 'item' : preferKind] : ['item', 'item', 'item', 'pack', 'pack', 'potion'];
  const kind = pick(kinds);
  const id = 'stock' + (stockSeq++);
  if (kind === 'item') {
    const r = Math.random() < 0.55 ? irnd(0, 2) : (Math.random() < 0.75 ? irnd(2, 3) : irnd(3, 5));
    const item = makeItem(r, irnd(1, 20));
    return { id, kind, item, price: Math.round(item.value * 1.15) };
  }
  if (kind === 'pack') {
    const rarity = irnd(0, 4);
    return { id, kind, rarity, price: PACK_PRICE[rarity], name: RARITIES[rarity] + ' Pack' };
  }
  if (kind === 'potion') return { id, kind, price: 30, name: 'Lesser Healing Potion' };
  const lvl = irnd(1, 20);
  return { id, kind, dungeonLevel: lvl, price: 350 + lvl * 90, name: 'Boss Key — Dungeon ' + lvl };
}
// guaranteed initial mix so every session has potions/packs/keys on the shelf
{
  const kinds = ['item', 'item', 'item', 'item', 'item', 'pack', 'pack', 'pack', 'potion', 'potion', 'item', 'pack'];
  for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  for (const k of kinds) marketStock.push(newStockEntry(k));
}

/* ---------------- auctions ---------------- */
function seedAuctions() {
  if (memAuctions.length >= 6) return;
  const sellers = bots.slice(0, 10);
  for (let i = 0; i < 8; i++) {
    const item = makeItem(irnd(0, 4), irnd(1, 18));
    memAuctions.push({ id: uid(), seller: 'bot', sellerName: sellers[i].name, item, price: Math.round(item.value * rnd(0.8, 1.3)) });
  }
}
seedAuctions();

/* ---------------- helpers for saves ---------------- */
const pendingSaves = new Map();
function persistSave(username) {
  if (!username) return;
  clearTimeout(pendingSaves.get(username));
  const t = setTimeout(async () => {
    pendingSaves.delete(username);
    const rec = await dbGetUser(username);
    if (!rec) return;
    const live = [...players.values()].find(p => !p.isBot && p.username === username);
    if (live) rec.save = live.save;
    await dbPutUser(rec);
  }, 400);
  pendingSaves.set(username, t);
}
function creditGold(username, amt) {
  const live = [...players.values()].find(p => !p.isBot && p.username === username);
  if (live) { live.save.gold += amt; sendSaveSync(live); persistSave(username); return true; }
  return false; // offline credit handled by caller via DB if needed
}

/* ---------------- express app ---------------- */
const app = express();
// CORS: the static frontend may be hosted separately (GitHub Pages) while this
// API/WebSocket server runs on Render. Credential-less JSON API + token auth,
// so a wildcard origin is safe here.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'oubliette-io', store: usePg ? 'postgres' : 'local-file' }));

app.get('/api/stats', (req, res) => {
  const perDungeon = {};
  for (let l = 1; l <= 20; l++) perDungeon[l] = botsInDungeon(l) + [...players.values()].filter(p => !p.isBot && p.zone === 'dungeon' && p.dungeonLevel === l).length;
  res.json({
    online: [...players.values()].filter(p => !p.isBot).length,
    bots: bots.length, perDungeon,
    lobbyBots: bots.filter(b => b.zone === 'lobby').length,
    auctions: memAuctions.length, store: usePg ? 'postgres' : 'local-file',
    dungeons: DUNGEONS.map(d => ({
      level: d.level, name: d.name, rarity: d.rarity, rarityName: RARITIES[d.rarity], boss: d.bossName,
      recLevel: d.recLevel, songCost: d.level > 1 ? songCostForUnlock(d.level - 1) : 0,
      style: (DUNGEON_LAYOUTS[d.level - 1] || {}).style || '',
    })),
    lobby: { width: LOBBY.width, height: LOBBY.height },
  });
});

// ---------- auth ----------
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–20 letters, numbers or _. ' });
  if (!password || password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters.' });
  const existing = await dbGetUser(username.toLowerCase());
  // usernames are case-insensitive but keep display name
  if (existing || await dbGetUser(username)) return res.status(409).json({ error: 'That username is already taken.' });
  const salt = crypto.randomBytes(16).toString('hex');
  const rec = { username, salt, passHash: hashPass(password, salt), save: starterSave() };
  await dbPutUser(rec);
  res.json({ token: signToken(username), username, save: rec.save });
});
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Enter a username and password.' });
  let rec = await dbGetUser(username);
  if (!rec) { // case-insensitive fallback for file store
    const all = usePg ? [] : [...memUsers.values()];
    rec = all.find(u => u.username.toLowerCase() === username.toLowerCase()) || null;
  }
  if (!rec) return res.status(401).json({ error: 'No account with that name — sign up first!' });
  const ok = hashPass(password, rec.salt) === rec.passHash;
  if (!ok) return res.status(401).json({ error: 'Wrong password.' });
  res.json({ token: signToken(rec.username), username: rec.username, save: rec.save });
});
function authMw(req, res, next) {
  const u = verifyToken((req.headers.authorization || '').replace('Bearer ', ''));
  if (!u) return res.status(401).json({ error: 'Not logged in.' });
  req.username = u; next();
}
app.get('/api/me', authMw, async (req, res) => {
  const live = [...players.values()].find(p => !p.isBot && p.username === req.username);
  if (live) return res.json({ username: req.username, save: live.save });
  const rec = await dbGetUser(req.username);
  if (!rec) return res.status(404).json({ error: 'User not found.' });
  res.json({ username: rec.username, save: rec.save });
});

// ---------- inventory / packs / market / auctions ----------
async function loadSave(username) {
  const live = [...players.values()].find(p => !p.isBot && p.username === username);
  if (live) return { live, save: live.save };
  const rec = await dbGetUser(username);
  return { live: null, save: rec ? rec.save : null, rec };
}
function saveBack(ctx, username) {
  if (ctx.live) { ctx.live.recalc(); sendSaveSync(ctx.live); persistSave(username); }
}
async function persistCtx(ctx, username) {
  if (ctx.live) { ctx.live.recalc(); sendSaveSync(ctx.live); persistSave(username); }
  else if (ctx.rec) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
}
function forgeStatus(save) {
  return DUNGEONS.slice(0, 19).map(d => {
    const from = d.level, cost = songCostForUnlock(from);
    const unlocked = (save.unlockedDungeons || []).includes(from + 1);
    const haveKey = (save.keys[String(from)] || 0);
    const haveCoins = save.songCoins || 0;
    return {
      fromLevel: from, toLevel: from + 1, fromName: d.name, toName: DUNGEONS[from].name,
      bossName: d.bossName, cost, haveCoins, haveKey, unlocked,
      canForge: !unlocked && haveKey > 0 && haveCoins >= cost,
    };
  });
}

app.post('/api/packs/open', authMw, async (req, res) => {
  const { save } = await loadSave(req.username);
  if (!save) return res.status(404).json({ error: 'No save found.' });
  const idx = save.packs.findIndex(p => p.id === req.body.packId);
  if (idx < 0) return res.status(400).json({ error: 'Pack not found (already opened?).' });
  const pack = save.packs.splice(idx, 1)[0];
  clearHotbarRefs(save, 'pack', pack.id);
  let rarity = pack.rarity;
  if (pack.boss && Math.random() < 0.22) rarity = Math.min(5, rarity + 1); // boss packs can upgrade
  const item = makeItem(rarity, pack.dungeon || 1);
  save.inventory.push(item);
  save.openedPacks = (save.openedPacks || 0) + 1;
  const ctx = await loadSave(req.username); ctx.save = save; saveBack(ctx, req.username);
  if (!ctx.live) { const rec = await dbGetUser(req.username); if (rec) { rec.save = save; await dbPutUser(rec); } }
  res.json({ item, pack, save });
});

app.post('/api/inventory/equip', authMw, async (req, res) => {
  const { itemId } = req.body || {};
  const ctx = await loadSave(req.username);
  const item = ctx.save.inventory.find(i => i.id === itemId);
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  ctx.save.equipped[item.slot] = itemId;
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ save: ctx.save });
});
app.post('/api/inventory/unequip', authMw, async (req, res) => {
  const { slot } = req.body || {};
  if (!['weapon', 'armor', 'accessory'].includes(slot)) return res.status(400).json({ error: 'Invalid slot.' });
  const ctx = await loadSave(req.username);
  if (!ctx.save) return res.status(404).json({ error: 'No save found.' });
  ctx.save.equipped[slot] = null;
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ save: ctx.save });
});
app.post('/api/inventory/sell', authMw, async (req, res) => {
  const { itemId } = req.body || {};
  const ctx = await loadSave(req.username);
  const idx = ctx.save.inventory.findIndex(i => i.id === itemId);
  if (idx < 0) return res.status(404).json({ error: 'Item not found.' });
  const item = ctx.save.inventory[idx];
  if (ctx.save.equipped[item.slot] === itemId) return res.status(400).json({ error: 'Unequip it first (equip something else).' });
  ctx.save.inventory.splice(idx, 1);
  clearHotbarRefs(ctx.save, 'item', itemId);
  const gained = Math.max(5, Math.round(item.value * 0.5));
  ctx.save.gold += gained;
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ gained, save: ctx.save });
});
app.post('/api/potion/use', authMw, async (req, res) => {
  const ctx = await loadSave(req.username);
  if (ctx.save.potions <= 0) return res.status(400).json({ error: 'No potions! Buy one at the Market.' });
  consumePotion(ctx.save);
  if (ctx.live) { ctx.live.hp = Math.min(ctx.live.maxHp, ctx.live.hp + 70); ctx.live.lastHurt = 0; pushEvent(ctx.live.zoneKey(), { kind: 'heal', x: ctx.live.x, y: ctx.live.y, by: ctx.live.name, amount: 70 }); }
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ save: ctx.save });
});

/* ---------- Key Forge: Boss Key + Song Coins -> next dungeon unlock ----------
   Server-side validated, materials consumed exactly once, unlock saved to
   the account permanently. When the player is online they must physically
   stand at the forge in the lobby (party members never inherit unlocks). */
app.get('/api/forge', authMw, async (req, res) => {
  const ctx = await loadSave(req.username);
  if (!ctx.save) return res.status(404).json({ error: 'No save found.' });
  normalizeSave(ctx.save);
  res.json({ forge: forgeStatus(ctx.save), forgePos: FORGE_POS });
});
app.post('/api/forge', authMw, async (req, res) => {
  const from = Math.floor(Number((req.body || {}).fromLevel) || 0);
  if (from < 1 || from > 19) return res.status(400).json({ error: 'Forge recipes run from Dungeon 1 to Dungeon 19.' });
  const ctx = await loadSave(req.username);
  if (!ctx.save) return res.status(404).json({ error: 'No save found.' });
  const save = normalizeSave(ctx.save);
  const to = from + 1;
  if (save.unlockedDungeons.includes(to)) return res.status(400).json({ error: 'Dungeon ' + to + ' is already unlocked for your account.' });
  const keyCount = save.keys[String(from)] || 0;
  if (keyCount <= 0) return res.status(400).json({ error: 'You need the Dungeon ' + from + ' Boss Key. Defeat ' + DUNGEONS[from - 1].bossName + ' — every boss kill guarantees one.' });
  const cost = songCostForUnlock(from);
  if ((save.songCoins || 0) < cost) return res.status(400).json({ error: 'Not enough Song Coins: need ' + cost + ', you have ' + (save.songCoins || 0) + '. Farm mobs and bosses in Dungeon ' + from + '.' });
  if (ctx.live) {
    const p = ctx.live;
    if (p.zone !== 'lobby' || Math.hypot(p.x - FORGE_POS.x, p.y - FORGE_POS.y) > 210) {
      return res.status(400).json({ error: 'Stand at the Key Forge in the east lobby to forge this key.' });
    }
  }
  save.keys[String(from)] = keyCount - 1;
  save.songCoins -= cost;
  save.unlockedDungeons.push(to);
  save.unlockedDungeons.sort((a, b) => a - b);
  await persistCtx(ctx, req.username);
  if (ctx.live) toastTo(ctx.live, '\u{1F510} KEY FORGED! Dungeon ' + to + ' (' + DUNGEONS[to - 1].name + ') is now permanently unlocked!', 'gold');
  res.json({ save, forge: forgeStatus(save), unlockedLevel: to, cost });
});

/* ---------- Minecraft-style hotbar / stack moves (server-validated) ----------
   Areas: 'bag' (index into save.inventory), 'hotbar' (index 0-8 into
   save.hotbar refs), plus drag sources 'potion' (first potion stack) and
   'pack' (a pack by id). Equipment items are unique (never stack, like
   Minecraft tools/armor); potions stack to 64 per stack and can be split. */
app.post('/api/inventory/move', authMw, async (req, res) => {
  const { from, to } = req.body || {};
  const count = Math.floor(Number((req.body || {}).count) || 0) || null;
  if (!from || !to || !['bag', 'hotbar', 'potion', 'pack'].includes(from.area) || !['bag', 'hotbar'].includes(to.area)) {
    return res.status(400).json({ error: 'Move needs a source and a bag/hotbar target.' });
  }
  const ctx = await loadSave(req.username);
  if (!ctx.save) return res.status(404).json({ error: 'No save found.' });
  const save = normalizeSave(ctx.save);
  const err = (m) => res.status(400).json({ error: m });
  let payload = null;
  if (from.area === 'bag') {
    const it = save.inventory[from.index];
    if (!it) return err('That bag slot is empty.');
    payload = { kind: 'item', itemId: it.id };
  } else if (from.area === 'hotbar') {
    if (!Number.isInteger(from.index) || from.index < 0 || from.index > 8) return err('Invalid hotbar slot.');
    const r = save.hotbar[from.index];
    if (!r) return err('That hotbar slot is empty.');
    payload = { ...r };
  } else if (from.area === 'potion') {
    const st = save.potionStacks.find(s => s.count > 0);
    if (!st) return err('You have no potions.');
    payload = { kind: 'potion', stackId: st.id };
  } else if (from.area === 'pack') {
    const pk = save.packs.find(p => p.id === from.packId);
    if (!pk) return err('Pack not found.');
    payload = { kind: 'pack', packId: pk.id };
  }
  if (to.area === 'bag') {
    if (from.area === 'bag') {
      const ti = to.index;
      if (!Number.isInteger(ti) || ti < 0 || ti > save.inventory.length) return err('Invalid bag slot.');
      const [it] = save.inventory.splice(from.index, 1);
      if (ti >= save.inventory.length) save.inventory.push(it);
      else save.inventory.splice(ti, 0, it);
    } else if (from.area === 'hotbar') {
      save.hotbar[from.index] = null; // item/pack/potion returns to bag or resources
      if (payload.kind === 'item' && Number.isInteger(to.index) && save.inventory[to.index]) {
        const dragIdx = save.inventory.findIndex(i => i.id === payload.itemId);
        if (dragIdx >= 0) { const [it] = save.inventory.splice(dragIdx, 1); save.inventory.splice(Math.min(to.index, save.inventory.length), 0, it); }
      }
    } else {
      return err('Drag potions and packs onto a hotbar slot.');
    }
  } else { // to hotbar
    const ti = to.index;
    if (!Number.isInteger(ti) || ti < 0 || ti > 8) return err('Invalid hotbar slot.');
    if (from.area === 'hotbar' && from.index === ti) { /* dropped on itself: no-op */ }
    else if (payload.kind === 'potion') {
      const st = save.potionStacks.find(s => s.id === payload.stackId);
      if (!st) return err('Potion stack not found.');
      const existing = save.hotbar[ti];
      const want = count && count > 0 ? Math.min(count, st.count) : null;
      if (existing && existing.kind === 'potion' && existing.stackId !== st.id) {
        const tgt = save.potionStacks.find(s => s.id === existing.stackId);
        const moveN = want || st.count;
        if (tgt && moveN > 0) {
          const add = Math.min(64 - tgt.count, moveN);
          tgt.count += add; st.count -= add;
          if (st.count <= 0) {
            save.potionStacks = save.potionStacks.filter(s => s.id !== st.id);
            if (from.area === 'hotbar') save.hotbar[from.index] = null;
          }
          syncPotions(save);
        }
      } else if (existing && existing.kind === 'potion' && existing.stackId === st.id) {
        /* same stack: dropping it on itself changes nothing */
      } else if (want && want < st.count) {
        st.count -= want;
        save.potionStacks.push({ id: uid(), count: want });
        save.hotbar[ti] = { kind: 'potion', stackId: save.potionStacks[save.potionStacks.length - 1].id };
        syncPotions(save);
      } else {
        if (from.area === 'hotbar') save.hotbar[from.index] = null;
        save.hotbar[ti] = { kind: 'potion', stackId: st.id };
      }
    } else {
      if (from.area === 'hotbar') save.hotbar[from.index] = save.hotbar[ti] || null; // swap refs
      save.hotbar[ti] = payload.kind === 'item' ? { kind: 'item', itemId: payload.itemId } : { kind: 'pack', packId: payload.packId };
    }
  }
  normalizeSave(save);
  await persistCtx(ctx, req.username);
  res.json({ save });
});

app.post('/api/inventory/useHotbar', authMw, async (req, res) => {
  const slot = Math.floor(Number((req.body || {}).slot) || 0);
  if (slot < 0 || slot > 8) return res.status(400).json({ error: 'Invalid hotbar slot.' });
  const ctx = await loadSave(req.username);
  if (!ctx.save) return res.status(404).json({ error: 'No save found.' });
  const save = normalizeSave(ctx.save);
  const ref = save.hotbar[slot];
  if (!ref) return res.status(400).json({ error: 'Hotbar slot ' + (slot + 1) + ' is empty.' });
  if (ref.kind === 'potion') {
    if (!consumePotion(save, ref.stackId)) return res.status(400).json({ error: 'No potions left in that stack.' });
    if (ctx.live) { ctx.live.hp = Math.min(ctx.live.maxHp, ctx.live.hp + 70); ctx.live.lastHurt = 0; pushEvent(zoneKeyOf(ctx.live), { kind: 'heal', x: ctx.live.x, y: ctx.live.y, by: ctx.live.name, amount: 70 }); }
    await persistCtx(ctx, req.username);
    return res.json({ save, used: 'potion' });
  }
  if (ref.kind === 'item') {
    const item = save.inventory.find(i => i.id === ref.itemId);
    if (!item) return res.status(404).json({ error: 'Item not found (hotbar cleared).' });
    save.equipped[item.slot] = item.id;
    await persistCtx(ctx, req.username);
    return res.json({ save, used: 'item', item });
  }
  if (ref.kind === 'pack') {
    const idx = save.packs.findIndex(p => p.id === ref.packId);
    if (idx < 0) return res.status(404).json({ error: 'Pack not found.' });
    const pack = save.packs.splice(idx, 1)[0];
    clearHotbarRefs(save, 'pack', pack.id);
    let rarity = pack.rarity;
    if (pack.boss && Math.random() < 0.22) rarity = Math.min(5, rarity + 1);
    const item = makeItem(rarity, pack.dungeon || 1);
    save.inventory.push(item);
    save.openedPacks = (save.openedPacks || 0) + 1;
    await persistCtx(ctx, req.username);
    return res.json({ save, used: 'pack', item, pack });
  }
  return res.status(400).json({ error: 'Unknown hotbar item.' });
});

app.get('/api/market', (req, res) => res.json({ stock: marketStock, packPrices: PACK_PRICE, rarities: RARITIES }));
app.post('/api/market/buy', authMw, async (req, res) => {
  const { stockId } = req.body || {};
  const idx = marketStock.findIndex(s => s.id === stockId);
  if (idx < 0) return res.status(404).json({ error: 'That stock sold out.' });
  const entry = marketStock[idx];
  const ctx = await loadSave(req.username);
  if (ctx.save.gold < entry.price) return res.status(400).json({ error: 'Not enough gold (' + entry.price + 'g needed).' });
  ctx.save.gold -= entry.price;
  let result = '';
  if (entry.kind === 'item') { ctx.save.inventory.push({ ...entry.item }); result = entry.item.name; }
  else if (entry.kind === 'pack') { const p = { id: uid(), rarity: entry.rarity, boss: false, dungeon: irnd(1, 20) }; ctx.save.packs.push(p); result = RARITIES[entry.rarity] + ' Pack'; }
  else if (entry.kind === 'potion') { addPotions(ctx.save, 1); result = 'Potion'; }
  // 'key' stock is intentionally never generated any more (see newStockEntry):
  // Boss Keys must be earned from bosses and spent at the Key Forge.
  marketStock[idx] = newStockEntry(entry.kind);
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ bought: result, stock: marketStock, save: ctx.save });
});

app.get('/api/auctions', (req, res) => res.json({ auctions: memAuctions }));
app.post('/api/auctions', authMw, async (req, res) => {
  const { itemId, price } = req.body || {};
  const p = Math.floor(Number(price) || 0);
  if (p < 10 || p > 1000000) return res.status(400).json({ error: 'Price must be 10–1,000,000 gold.' });
  const ctx = await loadSave(req.username);
  const idx = ctx.save.inventory.findIndex(i => i.id === itemId);
  if (idx < 0) return res.status(404).json({ error: 'Item not found.' });
  if (ctx.save.equipped[ctx.save.inventory[idx].slot] === itemId) return res.status(400).json({ error: 'Cannot auction an equipped item. Equip something else first.' });
  const item = ctx.save.inventory.splice(idx, 1)[0];
  clearHotbarRefs(ctx.save, 'item', item.id);
  const listing = { id: uid(), seller: req.username, sellerName: req.username, item, price: p };
  memAuctions.push(listing);
  await dbSaveAuctions();
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ auctions: memAuctions, save: ctx.save });
});
app.post('/api/auctions/buy', authMw, async (req, res) => {
  const { auctionId } = req.body || {};
  const idx = memAuctions.findIndex(a => a.id === auctionId);
  if (idx < 0) return res.status(404).json({ error: 'Listing gone.' });
  const listing = memAuctions[idx];
  if (listing.seller === req.username) return res.status(400).json({ error: 'That\u2019s your own listing — cancel it instead.' });
  const ctx = await loadSave(req.username);
  if (ctx.save.gold < listing.price) return res.status(400).json({ error: 'Not enough gold.' });
  ctx.save.gold -= listing.price;
  ctx.save.inventory.push(listing.item);
  memAuctions.splice(idx, 1);
  await dbSaveAuctions();
  // pay the seller
  if (!creditGold(listing.seller, listing.price)) {
    const srec = await dbGetUser(listing.seller);
    if (srec) { srec.save.gold = (srec.save.gold || 0) + listing.price; await dbPutUser(srec); }
  }
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ auctions: memAuctions, save: ctx.save, item: listing.item });
});
app.post('/api/auctions/cancel', authMw, async (req, res) => {
  const { auctionId } = req.body || {};
  const idx = memAuctions.findIndex(a => a.id === auctionId && a.seller === req.username);
  if (idx < 0) return res.status(404).json({ error: 'Listing not found.' });
  const [listing] = memAuctions.splice(idx, 1);
  await dbSaveAuctions();
  const ctx = await loadSave(req.username);
  ctx.save.inventory.push(listing.item);
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ auctions: memAuctions, save: ctx.save });
});

// ---------- minigames (server-resolved) ----------
const WHEEL = [0, 0.5, 1.5, 0, 3, 0.5, 0, 8, 1.2, 0, 2, 0.5, 0, 4, 0.8, 0, 1.5, 0.3, 0, 12];
app.post('/api/gamble', authMw, async (req, res) => {
  const { game, bet, choice, stopPos } = req.body || {};
  const b = Math.floor(Number(bet) || 0);
  if (b < 5 || b > 5000) return res.status(400).json({ error: 'Bet must be 5–5,000 gold.' });
  const ctx = await loadSave(req.username);
  if (ctx.save.gold < b) return res.status(400).json({ error: 'Not enough gold for that bet.' });
  ctx.save.gold -= b;
  let out = { game, bet: b };
  if (game === 'wheel') {
    const weights = WHEEL.map(m => m === 0 ? 18 : m >= 8 ? 1 : m >= 3 ? 3 : m >= 1.2 ? 6 : 10);
    let tot = weights.reduce((s, w) => s + w, 0), r = Math.random() * tot, seg = 0;
    for (let i = 0; i < WHEEL.length; i++) { r -= weights[i]; if (r <= 0) { seg = i; break; } }
    const mult = WHEEL[seg];
    const payout = Math.floor(b * mult);
    ctx.save.gold += payout;
    out = { ...out, segment: seg, mult, payout, net: payout - b };
  } else if (game === 'dice') {
    const d1 = irnd(1, 6), d2 = irnd(1, 6), sum = d1 + d2;
    let win = false, mult = 0;
    if (choice === 'under' && sum < 7) { win = true; mult = 1.9; }
    if (choice === 'over' && sum > 7) { win = true; mult = 1.9; }
    if (choice === 'seven' && sum === 7) { win = true; mult = 4.5; }
    const payout = win ? Math.floor(b * mult) : 0;
    ctx.save.gold += payout;
    out = { ...out, dice: [d1, d2], sum, choice, win, mult, payout, net: payout - b };
  } else if (game === 'reflex') {
    const pos = clamp(Number(stopPos) || 0, 0, 100);
    let mult = 0, zone = 'Miss';
    if (pos >= 46 && pos <= 54) { mult = 4; zone = 'PERFECT'; }
    else if (pos >= 38 && pos <= 62) { mult = 2; zone = 'Great'; }
    else if (pos >= 30 && pos <= 70) { mult = 1.2; zone = 'Good'; }
    const payout = Math.floor(b * mult);
    ctx.save.gold += payout;
    out = { ...out, pos, zone, mult, payout, net: payout - b };
  } else return res.status(400).json({ error: 'Unknown game.' });
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ ...out, save: ctx.save });
});

app.get('/api/leaderboard', async (req, res) => {
  const rows = [];
  const push = (name, s) => rows.push({ name, level: s.level || 1, gold: s.gold || 0, kills: s.kills || 0, bossKills: s.bossKills || 0 });
  if (usePg) {
    try { const { rows: r } = await pgPool.query('SELECT username, save FROM users'); r.forEach(x => push(x.username, x.save)); } catch {}
  } else for (const u of memUsers.values()) push(u.username, u.save);
  for (const b of bots.slice(0, 12)) push(b.name + ' (bot)', { level: b.level, gold: b.gold, kills: irnd(40, 900), bossKills: irnd(0, 30) });
  rows.sort((a, b2) => (b2.kills + b2.bossKills * 25) - (a.kills + a.bossKills * 25));
  res.json({ leaders: rows.slice(0, 15) });
});

/* ---------------- entities ---------------- */
function zoneKeyOf(p) { return p.zone === 'lobby' ? 'lobby' : 'dungeon' + p.dungeonLevel; }
function addEntityProps(p, isBotFlag) {
  p.recalc = function () {
    if (p.isBot) return;
    const st = deriveStats(p.save);
    p.atk = st.atk; p.def = st.def;
    const wasFull = p.hp >= p.maxHp;
    p.maxHp = st.maxHp;
    if (wasFull || p.hp > p.maxHp) p.hp = p.maxHp;
    p.level = p.save.level;
  };
  return p;
}
for (const b of bots) addEntityProps(b, true);

const zoneEvents = new Map(); // zoneKey -> [events]
function pushEvent(zoneKey, ev) {
  if (!zoneEvents.has(zoneKey)) zoneEvents.set(zoneKey, []);
  zoneEvents.get(zoneKey).push(ev);
}
function toastTo(p, text, kind) {
  if (p && p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify({ type: 'toast', text, kind: kind || 'info' }));
}
function sendSaveSync(p) {
  if (p && p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify({ type: 'saveSync', save: p.save }));
}
function broadcastChat(zoneKey, from, text, color) {
  pushEvent(zoneKey, { kind: 'chatPopup', text });
  const msg = JSON.stringify({ type: 'chat', from, text, color: color || '#fff', zone: zoneKey });
  for (const p of players.values()) {
    if (!p.isBot && zoneKeyOf(p) === zoneKey && p.ws && p.ws.readyState === 1) p.ws.send(msg);
  }
}

/* ---------------- combat ---------------- */
function rollPackRarity(dungeonLevel) {
  const base = designatedRarity(dungeonLevel);
  const r = Math.random();
  const off = r < 0.25 ? -1 : (r < 0.75 ? 0 : 1);
  return clamp(base + off, 0, 5);
}
function damageMob(attacker, mob, zoneKey) {
  const crit = Math.random() < 0.12;
  let dmg = attacker.atk * rnd(0.85, 1.15) * (crit ? 1.8 : 1);
  if (attacker.isBot) dmg *= 0.45; // bots are helpers, not pack thieves
  dmg = Math.max(1, Math.round(dmg));
  mob.hp -= dmg; mob.flash = 1;
  pushEvent(zoneKey, { kind: 'hit', x: mob.x, y: mob.y, dmg, crit, name: mob.name, isBoss: mob.isBoss, by: attacker.name });
  attacker.lastAttackAt = Date.now();
  if (mob.hp <= 0) killMob(attacker, mob, zoneKey);
}
function killMob(killer, mob, zoneKey) {
  mob.respawnAt = Date.now() + (mob.isBoss ? 18000 : 3500);
  mob.hp = 0;
  const lvl = mob.level;
  if (!killer.isBot) {
    const s = killer.save;
    const coins = mob.songCoins || mobSongCoins(lvl, mob.isBoss);
    s.gold += mob.gold; s.xp += mob.xp; s.kills++;
    s.songCoins = (s.songCoins || 0) + coins; // Song Coins: killer only, never duplicated
    // pack drop: designated rarity ±1
    const packRarity = mob.isBoss ? designatedRarity(lvl) : rollPackRarity(lvl);
    const pack = { id: uid(), rarity: packRarity, boss: !!mob.isBoss, dungeon: lvl };
    s.packs.push(pack);
    let extra = '';
    if (mob.isBoss) {
      s.bossKills++;
      // Every boss kill guarantees this dungeon's Boss Key — the first half
      // of the Key Forge recipe for unlocking the next dungeon.
      s.keys[String(lvl)] = (s.keys[String(lvl)] || 0) + 1;
      extra = ' 🔑 Boss Key (Lv ' + lvl + ')!';
      toastTo(killer, '🔑 BOSS KEY for Dungeon ' + lvl + ' earned! Take it + ' + songCostForUnlock(lvl) + ' 🎶 Song Coins to the Key Forge (east lobby) to unlock Dungeon ' + (lvl + 1) + '.', 'gold');
    }
    pushEvent(zoneKey, { kind: 'kill', x: mob.x, y: mob.y, name: mob.name, isBoss: mob.isBoss, by: killer.name, packRarity, gold: mob.gold, songCoins: coins });
    toastTo(killer, (mob.isBoss ? '👑 BOSS SLAIN: ' : '☠ ') + mob.name + ' +' + mob.gold + 'g · +' + coins + ' 🎶 · got a ' + RARITIES[packRarity] + (mob.isBoss ? ' BOSS' : '') + ' Pack!' + extra, mob.isBoss ? 'gold' : 'loot');
    // level ups
    let need = Math.floor(80 * Math.pow(s.level, 1.35));
    while (s.xp >= need) {
      s.xp -= need; s.level++;
      killer.recalc(); killer.hp = killer.maxHp;
      pushEvent(zoneKey, { kind: 'levelup', x: killer.x, y: killer.y, name: killer.name });
      toastTo(killer, '✨ LEVEL UP! You are now level ' + s.level, 'gold');
      need = Math.floor(80 * Math.pow(s.level, 1.35));
    }
    sendSaveSync(killer); persistSave(killer.username);
  } else {
    pushEvent(zoneKey, { kind: 'kill', x: mob.x, y: mob.y, name: mob.name, isBoss: mob.isBoss, by: killer.name });
  }
  // respawn fresh later (position re-rolled in tick)
}
function damagePlayer(target, rawDmg, zoneKey, sourceName) {
  const reduced = Math.max(1, Math.round(rawDmg - (target.def || 0) * 0.6));
  target.hp -= reduced; target.lastHurt = Date.now();
  pushEvent(zoneKey, { kind: 'playerHit', x: target.x, y: target.y, dmg: reduced, name: target.name });
  if (target.hp <= 0) {
    target.hp = target.maxHp;
    if (target.isBot && target.dungeonLevel > 0) {
      // Dungeon bots respawn at their dungeon's spawn — they never abandon their post,
      // which is what guarantees >=2 bots in every dungeon at all times.
      const sp = DUNGEON_LAYOUTS[target.dungeonLevel - 1].spawn;
      target.x = sp.x; target.y = sp.y;
      target.moveTarget = null; target._path = null;
    } else {
      target.zone = 'lobby'; target.dungeonLevel = 0;
      target.x = LOBBY_SPAWN.x; target.y = LOBBY_SPAWN.y;
    }
    if (!target.isBot) {
      const fine = Math.floor(target.save.gold * 0.05);
      target.save.gold -= fine;
      pushEvent(zoneKey, { kind: 'death', x: target.x, y: target.y, name: target.name });
      toastTo(target, '💀 You were slain by ' + (sourceName || 'the dungeon') + '! Returned to lobby. Lost ' + fine + 'g.', 'bad');
      sendSaveSync(target); persistSave(target.username);
    }
  }
}
function tryAttack(p) {
  const now = Date.now();
  if (now - (p.lastSwing || 0) < 320) return;
  p.lastSwing = now; p.lastAttackAt = now;
  if (p.zone !== 'dungeon') return;
  const mobs = dungeonMobs.get(p.dungeonLevel) || [];
  const range = p.isBot ? 95 : 115;
  let best = null, bestD = 1e9;
  for (const m of mobs) {
    if (m.respawnAt > now || m.hp <= 0) continue;
    const d = dist(p, m);
    // attack toward aim: prefer mobs roughly in facing direction, but be forgiving
    if (d < range + m.size && d < bestD) { best = m; bestD = d; }
  }
  if (best) {
    // knockback (never into a wall)
    const a = Math.atan2(best.y - p.y, best.x - p.x);
    const ox = best.x, oy = best.y;
    best.x = clamp(best.x + Math.cos(a) * 10, 50, DUNGEONS[p.dungeonLevel - 1].width - 50);
    best.y = clamp(best.y + Math.sin(a) * 10, 50, DUNGEONS[p.dungeonLevel - 1].height - 50);
    if (!dungeonWalkable(p.dungeonLevel, best.x, best.y, 16)) { best.x = ox; best.y = oy; }
    damageMob(p, best, zoneKeyOf(p));
  } else {
    pushEvent(zoneKeyOf(p), { kind: 'swing', x: p.x, y: p.y, angle: p.aimAngle, by: p.name });
  }
}

/* ---------------- bot chatter & economy theatre ---------------- */
const CHAT_LINES = [
  'selling {item} in the auction house, cheap!!', 'LFG dungeon {d} — need a healer (me)', 'just pulled a {rarity} {item} from a pack!!',
  'boss key for lv {d} finally dropped, lets gooo', 'anyone wanna trade? check auctions', 'that boss at {d} is brutal lol',
  'opened 3 mythic packs, got 2 rings. pain.', 'spin wheel just paid out 8x!!', 'market prices are wild today',
  'whoever keeps ninjaing my mobs in {d}… we ride at dawn', 'new grind spot unlocked: crystal caverns', 'potion up before you enter {d} trust',
  'gg {name} that save was clean', 'auction sniping is a sport now', 'how do people afford legendary packs??',
];
let chatTimer = 0, econTimer = 0;
function botChatter(now) {
  if (now < chatTimer) return;
  chatTimer = now + rnd(6000, 14000);
  const inZone = bots.filter(b => b.zone === (Math.random() < 0.6 ? 'lobby' : 'dungeon'));
  const b = pick(inZone.length ? inZone : bots);
  let text = pick(CHAT_LINES)
    .replace('{item}', (() => { const it = makeItem(irnd(0, 5), irnd(1, 20)); return it.name; })())
    .replace('{rarity}', pick(RARITIES))
    .replace('{d}', String(irnd(1, 20)))
    .replace('{name}', pick(BOT_NAMES));
  broadcastChat(zoneKeyOf(b), b.name, text, b.color);
}
function botEconomy(now) {
  if (now < econTimer) return;
  econTimer = now + rnd(9000, 18000);
  const roll = Math.random();
  if (roll < 0.45 && marketStock.length) {
    // a bot occasionally buys out market stock (keeping it fresh)
    const idx = irnd(0, marketStock.length - 1);
    marketStock[idx] = newStockEntry(marketStock[idx].kind);
  } else if (roll < 0.8 && memAuctions.length > 2) {
    // buy a player's cheap listing and pay them
    const candidates = memAuctions.filter(a => a.seller !== 'bot' && a.item.value * 1.25 > a.price);
    if (candidates.length) {
      const listing = pick(candidates);
      const idx = memAuctions.indexOf(listing);
      memAuctions.splice(idx, 1);
      dbSaveAuctions();
      if (!creditGold(listing.seller, listing.price)) {
        dbGetUser(listing.seller).then(rec => { if (rec) { rec.save.gold += listing.price; return dbPutUser(rec); } }).catch(() => {});
      }
      const live = [...players.values()].find(p => !p.isBot && p.username === listing.seller);
      if (live) toastTo(live, '💰 A bot bought your ' + listing.item.name + ' for ' + listing.price + 'g!', 'gold');
      broadcastChat('lobby', 'Auctioneer', listing.sellerName + '\u2019s ' + listing.item.name + ' sold for ' + listing.price + 'g!', '#fbbf24');
    }
  } else {
    // bot lists something new
    const item = makeItem(irnd(0, 4), irnd(1, 18));
    memAuctions.push({ id: uid(), seller: 'bot', sellerName: pick(bots).name, item, price: Math.round(item.value * rnd(0.85, 1.35)) });
    dbSaveAuctions();
  }
  if (memAuctions.length > 60) memAuctions.splice(0, memAuctions.length - 60);
}

/* ---------------- movement / AI tick ----------------
   Collision: dungeon entities may only stand where their disc (sampled at
   centre + 4 edge points) is inside the union of room/corridor floor
   rects; lobby entities are blocked by building footprints. Movement is
   axis-separated so entities slide along walls instead of sticking.
   Long-range navigation (bots hunting mobs, mobs chasing players through
   corridors) uses a cached grid-BFS path over the dungeon floors. */
function dungeonLevelOf(p) {
  if (p.zone === 'dungeon') return p.dungeonLevel;
  if (!p.zone && p.level && p.isBoss !== undefined) return p.level; // mobs
  return 0;
}
function pointInFloor(floors, x, y) {
  for (const f of floors) if (x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) return true;
  return false;
}
function dungeonWalkable(level, x, y, r) {
  const L = DUNGEON_LAYOUTS[level - 1];
  if (!L) return false;
  if (x < 24 || y < 24 || x > L.width - 24 || y > L.height - 24) return false;
  const fl = L.floors;
  // Sample at 0.72r: full-radius cardinal samples pinch shut at corridor
  // mouths (an entity hugging one wall of a junction could never cross).
  // Slightly forgiving discs feel right and keep every corridor passable.
  const s = r * 0.72;
  return pointInFloor(fl, x, y) && pointInFloor(fl, x - s, y) && pointInFloor(fl, x + s, y)
    && pointInFloor(fl, x, y - s) && pointInFloor(fl, x, y + s);
}
function lobbyWalkable(x, y, r) {
  if (x < 26 || y < 26 || x > LOBBY.width - 26 || y > LOBBY.height - 26) return false;
  for (const b of LOBBY_BLOCKERS) {
    const cx = clamp(x, b.x, b.x + b.w), cy = clamp(y, b.y, b.y + b.h);
    if (Math.hypot(x - cx, y - cy) < r) return false;
  }
  return true;
}
function entityWalkable(p, x, y, r) {
  const lvl = dungeonLevelOf(p);
  return lvl ? dungeonWalkable(lvl, x, y, r) : lobbyWalkable(x, y, r);
}
function entityRadius(p) { return p.isBoss ? 30 : 17; }
function tryMoveEntity(p, dx, dy) {
  const r = entityRadius(p);
  if (dx && entityWalkable(p, p.x + dx, p.y, r)) p.x += dx;
  if (dy && entityWalkable(p, p.x, p.y + dy, r)) p.y += dy;
}
function hasLineOfSight(level, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.floor(d / 18));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!dungeonWalkable(level, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 10)) return false;
  }
  return true;
}
const PATH_CELL = 44;
function findDungeonPath(level, x0, y0, x1, y1) {
  const L = DUNGEON_LAYOUTS[level - 1];
  if (!L) return null;
  const cols = Math.ceil(L.width / PATH_CELL), rows = Math.ceil(L.height / PATH_CELL);
  const cellOK = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return false;
    const px = cx * PATH_CELL + PATH_CELL / 2, py = cy * PATH_CELL + PATH_CELL / 2;
    // waypoints must be legally standable spots, not just floor centres
    // (a cell centre can sit a few px from a corridor edge)
    return dungeonWalkable(level, px, py, 17);
  };
  const nearestCell = (x, y) => {
    let best = null, bd = 1e18;
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      if (!cellOK(cx, cy)) continue;
      const px = cx * PATH_CELL + PATH_CELL / 2, py = cy * PATH_CELL + PATH_CELL / 2;
      const dd = (px - x) * (px - x) + (py - y) * (py - y);
      if (dd < bd) { bd = dd; best = { cx, cy }; }
    }
    return best;
  };
  const s = nearestCell(x0, y0), e = nearestCell(x1, y1);
  if (!s || !e) return null;
  const total = cols * rows;
  const prev = new Int32Array(total).fill(-2);
  const queue = [];
  const sIdx = s.cy * cols + s.cx, eIdx = e.cy * cols + e.cx;
  prev[sIdx] = -1; queue.push(sIdx);
  let head = 0, found = sIdx === eIdx;
  while (head < queue.length && !found) {
    const cur = queue[head++];
    const cx = cur % cols, cy = Math.floor(cur / cols);
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of nb) {
      const nx = cx + dx, ny = cy + dy;
      if (!cellOK(nx, ny)) continue;
      const ni = ny * cols + nx;
      if (prev[ni] !== -2) continue;
      prev[ni] = cur;
      if (ni === eIdx) { found = true; break; }
      queue.push(ni);
    }
  }
  if (prev[eIdx] === -2) return null;
  const cells = [];
  let cur = eIdx;
  while (cur !== -1 && cur !== undefined) {
    cells.push({ x: (cur % cols) * PATH_CELL + PATH_CELL / 2, y: Math.floor(cur / cols) * PATH_CELL + PATH_CELL / 2 });
    cur = prev[cur];
  }
  cells.reverse();
  cells.push({ x: x1, y: y1 });
  return cells;
}
function clampToWorld(p) {
  let w, h;
  if (p.zone === 'lobby') { w = LOBBY.width; h = LOBBY.height; }
  else if (p.zone === 'dungeon') { const d = DUNGEONS[p.dungeonLevel - 1]; w = d.width; h = d.height; }
  else if (p.level) { const d = DUNGEONS[p.level - 1]; w = d.width; h = d.height; } // mobs carry .level
  else { w = LOBBY.width; h = LOBBY.height; }
  p.x = clamp(p.x, 26, w - 26); p.y = clamp(p.y, 26, h - 26);
}
function moveToward(p, tx, ty, dt, speed) {
  const dx = tx - p.x, dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return true;
  const step = Math.min(d, speed * dt);
  tryMoveEntity(p, (dx / d) * step, (dy / d) * step);
  p.aimAngle = Math.atan2(dy, dx); p.facing = dx >= 0 ? 1 : -1;
  return d <= Math.max(4, step);
}
/* Move toward a target, routing through corridors via a cached BFS path
   when the straight line is blocked by walls. */
function moveAlongPath(p, tx, ty, dt, speed, now) {
  const lvl = dungeonLevelOf(p);
  if (!lvl) return moveToward(p, tx, ty, dt, speed);
  const distT = Math.hypot(tx - p.x, ty - p.y);
  if (distT < 6) { p._path = null; return true; }
  if (hasLineOfSight(lvl, p.x, p.y, tx, ty)) {
    p._path = null;
    return moveToward(p, tx, ty, dt, speed);
  }
  if (!p._path || now - p._pathAt > 1200 || Math.hypot(p._pathTx - tx, p._pathTy - ty) > 110) {
    const cells = findDungeonPath(lvl, p.x, p.y, tx, ty);
    p._path = cells; p._pathI = 1; p._pathAt = now; p._pathTx = tx; p._pathTy = ty;
    if (!cells) return moveToward(p, tx, ty, dt, speed);
  }
  const path = p._path;
  while (p._pathI < path.length && Math.hypot(path[p._pathI].x - p.x, path[p._pathI].y - p.y) < 30) p._pathI++;
  if (p._pathI >= path.length) { p._path = null; return moveToward(p, tx, ty, dt, speed); }
  const wp = path[p._pathI];
  return moveToward(p, wp.x, wp.y, dt, speed);
}
function tickBot(b, dt, now) {
  b.atkCd -= dt;
  if (b.zone === 'lobby') {
    b.wanderT -= dt;
    if (!b.moveTarget || b.wanderT <= 0 || dist(b, b.moveTarget) < 25) {
      const spot = pick(LOBBY_WANDER_SPOTS);
      b.moveTarget = { x: spot.x + rnd(-120, 120), y: spot.y + rnd(-70, 70) }; b.wanderT = rnd(3, 8);
    }
    moveToward(b, b.moveTarget.x, b.moveTarget.y, dt, b.speed * 0.55);
  } else {
    const layout = DUNGEON_LAYOUTS[b.dungeonLevel - 1];
    if (b.hp < b.maxHp * 0.22) { // hurt bots recall to their dungeon spawn to heal (post is kept)
      b.x = layout.spawn.x + rnd(-120, 120); b.y = layout.spawn.y;
      b.hp = b.maxHp; b.moveTarget = null; b.wanderT = 0; b._path = null;
    }
    const mobs = dungeonMobs.get(b.dungeonLevel) || [];
    let best = null, bestD = 1e9;
    for (const m of mobs) {
      if (m.respawnAt > now || m.hp <= 0) continue;
      const dd = dist(b, m); if (dd < bestD) { bestD = dd; best = m; }
    }
    if (best && bestD < 1300) {
      if (bestD > 78) moveAlongPath(b, best.x, best.y, dt, b.speed, now);
      else { b.aimAngle = Math.atan2(best.y - b.y, best.x - b.x); b.facing = Math.cos(b.aimAngle) >= 0 ? 1 : -1; }
      if (bestD < 105 && b.atkCd <= 0) { b.atkCd = rnd(0.7, 1.1); tryAttack(b); }
    } else {
      b.wanderT -= dt;
      if (!b.moveTarget || b.wanderT <= 0 || dist(b, b.moveTarget) < 36) {
        // wander between room centres (always reachable by corridor)
        const room = pick(layout.rooms);
        b.moveTarget = { x: room.cx + rnd(-120, 120), y: room.cy + rnd(-90, 90) }; b.wanderT = rnd(3, 7);
      }
      moveAlongPath(b, b.moveTarget.x, b.moveTarget.y, dt, b.speed * 0.5, now);
    }
  }
  if (now - b.lastHurt > 5000) b.hp = Math.min(b.maxHp, b.hp + 6 * dt);
}
function tickMob(m, dt, now) {
  if (m.respawnAt) {
    if (now >= m.respawnAt) {
      const home = { x: m.homeX || m.x, y: m.homeY || m.y };
      const fresh = makeMob(m.level, m.isBoss, m.id, m.isBoss ? null : home);
      Object.assign(m, fresh);
      m._path = null;
      const zk = 'dungeon' + m.level;
      pushEvent(zk, { kind: 'spawn', x: m.x, y: m.y, name: m.name, isBoss: m.isBoss });
    }
    return;
  }
  if (m.hp <= 0) return;
  m.flash = Math.max(0, m.flash - dt * 6);
  m.atkCd -= dt;
  const zk = 'dungeon' + m.level;
  const targets = [...players.values()].filter(p => zoneKeyOf(p) === zk);
  let best = null, bestD = m.isBoss ? 620 : 420;
  for (const t of targets) { const dd = dist(m, t); if (dd < bestD) { bestD = dd; best = t; } }
  const d = DUNGEONS[m.level - 1];
  if (best) {
    if (bestD > (m.isBoss ? 85 : 52)) moveAlongPath(m, best.x, best.y, dt, m.speed, now);
    else {
      m.aimAngle = Math.atan2(best.y - m.y, best.x - m.x);
      if (m.atkCd <= 0) { m.atkCd = m.isBoss ? 1.2 : 1.0; damagePlayer(best, m.dmg * rnd(0.8, 1.2), zk, m.name); }
    }
  } else {
    // drift home
    if (dist(m, m) > 0 && Math.hypot(m.homeX - m.x, m.homeY - m.y) > 60 || !m.homeX && !m.homeY) {
      if (!m.homeX && !m.homeY) { m.homeX = m.x; m.homeY = m.y; }
      moveToward(m, m.homeX, m.homeY, dt, m.speed * 0.35);
    }
    void d;
  }
}
let ensureTimer = 0;
function worldTick(dt) {
  const now = Date.now();
  for (const p of players.values()) {
    if (p.isBot) { tickBot(p, dt, now); continue; }
    // human movement from input flags
    let mx = 0, my = 0;
    if (p.input) {
      if (p.input.up) my -= 1; if (p.input.down) my += 1;
      if (p.input.left) mx -= 1; if (p.input.right) mx += 1;
    }
    if (mx || my) {
      const len = Math.hypot(mx, my);
      const sp = 245;
      tryMoveEntity(p, (mx / len) * sp * dt, (my / len) * sp * dt);
      p.facing = mx !== 0 ? (mx > 0 ? 1 : -1) : p.facing;
      // remember velocity direction so the client can time walk cycles
      p._mvx = mx / len; p._mvy = my / len;
    } else { p._mvx = 0; p._mvy = 0; }
    if (p.input && typeof p.input.aim === 'number') p.aimAngle = p.input.aim;
    if (now - p.lastHurt > 5000) p.hp = Math.min(p.maxHp, p.hp + 4 * dt);
  }
  for (let l = 1; l <= 20; l++) {
    const list = dungeonMobs.get(l);
    if (list) for (const m of list) tickMob(m, dt, now);
  }
  if (now > ensureTimer) { ensureTimer = now + 2000; ensureBotsPerDungeon(); }
  rotateBots(now);
  botChatter(now); botEconomy(now);
}

/* ---------------- clients / snapshots ---------------- */
function pubPlayer(p, forId) {
  return {
    id: p.id, name: p.name, isBot: !!p.isBot, x: Math.round(p.x), y: Math.round(p.y),
    hp: Math.max(0, Math.round(p.hp)), maxHp: p.maxHp, level: p.level || (p.save ? p.save.level : 1),
    aim: p.aimAngle || 0, facing: p.facing || 1, moving: !!(p._mvx || p._mvy), color: p.color || '#f97316', skin: p.skin || '#f2c99a',
    weaponKind: (() => { const w = p.save ? equippedItem(p.save, 'weapon') : null; return w ? (w.kind || 0) : 0; })(),
    atkAnim: Date.now() - (p.lastAttackAt || 0) < 220,
  };
}
function sendSnapshot(p) {
  if (!p.ws || p.ws.readyState !== 1) return;
  const zk = zoneKeyOf(p);
  const inZone = [...players.values()].filter(q => zoneKeyOf(q) === zk);
  let mobs = [];
  let vault = null, chest = null;
  if (p.zone === 'dungeon') {
    const list = dungeonMobs.get(p.dungeonLevel) || [];
    mobs = list.filter(m => !m.respawnAt).map(m => ({
      id: m.id, name: m.name, isBoss: m.isBoss, kind: m.kind, x: Math.round(m.x), y: Math.round(m.y),
      hp: Math.max(0, Math.round(m.hp)), maxHp: m.maxHp, size: m.size, dmg: m.dmg, flash: m.flash > 0.3,
    }));
    const layout = DUNGEON_LAYOUTS[p.dungeonLevel - 1];
    vault = { x: layout.vault.x, y: layout.vault.y, level: p.dungeonLevel, hasKey: ((p.save && p.save.keys[String(p.dungeonLevel)]) || 0) > 0 };
    chest = {
      x: layout.chest.x, y: layout.chest.y, level: p.dungeonLevel,
      opened: !!(p.save && p.save.chestsOpened && p.save.chestsOpened[String(p.dungeonLevel)]),
    };
  }
  const events = zoneEvents.get(zk) || [];
  p.ws.send(JSON.stringify({
    type: 'snapshot', zone: zk, zoneName: p.zone === 'lobby' ? 'Grand Lobby' : DUNGEONS[p.dungeonLevel - 1].name,
    dungeonLevel: p.dungeonLevel || 0,
    world: p.zone === 'lobby' ? LOBBY : (() => { const d = DUNGEONS[p.dungeonLevel - 1]; return { width: d.width, height: d.height }; })(),
    you: p.id,
    youInfo: p.isBot ? null : { hp: Math.round(p.hp), maxHp: p.maxHp, potions: p.save.potions, songCoins: p.save.songCoins || 0, unlockedDungeons: p.save.unlockedDungeons || [1] },
    players: inZone.map(q => pubPlayer(q, p.id)),
    mobs, vault, chest, events,
  }));
  zoneEvents.set(zk, []);
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', async (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const username = verifyToken(url.searchParams.get('token') || '');
  if (!username) { ws.close(4001, 'unauthorized'); return; }
  const rec = await dbGetUser(username);
  if (!rec) { ws.close(4002, 'no user'); return; }
  // kick previous session for this user
  for (const p of players.values()) {
    if (!p.isBot && p.username === username && p.ws && p.ws !== ws) { try { p.ws.close(4003, 'replaced'); } catch {} }
  }
  const save = rec.save;
  if (!save.inventory) save.inventory = [];
  const st = deriveStats(save);
  const p = {
    id: 'player-' + username, entId: nextEntId++, name: username, username, isBot: false, save,
    ws, x: LOBBY_SPAWN.x, y: LOBBY_SPAWN.y, zone: 'lobby', dungeonLevel: 0,
    hp: st.maxHp, maxHp: st.maxHp, atk: st.atk, def: st.def, level: save.level,
    aimAngle: -Math.PI / 2, facing: 1, color: '#f97316', skin: skinTone(username.length * 7),
    input: { up: false, down: false, left: false, right: false, aim: null },
    lastHurt: 0, lastAttackAt: 0, lastSwing: 0, zoneCooldownUntil: 0,
  };
  addEntityProps(p, false);
  p.recalc();
  players.set(p.id, p);
  ws.send(JSON.stringify({
    type: 'welcome', save, name: username, stats: st, lobby: lobbyLayout(),
    dungeons: DUNGEONS.map(d => ({
      level: d.level, name: d.name, rarity: d.rarity, rarityName: RARITIES[d.rarity], bossName: d.bossName,
      recLevel: d.recLevel, mobCount: d.mobCount, accent: d.accent, floor: d.floor,
      width: d.width, height: d.height,
      songCost: d.level > 1 ? songCostForUnlock(d.level - 1) : 0,
      requiresKeyLevel: d.level - 1,
      layout: DUNGEON_LAYOUTS[d.level - 1],
    })),
  }));
  broadcastChatLog(p);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'input') {
      p.input = { up: !!msg.up, down: !!msg.down, left: !!msg.left, right: !!msg.right, aim: typeof msg.aim === 'number' ? msg.aim : null };
    } else if (msg.type === 'attack') {
      if (typeof msg.aim === 'number') p.aimAngle = msg.aim;
      tryAttack(p);
    } else if (msg.type === 'enterDungeon') {
      const lvl = clamp(Math.floor(Number(msg.level) || 0), 1, 20);
      if (Date.now() < p.zoneCooldownUntil) return;
      p.zoneCooldownUntil = Date.now() + 300;
      // Sequential progression is enforced here, server-side: later
      // dungeons stay locked until this account forges their key.
      normalizeSave(p.save);
      if (!p.save.unlockedDungeons.includes(lvl)) {
        const from = lvl - 1;
        toastTo(p, '\u{1F512} Dungeon ' + lvl + ' is locked. Forge its key at the Key Forge: Dungeon ' + from + ' Boss Key + ' + songCostForUnlock(from) + ' \u{1F3B6} Song Coins (you have ' + (p.save.songCoins || 0) + ').', 'bad');
        return;
      }
      p.zone = 'dungeon'; p.dungeonLevel = lvl;
      const d = DUNGEONS[lvl - 1];
      const sp = DUNGEON_LAYOUTS[lvl - 1].spawn;
      p.x = sp.x; p.y = sp.y;
      p.moveTarget = null; p._path = null;
      ws.send(JSON.stringify({ type: 'toast', text: '⚔ Entered ' + d.name + ' (Lv ' + lvl + ') — designated rarity: ' + RARITIES[d.rarity], kind: 'info' }));
      ensureBotsPerDungeon();
    } else if (msg.type === 'enterLobby') {
      if (Date.now() < p.zoneCooldownUntil) return;
      p.zoneCooldownUntil = Date.now() + 300;
      p.zone = 'lobby'; p.dungeonLevel = 0;
      p.x = LOBBY_SPAWN.x; p.y = LOBBY_SPAWN.y;
      p.moveTarget = null; p._path = null;
      ws.send(JSON.stringify({ type: 'toast', text: '🏰 Back in the Grand Lobby', kind: 'info' }));
      ensureBotsPerDungeon();
    } else if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 180);
      if (!text) return;
      broadcastChat(zoneKeyOf(p), p.name, text, '#ffd166');
    } else if (msg.type === 'usePotion') {
      if (consumePotion(p.save)) {
        p.hp = Math.min(p.maxHp, p.hp + 70); p.lastHurt = 0;
        pushEvent(zoneKeyOf(p), { kind: 'heal', x: p.x, y: p.y, by: p.name, amount: 70 });
        sendSaveSync(p); persistSave(username);
      } else toastTo(p, 'No potions! Press M for the Market (30g).', 'bad');
    } else if (msg.type === 'openChest') {
      if (p.zone !== 'dungeon') return;
      normalizeSave(p.save);
      const lvl = p.dungeonLevel;
      const layout = DUNGEON_LAYOUTS[lvl - 1];
      if (dist(p, layout.chest) > 120) { toastTo(p, 'Walk closer to the treasure chest to open it.', 'bad'); return; }
      if (p.save.chestsOpened[String(lvl)]) { toastTo(p, 'This chest is already empty — you claimed it before.', 'info'); return; }
      p.save.chestsOpened[String(lvl)] = true;
      const gold = 150 + lvl * 120;
      const coins = mobSongCoins(lvl, true);
      const bonusItem = makeItem(Math.min(5, designatedRarity(lvl) + (Math.random() < 0.35 ? 1 : 0)), lvl);
      p.save.gold += gold; p.save.songCoins = (p.save.songCoins || 0) + coins;
      p.save.inventory.push(bonusItem);
      pushEvent(zoneKeyOf(p), { kind: 'vaultOpen', x: layout.chest.x, y: layout.chest.y, by: p.name });
      toastTo(p, '\u{1F4E6} HIDDEN TREASURE! +' + gold + 'g · +' + coins + ' \u{1F3B6} Song Coins · ' + bonusItem.name + '!', 'gold');
      sendSaveSync(p); persistSave(username);
    } else if (msg.type === 'openVault') {
      if (p.zone !== 'dungeon') return;
      const lvl = p.dungeonLevel;
      const d = DUNGEONS[lvl - 1];
      const vaultPos = DUNGEON_LAYOUTS[lvl - 1].vault;
      if (dist(p, vaultPos) > 130) { toastTo(p, 'Walk closer to the Boss Vault to open it.', 'bad'); return; }
      const k = String(lvl);
      if ((p.save.keys[k] || 0) <= 0) { toastTo(p, 'Locked! You need a Boss Key for Dungeon ' + lvl + ' — guaranteed from slaying ' + d.bossName + '.', 'bad'); return; }
      p.save.keys[k]--;
      const pack = { id: uid(), rarity: designatedRarity(lvl), boss: true, dungeon: lvl };
      p.save.packs.push(pack);
      const bonusItem = makeItem(Math.min(5, designatedRarity(lvl) + (Math.random() < 0.3 ? 1 : 0)), lvl);
      p.save.inventory.push(bonusItem);
      pushEvent(zoneKeyOf(p), { kind: 'vaultOpen', x: vaultPos.x, y: vaultPos.y, by: p.name });
      toastTo(p, '🔐 VAULT OPENED! Boss Pack + ' + bonusItem.name + '!', 'gold');
      sendSaveSync(p); persistSave(username);
    }
  });
  ws.on('close', () => {
    players.delete(p.id);
    persistSave(username);
  });
});
function broadcastChatLog(p) {
  // welcome whisper of bot activity
  setTimeout(() => {
    if (p.ws && p.ws.readyState === 1) {
      const b = pick(bots.filter(x => x.zone === 'lobby'));
      if (b) broadcastChat('lobby', b.name, 'welcome to the lobby, ' + p.name + '! dungeons 1–20 through the portals ↓', b.color);
    }
  }, 800);
}

/* ---------------- main loops ---------------- */
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  worldTick(dt);
}, 50);
setInterval(() => {
  for (const p of players.values()) if (!p.isBot) sendSnapshot(p);
}, 100);

/* ---------------- boot ---------------- */
initStore().then(() => {
  // persist seeded auctions into whichever store is live
  dbSaveAuctions().catch(() => {});
  server.listen(PORT, () => {
    console.log(`\n  ⚔  OUBLIETTE.IO running at http://localhost:${PORT}`);
    console.log(`  Store: ${usePg ? 'Postgres (Render)' : 'local JSON file'} · ${bots.length} bots · 20 dungeons · lobby ${LOBBY.width}x${LOBBY.height}\n`);
  });
});
