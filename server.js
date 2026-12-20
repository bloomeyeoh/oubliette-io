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
const DATA_DIR = path.join(__dirname, 'data');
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
    mobCount: Math.min(6 + level, 22),
    width: 1700 + level * 40, height: 1150 + level * 15,
    recLevel: 1 + (level - 1) * 3,
  };
});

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
    return rows[0] ? { username: rows[0].username, salt: rows[0].salt, passHash: rows[0].pass_hash, save: rows[0].save } : null;
  }
  return memUsers.get(username) || null;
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
function starterSave() {
  const sword = makeItemForSlot('weapon', 0, 1); sword.name = 'Brave Recruit\u2019s Sword'; sword.power = 6; sword.kind = 0;
  const hood = makeItemForSlot('armor', 0, 1); hood.name = 'Lobby Hood'; hood.power = 3; hood.kind = 0;
  return {
    gold: 200, xp: 0, level: 1, potions: 3, kills: 0, bossKills: 0, openedPacks: 0,
    inventory: [sword, hood],
    equipped: { weapon: sword.id, armor: hood.id, accessory: null },
    packs: [
      { id: uid(), rarity: 0, boss: false, dungeon: 1 },
      { id: uid(), rarity: 1, boss: false, dungeon: 3 },
    ],
    keys: {}, // dungeonLevel(string) -> count
  };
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
const LOBBY = { width: 1700, height: 1050 };
const BOT_NAMES = ['VexMarlowe', 'PippaQuill', 'DornHalfling', 'MistralNine', 'KaelThorn', 'JunoFable', 'OstroFen', 'PetraLoam', 'RivenCross', 'Silas crow'.replace(' ', ''), 'TamsinRook', 'UlaNight', 'WrenAshford', 'YaraStone', 'BramCinder', 'CleoVane', 'DmitriFrost', 'EskaRowan', 'FennicLow', 'GaiaThorn', 'HectorVale', 'IlsaMoon', 'JasperKite', 'KiraPell', 'LorcanDusk', 'MiraSolace', 'NilsThatcher', 'OdessaRune', 'PerrinAsh', 'QuinnVale', 'RosalindPike', 'StellanRye', 'TovaLin', 'UlricBane', 'VesnaHart', 'WaldoFen', 'XeniaMoss', 'YorickPell', 'ZaraQuist', 'AlderFinch', 'BlytheHolt', 'CaspianReed', 'DeliaVoss', 'EmrysThorne', 'FreyaLund', 'GideonMarr', 'HildaCrane', 'IvorFenwick', 'JettaRune', 'KorinAsh', 'LysaThorne'];
const BOT_COLORS = ['#f97316', '#84cc16', '#2dd4bf', '#a78bfa', '#f472b6', '#facc15', '#38bdf8', '#fb7185', '#4ade80', '#e879f9'];

const players = new Map();       // id -> entity (bots + connected humans)
const dungeonMobs = new Map();   // level -> [mob]
let nextEntId = 1;

function skinTone(seed) { return ['#f2c99a', '#e8b07d', '#c68642', '#8d5524', '#ffdbac'][seed % 5]; }

function makeMob(level, isBoss, id) {
  const d = DUNGEONS[level - 1];
  const w = d.width, h = d.height;
  const hpBase = Math.round((isBoss ? 520 : 70) * (1 + (level - 1) * 0.55) * (isBoss ? 1 : 1));
  const isB = !!isBoss;
  return {
    id: id || uid(), level, name: isB ? d.bossName : pick(d.mobNames),
    isBoss: isB, kind: irnd(0, 4),
    x: isB ? w / 2 : rnd(140, w - 140), y: isB ? 210 : rnd(140, h - 140),
    homeX: 0, homeY: 0,
    hp: hpBase + irnd(0, Math.round(hpBase * 0.3)), maxHp: hpBase,
    dmg: Math.round((isB ? 26 : 8) * (1 + (level - 1) * 0.38)),
    speed: isB ? 62 : rnd(55, 95) + level * 1.5,
    gold: Math.round((isB ? 220 : 14) * (1 + (level - 1) * 0.5)),
    xp: Math.round((isB ? 160 : 14) * (1 + (level - 1) * 0.55)),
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
      const d = DUNGEONS[lvl - 1];
      b.zone = 'dungeon'; b.dungeonLevel = lvl;
      b.x = rnd(300, d.width - 300); b.y = rnd(400, d.height - 300);
    }
  }
  // remaining 10 bots stay in the lobby
}
assignBotZones();
function botsInDungeon(level) { return bots.filter(b => b.zone === 'dungeon' && b.dungeonLevel === level).length; }
function placeBotInDungeon(b, lvl) {
  const d = DUNGEONS[lvl - 1];
  b.zone = 'dungeon'; b.dungeonLevel = lvl;
  b.x = d.width / 2 + rnd(-260, 260); b.y = d.height - 160;
  b.hp = b.maxHp; b.moveTarget = null; b.wanderT = 0;
}
function placeBotInLobby(b) {
  b.zone = 'lobby'; b.dungeonLevel = 0;
  b.x = rnd(250, LOBBY.width - 250); b.y = rnd(250, LOBBY.height - 250);
  b.moveTarget = null; b.wanderT = 0;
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
  const kinds = preferKind ? [preferKind] : ['item', 'item', 'item', 'pack', 'pack', 'potion', 'key'];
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
  const kinds = ['item', 'item', 'item', 'item', 'item', 'pack', 'pack', 'pack', 'potion', 'potion', 'key', 'key'];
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
    dungeons: DUNGEONS.map(d => ({ level: d.level, name: d.name, rarity: d.rarity, rarityName: RARITIES[d.rarity], boss: d.bossName, recLevel: d.recLevel })),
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

app.post('/api/packs/open', authMw, async (req, res) => {
  const { save } = await loadSave(req.username);
  if (!save) return res.status(404).json({ error: 'No save found.' });
  const idx = save.packs.findIndex(p => p.id === req.body.packId);
  if (idx < 0) return res.status(400).json({ error: 'Pack not found (already opened?).' });
  const pack = save.packs.splice(idx, 1)[0];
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
  const gained = Math.max(5, Math.round(item.value * 0.5));
  ctx.save.gold += gained;
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ gained, save: ctx.save });
});
app.post('/api/potion/use', authMw, async (req, res) => {
  const ctx = await loadSave(req.username);
  if (ctx.save.potions <= 0) return res.status(400).json({ error: 'No potions! Buy one at the Market.' });
  ctx.save.potions--;
  if (ctx.live) { ctx.live.hp = Math.min(ctx.live.maxHp, ctx.live.hp + 70); ctx.live.lastHurt = 0; pushEvent(ctx.live.zoneKey(), { kind: 'heal', x: ctx.live.x, y: ctx.live.y, by: ctx.live.name, amount: 70 }); }
  saveBack(ctx, req.username); if (!ctx.live) { ctx.rec.save = ctx.save; await dbPutUser(ctx.rec); }
  res.json({ save: ctx.save });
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
  else if (entry.kind === 'potion') { ctx.save.potions += 1; result = 'Potion'; }
  else if (entry.kind === 'key') { const k = String(entry.dungeonLevel); ctx.save.keys[k] = (ctx.save.keys[k] || 0) + 1; result = 'Boss Key (Lv ' + entry.dungeonLevel + ')'; }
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
    s.gold += mob.gold; s.xp += mob.xp; s.kills++;
    // pack drop: designated rarity ±1
    const packRarity = mob.isBoss ? designatedRarity(lvl) : rollPackRarity(lvl);
    const pack = { id: uid(), rarity: packRarity, boss: !!mob.isBoss, dungeon: lvl };
    s.packs.push(pack);
    let extra = '';
    if (mob.isBoss) {
      s.bossKills++;
      if (Math.random() < 0.25) { // 25% boss key for this level
        s.keys[String(lvl)] = (s.keys[String(lvl)] || 0) + 1;
        extra = ' 🔑 Boss Key (Lv ' + lvl + ') — 25% drop!';
        toastTo(killer, '🔑 BOSS KEY for Dungeon ' + lvl + ' dropped! (25% chance)', 'gold');
      }
    }
    pushEvent(zoneKey, { kind: 'kill', x: mob.x, y: mob.y, name: mob.name, isBoss: mob.isBoss, by: killer.name, packRarity, gold: mob.gold });
    toastTo(killer, (mob.isBoss ? '👑 BOSS SLAIN: ' : '☠ ') + mob.name + ' +' + mob.gold + 'g · got a ' + RARITIES[packRarity] + (mob.isBoss ? ' BOSS' : '') + ' Pack!' + extra, mob.isBoss ? 'gold' : 'loot');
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
      const d = DUNGEONS[target.dungeonLevel - 1];
      target.x = d.width / 2; target.y = d.height - 160;
      target.moveTarget = null;
    } else {
      target.zone = 'lobby'; target.dungeonLevel = 0;
      target.x = LOBBY.width / 2; target.y = 645;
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
    // knockback
    const a = Math.atan2(best.y - p.y, best.x - p.x);
    best.x = clamp(best.x + Math.cos(a) * 10, 50, DUNGEONS[p.dungeonLevel - 1].width - 50);
    best.y = clamp(best.y + Math.sin(a) * 10, 50, DUNGEONS[p.dungeonLevel - 1].height - 50);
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

/* ---------------- movement / AI tick ---------------- */
function clampToWorld(p) {
  let w, h;
  if (p.zone === 'lobby') { w = LOBBY.width; h = LOBBY.height; }
  else if (p.zone === 'dungeon') { const d = DUNGEONS[p.dungeonLevel - 1]; w = d.width; h = d.height; }
  else if (p.level) { const d = DUNGEONS[p.level - 1]; w = d.width; h = d.height; } // mobs carry .level
  else { w = LOBBY.width; h = LOBBY.height; }
  p.x = clamp(p.x, 45, w - 45); p.y = clamp(p.y, 45, h - 45);
}
function moveToward(p, tx, ty, dt, speed) {
  const a = Math.atan2(ty - p.y, tx - p.x);
  p.x += Math.cos(a) * speed * dt; p.y += Math.sin(a) * speed * dt;
  p.aimAngle = a; p.facing = Math.cos(a) >= 0 ? 1 : -1;
  clampToWorld(p);
}
function tickBot(b, dt, now) {
  b.atkCd -= dt;
  if (b.zone === 'lobby') {
    b.wanderT -= dt;
    if (!b.moveTarget || b.wanderT <= 0 || dist(b, b.moveTarget) < 25) {
      // wander to interesting spots: stalls, portals, center
      const spots = [
        { x: 350, y: 300 }, { x: 850, y: 250 }, { x: 1350, y: 300 },
        { x: rnd(200, LOBBY.width - 200), y: rnd(200, LOBBY.height - 250) },
        { x: rnd(200, LOBBY.width - 200), y: rnd(600, LOBBY.height - 150) },
      ];
      b.moveTarget = pick(spots); b.wanderT = rnd(3, 8);
    }
    moveToward(b, b.moveTarget.x, b.moveTarget.y, dt, b.speed * 0.55);
  } else {
    const d = DUNGEONS[b.dungeonLevel - 1];
    if (b.hp < b.maxHp * 0.22) { // hurt bots recall to their dungeon spawn to heal (post is kept)
      const dd = DUNGEONS[b.dungeonLevel - 1];
      b.x = dd.width / 2 + rnd(-120, 120); b.y = dd.height - 160;
      b.hp = b.maxHp; b.moveTarget = null; b.wanderT = 0;
    }
    const mobs = dungeonMobs.get(b.dungeonLevel) || [];
    let best = null, bestD = 1e9;
    for (const m of mobs) {
      if (m.respawnAt > now || m.hp <= 0) continue;
      const dd = dist(b, m); if (dd < bestD) { bestD = dd; best = m; }
    }
    if (best && bestD < 800) {
      if (bestD > 75) moveToward(b, best.x, best.y, dt, b.speed);
      else { b.aimAngle = Math.atan2(best.y - b.y, best.x - b.x); b.facing = Math.cos(b.aimAngle) >= 0 ? 1 : -1; }
      if (bestD < 100 && b.atkCd <= 0) { b.atkCd = rnd(0.7, 1.1); tryAttack(b); }
    } else {
      b.wanderT -= dt;
      if (!b.moveTarget || b.wanderT <= 0 || dist(b, b.moveTarget) < 30) {
        b.moveTarget = { x: rnd(160, d.width - 160), y: rnd(200, d.height - 160) }; b.wanderT = rnd(3, 7);
      }
      moveToward(b, b.moveTarget.x, b.moveTarget.y, dt, b.speed * 0.5);
    }
  }
  if (now - b.lastHurt > 5000) b.hp = Math.min(b.maxHp, b.hp + 6 * dt);
}
function tickMob(m, dt, now) {
  if (m.respawnAt) {
    if (now >= m.respawnAt) {
      const fresh = makeMob(m.level, m.isBoss, m.id);
      Object.assign(m, fresh);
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
    if (bestD > (m.isBoss ? 85 : 52)) moveToward(m, best.x, best.y, dt, m.speed);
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
      p.x += (mx / len) * sp * dt; p.y += (my / len) * sp * dt;
      p.facing = mx !== 0 ? (mx > 0 ? 1 : -1) : p.facing;
      clampToWorld(p);
    }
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
    aim: p.aimAngle || 0, facing: p.facing || 1, color: p.color || '#f97316', skin: p.skin || '#f2c99a',
    weaponKind: (() => { const w = p.save ? equippedItem(p.save, 'weapon') : null; return w ? (w.kind || 0) : 0; })(),
    atkAnim: Date.now() - (p.lastAttackAt || 0) < 220,
  };
}
function sendSnapshot(p) {
  if (!p.ws || p.ws.readyState !== 1) return;
  const zk = zoneKeyOf(p);
  const inZone = [...players.values()].filter(q => zoneKeyOf(q) === zk);
  let mobs = [];
  let vault = null;
  if (p.zone === 'dungeon') {
    const list = dungeonMobs.get(p.dungeonLevel) || [];
    mobs = list.filter(m => !m.respawnAt).map(m => ({
      id: m.id, name: m.name, isBoss: m.isBoss, kind: m.kind, x: Math.round(m.x), y: Math.round(m.y),
      hp: Math.max(0, Math.round(m.hp)), maxHp: m.maxHp, size: m.size, dmg: m.dmg, flash: m.flash > 0.3,
    }));
    const d = DUNGEONS[p.dungeonLevel - 1];
    vault = { x: d.width - 190, y: 190, level: p.dungeonLevel, hasKey: ((p.save && p.save.keys[String(p.dungeonLevel)]) || 0) > 0 };
  }
  const events = zoneEvents.get(zk) || [];
  p.ws.send(JSON.stringify({
    type: 'snapshot', zone: zk, zoneName: p.zone === 'lobby' ? 'Grand Lobby' : DUNGEONS[p.dungeonLevel - 1].name,
    dungeonLevel: p.dungeonLevel || 0,
    world: p.zone === 'lobby' ? LOBBY : (() => { const d = DUNGEONS[p.dungeonLevel - 1]; return { width: d.width, height: d.height }; })(),
    you: p.id,
    youInfo: p.isBot ? null : { hp: Math.round(p.hp), maxHp: p.maxHp, potions: p.save.potions },
    players: inZone.map(q => pubPlayer(q, p.id)),
    mobs, vault, events,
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
    ws, x: LOBBY.width / 2, y: 645, zone: 'lobby', dungeonLevel: 0,
    hp: st.maxHp, maxHp: st.maxHp, atk: st.atk, def: st.def, level: save.level,
    aimAngle: -Math.PI / 2, facing: 1, color: '#f97316', skin: skinTone(username.length * 7),
    input: { up: false, down: false, left: false, right: false, aim: null },
    lastHurt: 0, lastAttackAt: 0, lastSwing: 0, zoneCooldownUntil: 0,
  };
  addEntityProps(p, false);
  p.recalc();
  players.set(p.id, p);
  ws.send(JSON.stringify({ type: 'welcome', save, name: username, stats: st, dungeons: DUNGEONS.map(d => ({ level: d.level, name: d.name, rarity: d.rarity, rarityName: RARITIES[d.rarity], bossName: d.bossName, recLevel: d.recLevel, mobCount: d.mobCount, accent: d.accent, floor: d.floor })) }));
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
      p.zone = 'dungeon'; p.dungeonLevel = lvl;
      const d = DUNGEONS[lvl - 1];
      p.x = d.width / 2; p.y = d.height - 140;
      p.moveTarget = null;
      ws.send(JSON.stringify({ type: 'toast', text: '⚔ Entered ' + d.name + ' (Lv ' + lvl + ') — designated rarity: ' + RARITIES[d.rarity], kind: 'info' }));
      ensureBotsPerDungeon();
    } else if (msg.type === 'enterLobby') {
      if (Date.now() < p.zoneCooldownUntil) return;
      p.zoneCooldownUntil = Date.now() + 300;
      p.zone = 'lobby'; p.dungeonLevel = 0;
      p.x = LOBBY.width / 2; p.y = 645;
      ws.send(JSON.stringify({ type: 'toast', text: '🏰 Back in the Grand Lobby', kind: 'info' }));
      ensureBotsPerDungeon();
    } else if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 180);
      if (!text) return;
      broadcastChat(zoneKeyOf(p), p.name, text, '#ffd166');
    } else if (msg.type === 'usePotion') {
      if (p.save.potions > 0) {
        p.save.potions--; p.hp = Math.min(p.maxHp, p.hp + 70); p.lastHurt = 0;
        pushEvent(zoneKeyOf(p), { kind: 'heal', x: p.x, y: p.y, by: p.name, amount: 70 });
        sendSaveSync(p); persistSave(username);
      } else toastTo(p, 'No potions! Press M for the Market (30g).', 'bad');
    } else if (msg.type === 'openVault') {
      if (p.zone !== 'dungeon') return;
      const lvl = p.dungeonLevel;
      const d = DUNGEONS[lvl - 1];
      const vaultPos = { x: d.width - 190, y: 190 };
      if (dist(p, vaultPos) > 130) { toastTo(p, 'Walk closer to the Boss Vault to open it.', 'bad'); return; }
      const k = String(lvl);
      if ((p.save.keys[k] || 0) <= 0) { toastTo(p, 'Locked! You need a Boss Key for Dungeon ' + lvl + ' (25% drop from ' + d.bossName + ').', 'bad'); return; }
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
    console.log(`  Store: ${usePg ? 'Postgres (Render)' : 'local JSON file'} · ${bots.length} bots · 20 dungeons\n`);
  });
});
