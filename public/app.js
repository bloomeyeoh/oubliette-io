'use strict';
/* ================= OUBLIETTE.IO client ================= */
const $ = id => document.getElementById(id);
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
const RCOLORS = ['#a7b0ba', '#4ade80', '#38bdf8', '#c084fc', '#fbbf24', '#fb7185'];
const PACK_PRICE = [50, 120, 300, 750, 1800, 4500];
const LOBBY = { width: 1700, height: 1050 };
const WHEEL = [0, 0.5, 1.5, 0, 3, 0.5, 0, 8, 1.2, 0, 2, 0.5, 0, 4, 0.8, 0, 1.5, 0.3, 0, 12];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2 = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

/* ---------- pixel-art icon builders (SVG rects, crisp edges) ---------- */
function pxSVG(map, palette) {
  let body = '';
  for (let r = 0; r < map.length; r++) {
    const row = map[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (!ch || ch === '.') continue;
      body += `<rect x="${c}" y="${r}" width="1" height="1" fill="${palette[ch] || '#f0f'}"/>`;
    }
  }
  return `<svg viewBox="0 0 16 ${map.length}" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}
const ITEM_PIXELS = {
  sword: ["..............SS", ".............SSS", "............SSS.", "...........SSS..", "..........SSS...", ".........SSS....", "........SSS.....", ".......SSS......", "....GGGSSS......", "....BB..........", "...CBB..........", "..CBB...........", ".CBB............", "CBB............."],
  bow: ["...BBB..........", "..B...B.........", ".B.....B........", ".B......B.......", "B.......B.......", "B........B......", "B..GGGGSSSSSS...", "B........B......", "B.......B.......", "B......B........", ".B.....B........", ".B....B.........", "..B...B.........", "...BBB.........."],
  staff: [".........CCC....", "........CWWWC...", "........CWCCC...", ".........CCC....", "..........BB....", ".........BB.....", "........BB......", ".......BB.......", "......BB........", ".....BB.........", "....BB..........", "...BB...........", "...BB...........", "..BBB..........."],
  axe: ["...........SSSS.", "..........SSSSSS", ".........SSSSSSS", ".........SSSSBB.", "........BB......", ".......BB.......", "......BB........", ".....BB.........", "....BB..........", "...BB...........", "...BB...........", "..BBB..........."],
  helm: [".....CCCCCC.....", "...CCCCCCCCCC...", "..CCCCCCCCCCCC..", "..CCCkkkkkkCCC..", "..CCCCCCCCCCCC..", "..CCCCCCCCCCCC..", ".CCCCCCCCCCCCCC.", ".kkkkkkkkkkkkkk."],
  chest: ["...CC....CC.....", "..CCCCCCCCCCCC..", ".CCCCCCCCCCCCCC.", ".CCCWWCCCCCCCCC.", ".CCCCCCCCCCCCCC.", ".CCCCCCCCCCCCCC.", "..CCCCCCCCCCCC..", "...CCCCCCCCCC..."],
  shield: ["...CCCCCCCCCC...", "..CCCCCCCCCCCC..", ".CCCWWCCCCWWCCC.", ".CCCCCCCCCCCCCC.", ".CCCCCCWWCCCCCC.", "..CCCCCCCCCCCC..", "...CCCCCCCCCC...", "....CCCCCCCC...."],
  ring: [".......CC.......", "......CWWC......", ".......CC.......", "................", "....GGGGGGGG....", "...GG......GG...", "..GG........GG..", "..GG........GG..", "..GG........GG..", "...GG......GG...", "....GGGGGGGG...."],
  amulet: ["..GG........GG..", ".GG..........GG.", ".G............G.", "................", ".......CC.......", "......CWWC......", ".....CCCCCC.....", ".....CWCCC......", "......CCC......."],
};
function itemSVG(it) {
  const c = it.color || RCOLORS[it.rarity] || '#ccc';
  const palette = { C: c, W: '#f8fafc', S: '#d7e1ee', G: '#d97706', B: '#8a5a2b', k: '#0f172a' };
  let map;
  if (it.slot === 'weapon') map = [ITEM_PIXELS.sword, ITEM_PIXELS.bow, ITEM_PIXELS.staff, ITEM_PIXELS.axe][it.kind] || ITEM_PIXELS.sword;
  else if (it.slot === 'armor') map = [ITEM_PIXELS.helm, ITEM_PIXELS.chest, ITEM_PIXELS.shield][it.kind] || ITEM_PIXELS.helm;
  else map = [ITEM_PIXELS.ring, ITEM_PIXELS.amulet][it.kind] || ITEM_PIXELS.ring;
  return pxSVG(map, palette);
}
const PACK_MAP = [
  "KKKKKKKKKKKKKK",
  "KTTTTTTTTTTTTK",
  "KFTTTTTTTTTTFK",
  "KFFFFFFFFFFFFK",
  "KFFFFGGGGFFFFK",
  "KFFFGGGGGGFFFK",
  "KFFFGGWWGGFFFK",
  "KFFFFGGGGFFFFK",
  "KFFFFFGGFFFFFK",
  "KFFFFFFFFFFFFK",
  "KFLLFFLLFFLLFK",
  "KFFFFFFFFFFFFK",
  "KFLLFFLLFFLLFK",
  "KFFFFFFFFFFFFK",
  "KKKKKKKKKKKKKK",
];
const CROWN_ICON_MAP = [
  "Y..Y..Y..Y..Y.",
  "YYYYYYYYYYYYYY",
];
function packSVG(rarity, boss, big) {
  const c = RCOLORS[rarity];
  const cr = RCOLORS[rarity];
  const palette = { K: '#05070b', F: '#141a29', T: cr, G: cr, W: '#ffffff', L: shade(cr, 0.6), Y: '#fbbf24' };
  const map = boss ? [...CROWN_ICON_MAP, ...PACK_MAP] : PACK_MAP;
  let body = '';
  for (let r = 0; r < map.length; r++) {
    const row = map[r];
    for (let col = 0; col < row.length; col++) {
      const ch = row[col];
      if (ch === '.') continue;
      body += `<rect x="${col}" y="${r}" width="1" height="1" fill="${palette[ch]}"/>`;
    }
  }
  return `<svg viewBox="0 0 14 ${map.length}" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
}

/* ---------- state ---------- */
let token = localStorage.getItem('oubliette_token') || '';
let save = null, myName = localStorage.getItem('oubliette_user') || '';
let ws = null, wsClosedIntentional = false;
let snapshot = null; // {players, mobs, world, zone, you, youInfo, vault, dungeonLevel}
let DUNGEONS_META = [];
let soundOn = true, audioCtx = null, lastBeep = 0;
const keys = { up: false, down: false, left: false, right: false };
const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
let camX = 0, camY = 0, playerScreen = { x: 0, y: 0 };
let currentInteract = null;
let particles = [], dmgNums = [];
const renderPos = new Map(); // id -> {x,y,tx,ty,kind}
let attackHoldTimer = null;
let wheelRotation = 0, reflex = { running: false, pos: 0, dir: 1, timer: null };
let marketStock = [], auctions = [];
let lastRevealedItem = null;

/* ---------- audio ---------- */
function tone(f, d, type, vol, delay) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + (delay || 0);
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(vol || 0.045, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + d);
  } catch (e) {}
}
function beepHit() { const n = Date.now(); if (n - lastBeep < 110) return; lastBeep = n; tone(190 + Math.random() * 60, 0.07, 'square', 0.03); }

/* ---------- API ----------
   Backend base URL: '' (same origin, e.g. Render serving everything),
   ?server=https://your-render.onrender.com, or localStorage 'oubliette_server'.
   On GitHub Pages (static-only) it defaults to the Render service URL. */
const SERVER_BASE = (() => {
  try {
    const q = new URLSearchParams(location.search).get('server');
    if (q) return q.replace(/\/+$/, '');
    const saved = localStorage.getItem('oubliette_server');
    if (saved) return saved.replace(/\/+$/, '');
    if (location.hostname.endsWith('github.io')) return 'https://oubliette-io.onrender.com';
  } catch (e) {}
  return '';
})();
function wsBaseUrl() {
  if (!SERVER_BASE) return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  try {
    const u = new URL(SERVER_BASE);
    return (u.protocol === 'https:' ? 'wss://' : 'ws://') + u.host;
  } catch (e) { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host; }
}
async function api(path, body) {
  const res = await fetch(SERVER_BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}
function applySave(s) {
  if (!s) return;
  save = s;
  renderHUD();
  refreshOpenModals();
}

/* ---------- toasts & chat ---------- */
function toast(text, kind) {
  const box = $('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || 'info');
  el.textContent = text;
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 4200);
}
function appendChat(from, text, color) {
  const log = $('chatLog');
  const div = document.createElement('div');
  const who = document.createElement('span');
  who.className = 'who'; who.style.color = color || '#cbd5e1'; who.textContent = from + ': ';
  div.appendChild(who); div.appendChild(document.createTextNode(text));
  log.appendChild(div);
  while (log.children.length > 90) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}

/* ---------- HUD ---------- */
function xpNeed(lvl) { return Math.floor(80 * Math.pow(lvl, 1.35)); }
function equipped(sv, slot) {
  if (!sv) return null;
  const id = sv.equipped && sv.equipped[slot];
  return (sv.inventory || []).find(i => i.id === id) || null;
}
function derive(sv) {
  const w = equipped(sv, 'weapon'), a = equipped(sv, 'armor'), ac = equipped(sv, 'accessory');
  return {
    atk: 12 + sv.level * 2 + (w ? w.power : 0) + (ac ? Math.round(ac.power * 0.5) : 0),
    def: (a ? a.power * 0.55 : 0) + (ac ? ac.power * 0.2 : 0),
    maxHp: Math.round(100 + sv.level * 14 + (a ? a.power * 2.2 : 0) + (ac ? ac.power * 1.5 : 0)),
  };
}
function renderHUD() {
  if (!save) return;
  $('hudName').textContent = myName;
  $('hudLevel').textContent = 'Lv ' + save.level;
  $('hudGold').textContent = (save.gold || 0).toLocaleString();
  $('hudKills').textContent = save.kills || 0;
  $('hudBossKills').textContent = save.bossKills || 0;
  $('potionCount').textContent = save.potions || 0;
  const need = xpNeed(save.level);
  $('xpFill').style.width = clamp((save.xp / need) * 100, 0, 100) + '%';
  const packs = (save.packs || []).length;
  $('packBadge').textContent = packs;
  $('packBadge').classList.toggle('hidden', packs === 0);
  const invCount = (save.inventory || []).length;
  $('invBadge').textContent = invCount;
  $('invBadge').classList.toggle('hidden', invCount === 0);
  $('avatar').textContent = '🧙';
  updateHpBar();
}
function updateHpBar() {
  if (!save) return;
  let hp = save._hp, max = save._maxHp;
  if (snapshot && snapshot.youInfo) { hp = snapshot.youInfo.hp; max = snapshot.youInfo.maxHp; }
  if (hp == null) { const d = derive(save); hp = d.maxHp; max = d.maxHp; }
  $('hpFill').style.width = clamp((hp / max) * 100, 0, 100) + '%';
  $('hpFill').style.background = hp / max < 0.3 ? 'linear-gradient(90deg,#be123c,#fb7185)' : '';
  $('hpText').textContent = Math.round(hp) + ' / ' + max;
}

/* ---------- modals ---------- */
function openModal(id) { $(id).classList.remove('hidden'); refreshModal(id); }
function closeModal(id) { $(id).classList.add('hidden'); }
function anyModalOpen() { return document.querySelector('.modal-backdrop:not(.hidden)') || !$('packOverlay').classList.contains('hidden'); }
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal-backdrop').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) m.classList.add('hidden'); }));

function refreshModal(id) {
  if (id === 'modalDungeons') renderDungeons();
  else if (id === 'modalPacks') renderPacks();
  else if (id === 'modalInventory') renderInventory();
  else if (id === 'modalMarket') refreshMarket();
  else if (id === 'modalAuctions') refreshAuctions();
  else if (id === 'modalLeaders') refreshLeaders();
}
function refreshOpenModals() {
  if (!save) return;
  document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => refreshModal(m.id));
}

/* ---------- dungeons ---------- */
function renderDungeons() {
  const g = $('dungeonGrid');
  g.innerHTML = DUNGEONS_META.map(d => `
    <div class="dcard" style="border-color:${d.accent}">
      <div class="dnum">${d.level}</div>
      <h3>${d.name}</h3>
      <div class="meta">Level <b>${d.level}</b> · Rec. Lv <b>${d.recLevel}</b> · ${d.mobCount} mobs<br>
      Pack rarity: <span class="rar" style="color:${RCOLORS[d.rarity]}">${d.rarityName}</span> (±1 tier drops)<br>
      <span class="boss">👑 ${d.bossName}</span></div>
      <button class="enter-btn" data-enter="${d.level}">Enter Dungeon ${d.level} →</button>
    </div>`).join('');
  g.querySelectorAll('[data-enter]').forEach(b => b.addEventListener('click', () => {
    closeModal('modalDungeons'); enterDungeon(+b.dataset.enter);
  }));
}
function enterDungeon(level) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'enterDungeon', level }));
}
function enterLobby() {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'enterLobby' }));
}

/* ---------- packs ---------- */
function renderPacks() {
  const g = $('packGrid');
  const packs = (save && save.packs) || [];
  $('packEmpty').style.display = packs.length ? 'none' : '';
  g.innerHTML = packs.map(p => `
    <div class="pack-card" style="border-color:${RCOLORS[p.rarity]}">
      <div class="item-icon">${packSVG(p.rarity, p.boss)}</div>
      <div class="pname" style="color:${RCOLORS[p.rarity]}">${RARITIES[p.rarity]}${p.boss ? ' 👑 BOSS' : ''} Pack</div>
      <div class="pmeta">From Dungeon ${p.dungeon || '?'}<br>Guaranteed item of this rarity${p.boss ? ' (22% chance to upgrade a tier!)' : ''}</div>
      <div class="icard-actions"><button class="mini-btn gold" data-openpack="${p.id}">🎁 OPEN PACK</button></div>
    </div>`).join('');
  g.querySelectorAll('[data-openpack]').forEach(b => b.addEventListener('click', () => openPack(b.dataset.openpack)));
}
async function openPack(packId) {
  const pack = (save.packs || []).find(p => p.id === packId);
  if (!pack) return;
  closeModal('modalPacks');
  const ov = $('packOverlay');
  ov.classList.remove('hidden');
  $('revealPack').innerHTML = packSVG(pack.rarity, pack.boss, true);
  $('revealPack').classList.remove('hidden');
  $('revealCard').classList.add('hidden');
  $('revealActions').classList.add('hidden');
  tone(300, 0.15, 'triangle', 0.05);
  let result;
  try { result = await api('/api/packs/open', { packId }); }
  catch (e) { toast(e.message, 'bad'); ov.classList.add('hidden'); return; }
  applySave(result.save);
  lastRevealedItem = result.item;
  setTimeout(() => {
    $('revealPack').classList.add('hidden');
    const it = result.item;
    const card = $('revealCard');
    card.classList.remove('hidden');
    card.style.borderColor = it.color;
    card.innerHTML = `
      <div class="rar" style="color:${it.color};letter-spacing:2px">${it.rarityName.toUpperCase()} ${it.cat.toUpperCase()}</div>
      <div class="ricon">${itemSVG(it)}</div>
      <div class="rname">${it.name}</div>
      <div class="rmeta">Power <b style="color:#fcd34d">${it.power}</b> · from Dungeon ${it.origin}<br>Sell value ${it.value}g</div>`;
    $('revealActions').classList.remove('hidden');
    tone(660, 0.12, 'triangle', 0.06); tone(880, 0.14, 'triangle', 0.06, 0.1); tone(1320, 0.22, 'sine', 0.05, 0.2);
    $('revealEquip').style.display = save.equipped[it.slot] === it.id ? 'none' : '';
  }, 950);
}
$('revealKeep').addEventListener('click', () => { $('packOverlay').classList.add('hidden'); toast('Kept ' + lastRevealedItem.name + ' in your bag.', 'loot'); });
$('revealEquip').addEventListener('click', async () => {
  if (!lastRevealedItem) return;
  await equipItem(lastRevealedItem.id);
  $('packOverlay').classList.add('hidden');
});
$('revealSell').addEventListener('click', async () => {
  if (!lastRevealedItem) return;
  await sellItem(lastRevealedItem.id);
  $('packOverlay').classList.add('hidden');
});

/* ---------- inventory ---------- */
function itemCardHTML(it) {
  const isEq = save.equipped && save.equipped[it.slot] === it.id;
  const statLine = it.slot === 'weapon' ? '⚔ Power ' + it.power : it.slot === 'armor' ? '🛡 Power ' + it.power : '✦ Power ' + it.power;
  return `<div class="item-card" style="border-color:${it.color}">
    <div class="item-icon">${itemSVG(it)}</div>
    <div class="iname" style="color:${it.color}">${it.name}</div>
    <div class="imeta">${it.rarityName} ${it.cat}<br>${statLine} · Dungeon ${it.origin}<br>Value ${it.value}g ${isEq ? '· <b style="color:#4ade80">EQUIPPED</b>' : ''}</div>
    <div class="icard-actions">
      <button class="mini-btn" data-equip="${it.id}" ${isEq ? 'disabled' : ''}>${isEq ? 'Equipped' : 'Equip'}</button>
      <button class="mini-btn" data-sell="${it.id}" ${isEq ? 'disabled' : ''}>Sell ${Math.max(5, Math.round(it.value * 0.5))}g</button>
      <button class="mini-btn" data-auction="${it.id}" ${isEq ? 'disabled' : ''}>Auction</button>
    </div></div>`;
}
function bindItemButtons(root) {
  root.querySelectorAll('[data-equip]').forEach(b => b.addEventListener('click', () => equipItem(b.dataset.equip)));
  root.querySelectorAll('[data-sell]').forEach(b => b.addEventListener('click', () => sellItem(b.dataset.sell)));
  root.querySelectorAll('[data-auction]').forEach(b => b.addEventListener('click', () => {
    openModal('modalAuctions');
    setTimeout(() => { $('auctionItemSelect').value = b.dataset.auction; }, 60);
  }));
}
async function equipItem(itemId) {
  try {
    const r = await api('/api/inventory/equip', { itemId });
    applySave(r.save);
    const it = r.save.inventory.find(i => i.id === itemId);
    toast('Equipped ' + (it ? it.name : 'item') + '!', 'loot'); tone(520, 0.1, 'triangle', 0.05);
  } catch (e) { toast(e.message, 'bad'); }
}
async function sellItem(itemId) {
  try {
    const r = await api('/api/inventory/sell', { itemId });
    applySave(r.save); toast('Sold for ' + r.gained + 'g 🪙', 'gold');
  } catch (e) { toast(e.message, 'bad'); }
}
/* ---------- inventory (grid bag + character sheet) ---------- */
let invFilter = 'all', invSort = 'power', invSearch = '', selectedItemId = null;
async function unequipItem(slot) {
  try {
    const r = await api('/api/inventory/unequip', { slot });
    applySave(r.save);
    toast('Unequipped — item stays in your bag.', 'loot'); tone(380, 0.09, 'triangle', 0.05);
  } catch (e) { toast(e.message, 'bad'); }
}
document.querySelectorAll('[data-invfilter]').forEach(b => b.addEventListener('click', () => {
  invFilter = b.dataset.invfilter;
  document.querySelectorAll('[data-invfilter]').forEach(x => x.classList.toggle('active', x === b));
  renderInventory();
}));
$('invSort').addEventListener('change', e => { invSort = e.target.value; renderInventory(); });
$('invSearch').addEventListener('input', e => { invSearch = e.target.value.trim().toLowerCase(); renderInventory(); });
function invFilteredItems() {
  let items = [...(save.inventory || [])];
  if (invFilter === 'equipped') items = items.filter(i => save.equipped && save.equipped[i.slot] === i.id);
  else if (invFilter !== 'all') items = items.filter(i => i.slot === invFilter);
  if (invSearch) items = items.filter(i => (i.name + ' ' + i.cat + ' ' + i.rarityName).toLowerCase().includes(invSearch));
  if (invSort === 'power') items.sort((a, b) => b.power - a.power);
  else if (invSort === 'rarity') items.sort((a, b) => (b.rarity - a.rarity) || (b.power - a.power));
  else if (invSort === 'value') items.sort((a, b) => b.value - a.value);
  else if (invSort === 'name') items.sort((a, b) => a.name.localeCompare(b.name));
  else if (invSort === 'newest') items.reverse();
  return items;
}
function renderInvDetail(it) {
  const box = $('invDetail');
  if (!it) {
    box.innerHTML = '<div class="empty-note" style="border:none;padding:14px">Select an item slot to inspect it. Double-click a slot to equip or unequip.</div>';
    return;
  }
  const isEq = save.equipped && save.equipped[it.slot] === it.id;
  const current = equipped(save, it.slot);
  let cmp = '';
  if (current && current.id !== it.id) {
    const diff = it.power - current.power;
    cmp = diff > 0 ? `<span class="cmp-better">▲ +${diff} vs equipped ${current.name}</span>`
      : diff < 0 ? `<span class="cmp-worse">▼ ${diff} vs equipped ${current.name}</span>`
        : '<span class="cmp-same">Same power as equipped</span>';
  }
  const sellFor = Math.max(5, Math.round(it.value * 0.5));
  box.innerHTML = `
    <div class="d-head">
      <div class="d-icon" style="border-color:${it.color}">${itemSVG(it)}</div>
      <div>
        <div class="rar" style="color:${it.color};font-size:12px;letter-spacing:1.5px">${it.rarityName.toUpperCase()} ${it.cat.toUpperCase()}${isEq ? ' · EQUIPPED' : ''}</div>
        <div class="d-name">${it.name}</div>
        <div class="d-meta">Power <b style="color:#fcd34d">${it.power}</b> · from Dungeon ${it.origin} · value ${it.value}g ${cmp ? '<br>' + cmp : ''}</div>
      </div>
    </div>
    <div class="icard-actions">
      ${isEq
        ? `<button class="mini-btn" id="invUnequip">Unequip</button>`
        : `<button class="mini-btn gold" id="invEquip">⚔ Equip</button>
           <button class="mini-btn" id="invSell" ${isEq ? 'disabled' : ''}>Sell · ${sellFor}g</button>
           <button class="mini-btn" id="invAuction">⚖ Auction</button>`}
    </div>`;
  const eqBtn = $('invEquip'); if (eqBtn) eqBtn.addEventListener('click', () => equipItem(it.id));
  const unBtn = $('invUnequip'); if (unBtn) unBtn.addEventListener('click', () => unequipItem(it.slot));
  const sellBtn = $('invSell'); if (sellBtn) sellBtn.addEventListener('click', () => sellItem(it.id));
  const aucBtn = $('invAuction'); if (aucBtn) aucBtn.addEventListener('click', () => {
    openModal('modalAuctions');
    setTimeout(() => { $('auctionItemSelect').value = it.id; }, 60);
  });
}
function renderInventory() {
  if (!save) return;
  const d = derive(save);
  $('invStats').textContent = `ATK ${d.atk} · DEF ${Math.round(d.def)} · HP ${d.maxHp} · ${save.inventory.length} items`;
  // character sheet equipment
  const slots = [['weapon', '⚔ Weapon'], ['armor', '🛡 Armor'], ['accessory', '✦ Accessory']];
  $('equipSlots').innerHTML = slots.map(([slot, label]) => {
    const it = equipped(save, slot);
    return `<div class="slot-box ${it ? 'filled' : ''}" data-eqslot="${it ? it.id : ''}" style="${it ? 'border-color:' + it.color : ''}">
      ${it ? `<div class="item-icon">${itemSVG(it)}</div>` : ''}
      <div class="slot-text"><div class="slot-name">${label}</div>
      ${it ? `<div class="iname" style="color:${it.color}">${it.name}</div><div class="slot-unequip">Power ${it.power} · click to inspect</div>` : '<div class="ipow">— empty —</div>'}
      </div></div>`;
  }).join('');
  document.querySelectorAll('[data-eqslot]').forEach(el => el.addEventListener('click', () => {
    if (el.dataset.eqslot) { selectedItemId = el.dataset.eqslot; renderInventory(); }
  }));
  // stats
  const need = xpNeed(save.level);
  $('charStats').innerHTML = `
    <div class="stat-row"><span>⚔ Attack</span><b>${d.atk}</b></div>
    <div class="stat-row"><span>🛡 Defense</span><b>${Math.round(d.def)}</b></div>
    <div class="stat-row"><span>❤️ Max HP</span><b>${d.maxHp}</b></div>
    <div class="stat-row"><span>⭐ Level ${save.level}</span><b>${save.xp || 0}/${need} XP</b></div>
    <div class="stat-row"><span>☠ Kills</span><b>${save.kills || 0}</b></div>
    <div class="stat-row"><span>👑 Boss kills</span><b>${save.bossKills || 0}</b></div>
    <div class="stat-row"><span>🎁 Packs opened</span><b>${save.openedPacks || 0}</b></div>`;
  // consumables & keys
  const keyEntries = Object.entries(save.keys || {}).filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]);
  $('invResources').innerHTML = `
    <div class="res-row">🧪 Potions <b>×${save.potions || 0}</b><button class="mini-btn" id="invDrink" ${!save.potions ? 'disabled' : ''}>Drink (Q)</button></div>
    <div class="res-row">🎁 Unopened packs <b>${(save.packs || []).length}</b><button class="mini-btn" id="invOpenPacks">Open packs</button></div>
    <div class="res-row" style="align-items:flex-start">🔑 Boss Keys</div>
    ${keyEntries.length ? `<div class="key-chips">${keyEntries.map(([lvl, n]) => `<span class="key-chip">Lv ${lvl} ×${n}</span>`).join('')}</div>` : '<div class="res-row" style="color:#8d99ad;font-size:12px">None yet — bosses drop one 25% of the time</div>'}`;
  const drinkBtn = $('invDrink'); if (drinkBtn) drinkBtn.addEventListener('click', () => usePotion());
  const packsBtn = $('invOpenPacks'); if (packsBtn) packsBtn.addEventListener('click', () => { closeModal('modalInventory'); openModal('modalPacks'); });
  // bag grid
  const items = invFilteredItems();
  $('invCount').textContent = invFilter === 'all' && !invSearch ? `· ${items.length} items` : `· ${items.length} shown / ${save.inventory.length}`;
  if (!items.some(i => i.id === selectedItemId)) selectedItemId = items.length ? items[0].id : null;
  const g = $('invGrid');
  const emptySlots = Math.max(0, 24 - items.length);
  g.innerHTML = items.map(it => {
    const isEq = save.equipped && save.equipped[it.slot] === it.id;
    return `<button type="button" class="inv-slot ${it.id === selectedItemId ? 'selected' : ''}" data-invitem="${it.id}" title="${it.name}" style="border-color:${it.id === selectedItemId ? '#facc15' : it.color}">
      ${isEq ? '<span class="slot-eq">EQ</span>' : ''}
      ${itemSVG(it)}
      <span class="slot-power">${it.power}</span></button>`;
  }).join('') + Array.from({ length: emptySlots }, () => '<div class="inv-slot empty"><span>·</span></div>').join('');
  g.querySelectorAll('[data-invitem]').forEach(el => {
    el.addEventListener('click', () => { selectedItemId = el.dataset.invitem; renderInventory(); });
    el.addEventListener('dblclick', () => {
      selectedItemId = el.dataset.invitem;
      const it = save.inventory.find(i => i.id === selectedItemId);
      if (!it) return;
      if (save.equipped && save.equipped[it.slot] === it.id) unequipItem(it.slot);
      else equipItem(it.id);
    });
  });
  renderInvDetail(save.inventory.find(i => i.id === selectedItemId) || null);
}

/* ---------- market ---------- */
async function refreshMarket() {
  try {
    const r = await api('/api/market');
    marketStock = r.stock;
    renderMarket();
  } catch (e) { toast(e.message, 'bad'); }
}
function renderMarket() {
  const g = $('marketGrid');
  g.innerHTML = marketStock.map(s => {
    let icon, name, meta;
    if (s.kind === 'item') { icon = itemSVG(s.item); name = s.item.name; meta = `${s.item.rarityName} ${s.item.cat} · Power ${s.item.power}`; }
    else if (s.kind === 'pack') { icon = packSVG(s.rarity, false); name = RARITIES[s.rarity] + ' Pack'; meta = 'Random ' + RARITIES[s.rarity] + ' item'; }
    else if (s.kind === 'potion') { icon = '<span style="font-size:42px">🧪</span>'; name = 'Healing Potion'; meta = 'Restores 70 HP (Q)'; }
    else { icon = '<span style="font-size:42px">🔑</span>'; name = s.name; meta = 'Opens the Boss Vault in Dungeon ' + s.dungeonLevel; }
    const col = s.kind === 'item' ? s.item.color : (s.kind === 'pack' ? RCOLORS[s.rarity] : '#fbbf24');
    return `<div class="stock-card" style="border-color:${col}">
      <div class="item-icon">${icon}</div><div class="sname">${name}</div><div class="smeta">${meta}</div>
      <div class="icard-actions"><button class="mini-btn gold" data-buy="${s.id}" ${save && save.gold < s.price ? 'disabled' : ''}>Buy · ${s.price}g</button></div></div>`;
  }).join('');
  g.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await api('/api/market/buy', { stockId: b.dataset.buy });
      applySave(r.save); marketStock = r.stock; renderMarket();
      toast('Bought ' + r.bought + ' 🛒', 'gold'); tone(700, 0.09, 'triangle', 0.05);
    } catch (e) { toast(e.message, 'bad'); }
  }));
}

/* ---------- auctions ---------- */
async function refreshAuctions() {
  const mine = (save.inventory || []).filter(i => !(save.equipped && save.equipped[i.slot] === i.id));
  $('auctionItemSelect').innerHTML = mine.length
    ? mine.map(i => `<option value="${i.id}">${i.name} (${i.rarityName}, ${i.value}g value)</option>`).join('')
    : '<option value="">No listable items (equip something else first)</option>';
  try {
    const r = await api('/api/auctions');
    auctions = r.auctions;
    renderAuctions();
  } catch (e) { toast(e.message, 'bad'); }
}
function renderAuctions() {
  const list = $('auctionList');
  if (!auctions.length) { list.innerHTML = '<div class="empty-note">No listings right now. Be the first!</div>'; return; }
  list.innerHTML = auctions.map(a => `
    <div class="auction-row">
      <div class="aicon">${itemSVG(a.item)}</div>
      <div class="ainfo"><div class="aname" style="color:${a.item.color}">${a.item.name}</div>
      <div class="aseller">${a.sellerName} · ${a.item.rarityName} ${a.item.cat} · Power ${a.item.power}</div></div>
      <div class="aprice">${a.price}g</div>
      ${a.seller === myName
        ? `<button class="mini-btn" data-cancel="${a.id}" style="flex:none">Cancel</button>`
        : `<button class="mini-btn gold" data-buyauc="${a.id}" style="flex:none" ${save && save.gold < a.price ? 'disabled' : ''}>Buy</button>`}
    </div>`).join('');
  list.querySelectorAll('[data-buyauc]').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await api('/api/auctions/buy', { auctionId: b.dataset.buyauc });
      applySave(r.save); auctions = r.auctions; renderAuctions(); refreshAuctions();
      toast('Won auction: ' + r.item.name + ' 🎉', 'gold'); tone(880, 0.15, 'triangle', 0.06);
    } catch (e) { toast(e.message, 'bad'); }
  }));
  list.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await api('/api/auctions/cancel', { auctionId: b.dataset.cancel });
      applySave(r.save); auctions = r.auctions; renderAuctions();
      toast('Listing cancelled — item back in your bag.');
    } catch (e) { toast(e.message, 'bad'); }
  }));
}
$('btnListItem').addEventListener('click', async () => {
  const itemId = $('auctionItemSelect').value;
  const price = Math.floor(Number($('auctionPrice').value) || 0);
  if (!itemId) return toast('Pick an item first.', 'bad');
  if (price < 10) return toast('Price must be at least 10g.', 'bad');
  try {
    const r = await api('/api/auctions', { itemId, price });
    applySave(r.save); auctions = r.auctions; renderAuctions(); refreshAuctions();
    toast('Listed for ' + price + 'g at auction ⚖', 'gold');
  } catch (e) { toast(e.message, 'bad'); }
});

/* ---------- leaders ---------- */
async function refreshLeaders() {
  try {
    const r = await api('/api/leaderboard');
    $('leaderList').innerHTML = r.leaders.map((l, i) => `
      <div class="leader-row"><div class="rank">#${i + 1}</div><div class="lname">${escapeHtml(l.name)}</div>
      <div class="lstat">Lv ${l.level} · ☠ ${l.kills} · 👑 ${l.bossKills} · 🪙 ${Number(l.gold).toLocaleString()}</div></div>`).join('');
  } catch (e) { $('leaderList').innerHTML = '<div class="empty-note">Couldn\u2019t load rankings.</div>'; }
}
function escapeHtml(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

/* ---------- minigames ---------- */
document.querySelectorAll('.gtab').forEach(t => t.addEventListener('click', () => {
  document.querySelectorAll('.gtab').forEach(x => x.classList.remove('active'));
  t.classList.add('active');
  document.querySelectorAll('.game-pane').forEach(p => p.classList.add('hidden'));
  $('pane-' + t.dataset.game).classList.remove('hidden');
  if (t.dataset.game === 'wheel') drawWheel(wheelRotation);
}));
const WHEEL_COLORS = ['#7f1d1d', '#14532d', '#854d0e', '#1e3a5f', '#581c87', '#9a3412'];
function drawWheel(rot) {
  const cv = $('wheelCanvas'); if (!cv) return;
  const ctx = cv.getContext('2d');
  const cx = 150, cy = 150, R = 142;
  ctx.clearRect(0, 0, 300, 300);
  const seg = (Math.PI * 2) / WHEEL.length;
  for (let i = 0; i < WHEEL.length; i++) {
    const a0 = rot + i * seg - Math.PI / 2, a1 = a0 + seg;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
    ctx.fillStyle = WHEEL[i] >= 8 ? '#f59e0b' : WHEEL[i] === 0 ? '#31363f' : WHEEL_COLORS[i % WHEEL_COLORS.length];
    ctx.fill(); ctx.strokeStyle = '#0b0e15'; ctx.lineWidth = 2; ctx.stroke();
    const mid = (a0 + a1) / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(mid) * (R - 26), cy + Math.sin(mid) * (R - 26));
    ctx.rotate(mid + Math.PI / 2);
    ctx.fillStyle = WHEEL[i] >= 8 ? '#451a03' : '#e8ecf1';
    ctx.font = 'bold 13px Segoe UI'; ctx.textAlign = 'center';
    ctx.fillText(WHEEL[i] === 0 ? '✕' : '×' + WHEEL[i], 0, 4);
    ctx.restore();
  }
  // pointer
  ctx.beginPath(); ctx.moveTo(cx - 14, 4); ctx.lineTo(cx + 14, 4); ctx.lineTo(cx, 30); ctx.closePath();
  ctx.fillStyle = '#f8fafc'; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 24, 0, 7); ctx.fillStyle = '#1f2735'; ctx.fill(); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fcd34d'; ctx.font = 'bold 11px Segoe UI'; ctx.textAlign = 'center'; ctx.fillText('OUBLIETTE', cx, cy + 4);
}
drawWheel(0);
$('btnSpin').addEventListener('click', async () => {
  const bet = Math.floor(Number($('wheelBet').value) || 0);
  const btn = $('btnSpin'); btn.disabled = true;
  $('wheelResult').textContent = 'Spinning…'; $('wheelResult').className = 'game-result';
  let r;
  try { r = await api('/api/gamble', { game: 'wheel', bet }); }
  catch (e) { $('wheelResult').textContent = e.message; $('wheelResult').className = 'game-result lose'; btn.disabled = false; return; }
  applySave(r.save);
  const segA = (Math.PI * 2) / WHEEL.length;
  const targetMod = -segA * (r.segment + 0.5); // segment centre lands at pointer (top)
  const curMod = ((wheelRotation % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  let delta = ((targetMod - curMod) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const start = wheelRotation, end = start + Math.PI * 10 + delta;
  const t0 = performance.now(), dur = 2700;
  (function anim(t) {
    const p = clamp((t - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    wheelRotation = start + (end - start) * e;
    drawWheel(wheelRotation);
    if (p < 1) requestAnimationFrame(anim);
    else {
      btn.disabled = false;
      const win = r.net > 0;
      $('wheelResult').textContent = r.mult === 0 ? `Landed on ×0 — lost ${bet}g.` : `×${r.mult}! Payout ${r.payout}g (${r.net >= 0 ? '+' : ''}${r.net}g)`;
      $('wheelResult').className = 'game-result ' + (win ? 'win' : r.net === 0 ? '' : 'lose');
      if (win) { tone(880, 0.15, 'triangle', 0.06); tone(1174, 0.2, 'triangle', 0.06, 0.12); }
    }
  })(t0);
});
// dice
let diceChoice = 'seven';
document.querySelectorAll('.choice').forEach(c => c.addEventListener('click', () => {
  document.querySelectorAll('.choice').forEach(x => x.classList.remove('sel'));
  c.classList.add('sel'); diceChoice = c.dataset.choice;
}));
const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
$('btnDice').addEventListener('click', async () => {
  const bet = Math.floor(Number($('diceBet').value) || 0);
  const btn = $('btnDice'); btn.disabled = true;
  $('diceResult').textContent = 'Rolling…';
  let r;
  try { r = await api('/api/gamble', { game: 'dice', bet, choice: diceChoice }); }
  catch (e) { $('diceResult').textContent = e.message; $('diceResult').className = 'game-result lose'; btn.disabled = false; return; }
  applySave(r.save);
  const spin = setInterval(() => { $('die1').textContent = DICE_FACES[irndC(0, 5)]; $('die2').textContent = DICE_FACES[irndC(0, 5)]; }, 80);
  setTimeout(() => {
    clearInterval(spin);
    $('die1').textContent = DICE_FACES[r.dice[0] - 1]; $('die2').textContent = DICE_FACES[r.dice[1] - 1];
    btn.disabled = false;
    $('diceResult').textContent = r.win ? `Rolled ${r.sum} — WIN! Payout ${r.payout}g (+${r.net}g)` : `Rolled ${r.sum} (${r.dice[0]}+${r.dice[1]}) — lost ${bet}g.`;
    $('diceResult').className = 'game-result ' + (r.win ? 'win' : 'lose');
    if (r.win) tone(880, 0.15, 'triangle', 0.06);
  }, 650);
});
function irndC(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
// reflex
$('btnReflexStart').addEventListener('click', () => {
  if (reflex.running) return;
  reflex.running = true; reflex.pos = 0; reflex.dir = 1;
  $('btnReflexStart').disabled = true; $('btnReflexStop').disabled = false;
  $('reflexResult').textContent = 'Go! STOP in the gold zone (46–54)…'; $('reflexResult').className = 'game-result';
  let last = performance.now();
  reflex.timer = setInterval(() => {
    const now = performance.now(), dt = Math.min(50, now - last) / 1000; last = now;
    reflex.pos += reflex.dir * dt * 105;
    if (reflex.pos >= 100) { reflex.pos = 100; reflex.dir = -1; }
    if (reflex.pos <= 0) { reflex.pos = 0; reflex.dir = 1; }
    $('reflexMarker').style.left = reflex.pos + '%';
  }, 16);
});
$('btnReflexStop').addEventListener('click', async () => {
  if (!reflex.running) return;
  clearInterval(reflex.timer); reflex.running = false;
  $('btnReflexStart').disabled = false; $('btnReflexStop').disabled = true;
  const bet = Math.floor(Number($('reflexBet').value) || 0);
  try {
    const r = await api('/api/gamble', { game: 'reflex', bet, stopPos: Math.round(reflex.pos) });
    applySave(r.save);
    $('reflexResult').textContent = `${r.zone} at ${r.pos} — ` + (r.payout ? `payout ${r.payout}g (${r.net >= 0 ? '+' : ''}${r.net}g)` : `lost ${bet}g`);
    $('reflexResult').className = 'game-result ' + (r.net > 0 ? 'win' : r.net === 0 ? '' : 'lose');
    if (r.net > 0) tone(1046, 0.18, 'triangle', 0.06);
  } catch (e) { $('reflexResult').textContent = e.message; $('reflexResult').className = 'game-result lose'; }
});

/* ---------- top buttons ---------- */
$('btnDungeons').addEventListener('click', () => openModal('modalDungeons'));
$('btnPacks').addEventListener('click', () => openModal('modalPacks'));
$('btnInventory').addEventListener('click', () => openModal('modalInventory'));
$('btnMarket').addEventListener('click', () => openModal('modalMarket'));
$('btnAuctions').addEventListener('click', () => openModal('modalAuctions'));
$('btnGames').addEventListener('click', () => { openModal('modalGames'); drawWheel(wheelRotation); });
$('btnLeaders').addEventListener('click', () => openModal('modalLeaders'));
$('btnHelp').addEventListener('click', () => openModal('modalHelp'));
$('btnLobby').addEventListener('click', () => enterLobby());
$('btnPotion').addEventListener('click', () => usePotion());
$('btnSound').addEventListener('click', () => { soundOn = !soundOn; $('btnSound').textContent = soundOn ? '🔊' : '🔇'; });
$('btnLogout').addEventListener('click', () => {
  wsClosedIntentional = true;
  if (ws) try { ws.close(); } catch (e) {}
  token = ''; myName = ''; save = null; snapshot = null;
  localStorage.removeItem('oubliette_token'); localStorage.removeItem('oubliette_user');
  $('hud').classList.add('hidden'); $('authScreen').classList.remove('hidden');
  $('chatLog').innerHTML = '';
});
function usePotion() {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'usePotion' }));
}

/* ---------- auth ---------- */
let authMode = 'login';
function setAuthMode(m) {
  authMode = m;
  $('tabLogin').classList.toggle('active', m === 'login');
  $('tabSignup').classList.toggle('active', m === 'signup');
  $('authSubmit').textContent = m === 'login' ? 'Enter the Oubliette ⚔' : 'Create account & enter ⚔';
  $('authError').textContent = '';
}
$('tabLogin').addEventListener('click', () => setAuthMode('login'));
$('tabSignup').addEventListener('click', () => setAuthMode('signup'));
$('authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const username = $('authUser').value.trim(), password = $('authPass').value;
  $('authError').textContent = '';
  try {
    const r = await api(authMode === 'login' ? '/api/auth/login' : '/api/auth/register', { username, password });
    enterGame(r.token, r.username, r.save);
  } catch (err) { $('authError').textContent = err.message; }
});
if ($('serverUrlInput')) $('serverUrlInput').value = SERVER_BASE;
$('btnServerUrl').addEventListener('click', () => {
  const v = $('serverUrlInput').value.trim().replace(/\/+$/, '');
  try {
    if (v) localStorage.setItem('oubliette_server', v); else localStorage.removeItem('oubliette_server');
  } catch (e) {}
  location.reload();
});
$('btnGuest').addEventListener('click', async () => {
  const username = 'Guest' + Math.floor(1000 + Math.random() * 9000);
  try {
    const r = await api('/api/auth/register', { username, password: 'guest' + Date.now() });
    enterGame(r.token, r.username, r.save);
  } catch (err) {
    try { const r2 = await api('/api/auth/login', { username, password: 'guest' }); enterGame(r2.token, r2.username, r2.save); }
    catch (e2) { $('authError').textContent = err.message; }
  }
});
function enterGame(tok, username, sv) {
  token = tok; myName = username;
  localStorage.setItem('oubliette_token', tok);
  localStorage.setItem('oubliette_user', username);
  $('authScreen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  applySave(sv);
  connectWS();
  toast('Welcome to the Oubliette, ' + username + '! 🎁 You start with 2 packs — press 🎁 Packs.', 'loot');
  if (!localStorage.getItem('oubliette_seen_help')) { openModal('modalHelp'); localStorage.setItem('oubliette_seen_help', '1'); }
}

/* ---------- websocket ---------- */
function connectWS() {
  if (ws) try { ws.close(); } catch (e) {}
  wsClosedIntentional = false;
  ws = new WebSocket(wsBaseUrl() + '/ws?token=' + encodeURIComponent(token));
  ws.onmessage = ev => {
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.type === 'welcome') {
      applySave(msg.save);
      DUNGEONS_META = msg.dungeons || DUNGEONS_META;
      renderDungeons();
    } else if (msg.type === 'snapshot') {
      snapshot = msg;
      processEvents(msg.events || []);
      updateHpBar();
      const inDungeon = msg.zone !== 'lobby';
      $('btnLobby').classList.toggle('hidden', !inDungeon);
      $('zoneTitle').textContent = msg.zoneName;
      const dMeta = DUNGEONS_META[msg.dungeonLevel - 1];
      $('zoneSub').textContent = inDungeon && dMeta
        ? `Dungeon ${msg.dungeonLevel} · ${dMeta.rarityName} packs · Boss: ${dMeta.bossName}`
        : (msg.players.length > 1 ? 'Walk to a portal below, or click a stall' : 'The lobby');
      const botsHere = msg.players.filter(p => p.isBot).length;
      const humansHere = msg.players.filter(p => !p.isBot).length;
      $('zoneStats').innerHTML = `👥 ${humansHere} player${humansHere === 1 ? '' : 's'} · 🤖 ${botsHere} bots<br>☠ ${msg.mobs.filter(m => !m.isBoss).length} mobs alive`;
    } else if (msg.type === 'saveSync') {
      applySave(msg.save);
    } else if (msg.type === 'toast') {
      toast(msg.text, msg.kind);
      if (msg.kind === 'gold') tone(740, 0.12, 'triangle', 0.05);
    } else if (msg.type === 'chat') {
      appendChat(msg.from, msg.text, msg.color);
    }
  };
  ws.onclose = () => {
    if (!wsClosedIntentional && token) {
      toast('Connection lost — reconnecting…', 'bad');
      setTimeout(() => { if (token && !wsClosedIntentional) connectWS(); }, 1800);
    }
  };
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
}
setInterval(() => {
  if (!ws || ws.readyState !== 1 || !snapshot) return;
  const typing = isTyping();
  const aim = Math.atan2(mouse.y - playerScreen.y, mouse.x - playerScreen.x);
  ws.send(JSON.stringify({
    type: 'input',
    up: typing ? false : keys.up, down: typing ? false : keys.down,
    left: typing ? false : keys.left, right: typing ? false : keys.right,
    aim,
  }));
}, 50);

/* ---------- snapshot events -> particles ---------- */
function burst(x, y, color, n, spd) {
  if (particles.length > 360) return; // hard cap: prevents particle-overload death spiral at low FPS
  for (let i = 0; i < (n || 10); i++) {
    const a = Math.random() * Math.PI * 2, s = (spd || 120) * (0.3 + Math.random());
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.55 + Math.random() * 0.4, t: 0, color, r: 2 + Math.random() * 3 });
  }
}
function floatText(x, y, text, color, big) {
  dmgNums.push({ x: x + (Math.random() * 20 - 10), y, text, color, t: 0, life: big ? 1.6 : 0.9, big: !!big });
  if (dmgNums.length > 40) dmgNums.shift();
}
function processEvents(events) {
  if (!snapshot) return;
  for (const ev of events) {
    // cull visual effects for fights happening off-screen (bots brawling across the dungeon)
    if (typeof ev.x === 'number' && (ev.x < camX - 90 || ev.x > camX + innerWidth + 90 || ev.y < camY - 90 || ev.y > camY + innerHeight + 90)) continue;
    if (ev.kind === 'hit') {
      burst(ev.x, ev.y - 10, ev.crit ? '#fbbf24' : '#e2e8f0', ev.crit ? 12 : 6, 150);
      floatText(ev.x, ev.y - 34, '-' + ev.dmg + (ev.crit ? '!' : ''), ev.crit ? '#fbbf24' : '#f8fafc', ev.crit);
      beepHit();
    } else if (ev.kind === 'kill') {
      const col = RCOLORS[ev.packRarity != null ? ev.packRarity : 0];
      burst(ev.x, ev.y, ev.isBoss ? '#f59e0b' : col, ev.isBoss ? 42 : 20, 240);
      floatText(ev.x, ev.y - 44, (ev.isBoss ? '👑 ' : '☠ ') + ev.name, ev.isBoss ? '#fcd34d' : col, ev.isBoss);
      if (ev.packRarity != null) floatText(ev.x, ev.y - 66, '🎁 ' + RARITIES[ev.packRarity] + ' Pack', col, false);
      tone(ev.isBoss ? 392 : 520, 0.18, 'triangle', 0.06, 0); tone(ev.isBoss ? 784 : 780, 0.22, 'triangle', 0.05, 0.09);
    } else if (ev.kind === 'playerHit') {
      burst(ev.x, ev.y - 12, '#fb7185', 7, 160);
      floatText(ev.x, ev.y - 40, '-' + ev.dmg, '#fda4af', false);
    } else if (ev.kind === 'heal') {
      floatText(ev.x, ev.y - 44, '+' + ev.amount + ' ❤', '#4ade80', false);
      burst(ev.x, ev.y - 16, '#4ade80', 10, 90);
    } else if (ev.kind === 'levelup') {
      burst(ev.x, ev.y - 20, '#facc15', 36, 260);
      floatText(ev.x, ev.y - 60, '✨ LEVEL UP!', '#facc15', true);
      tone(523, 0.12, 'triangle', 0.06); tone(659, 0.12, 'triangle', 0.06, 0.1); tone(784, 0.25, 'triangle', 0.06, 0.2);
    } else if (ev.kind === 'spawn') {
      burst(ev.x, ev.y, '#a78bfa', 8, 70);
    } else if (ev.kind === 'vaultOpen') {
      burst(ev.x, ev.y - 16, '#fbbf24', 40, 280);
      floatText(ev.x, ev.y - 60, '🔐 VAULT OPEN!', '#fbbf24', true);
    } else if (ev.kind === 'death') {
      burst(ev.x, ev.y, '#f43f5e', 16, 180);
    } else if (ev.kind === 'swing') {
      const a = ev.angle || 0;
      particles.push({ x: ev.x + Math.cos(a) * 34, y: ev.y + Math.sin(a) * 34, vx: Math.cos(a) * 60, vy: Math.sin(a) * 60, life: 0.18, t: 0, color: '#e2e8f0', r: 3 });
    }
  }
}

/* ---------- chat ---------- */
function sendChat() {
  const v = $('chatInput').value.trim();
  if (!v || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'chat', text: v }));
  $('chatInput').value = '';
  $('chatInput').blur();
}
$('chatSend').addEventListener('click', sendChat);
$('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(); } });
function isTyping() {
  const t = document.activeElement;
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
}

/* ---------- canvas & input ---------- */
const canvas = $('gameCanvas'), ctx = canvas.getContext('2d');
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); resize();

const STANDS = {
  market: { x: 320, y: 270, label: 'MARKET', icon: '🏪', color: '#fb923c' },
  auctions: { x: 850, y: 225, label: 'AUCTIONS', icon: '⚖', color: '#facc15' },
  games: { x: 1380, y: 270, label: 'MINIGAMES', icon: '🎲', color: '#e879f9' },
  packs: { x: 850, y: 500, label: 'PACK SHRINE', icon: '🎁', color: '#a78bfa' },
};
function portalPos(level) {
  const col = (level - 1) % 10, row = Math.floor((level - 1) / 10);
  return { x: 215 + col * 142, y: row === 0 ? 728 : 885 };
}
function worldMouse() { return { x: mouse.x + camX, y: mouse.y + camY }; }
function aimAngleNow() { return Math.atan2(mouse.y - playerScreen.y, mouse.x - playerScreen.x); }
function doAttack() {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'attack', aim: aimAngleNow() }));
}
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
function handleCanvasTap() {
  const wm = worldMouse();
  // clickable interactables first; returns true if the tap was consumed
  if (currentInteract && dist2(wm.x, wm.y, currentInteract.x, currentInteract.y) < 95) { triggerInteract(); return true; }
  if (snapshot && snapshot.zone === 'lobby') {
    for (const [k, s] of Object.entries(STANDS)) if (dist2(wm.x, wm.y, s.x, s.y) < 115) { openStand(k); return true; }
    for (let l = 1; l <= 20; l++) { const p = portalPos(l); if (dist2(wm.x, wm.y, p.x, p.y) < 62) { enterDungeon(l); return true; } }
  }
  if (snapshot && snapshot.zone !== 'lobby') {
    const d = DUNGEONS_META[snapshot.dungeonLevel - 1];
    if (d) {
      const ret = { x: snapshot.world.width / 2, y: snapshot.world.height - 140 };
      if (dist2(wm.x, wm.y, ret.x, ret.y) < 75) { enterLobby(); return true; }
      if (snapshot.vault && dist2(wm.x, wm.y, snapshot.vault.x, snapshot.vault.y) < 95) { openVault(); return true; }
    }
  }
  return false;
}
canvas.addEventListener('mousedown', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true;
  if (!save || !$('authScreen').classList.contains('hidden')) return;
  if (anyModalOpen()) return;
  if (handleCanvasTap()) return;
  doAttack();
  clearInterval(attackHoldTimer);
  attackHoldTimer = setInterval(doAttack, 240);
});
addEventListener('mouseup', () => { mouse.down = false; clearInterval(attackHoldTimer); });

/* ---------- touch controls: left-half virtual joystick, right-half tap/hold attack ---------- */
let joy = null, touchAttacking = false;
function joyStickUpdate(e) {
  if (!joy) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const len = Math.hypot(dx, dy), max = 44;
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  keys.up = dy < -16; keys.down = dy > 16; keys.left = dx < -16; keys.right = dx > 16;
  const st = $('joyStick');
  if (st) st.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
}
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  e.preventDefault();
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true;
  if (!save || !$('authScreen').classList.contains('hidden') || anyModalOpen()) return;
  if (e.clientX < innerWidth * 0.55) {
    joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, t0: Date.now() };
    const b = $('joyBase');
    b.classList.remove('hidden'); b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px';
    joyStickUpdate(e);
  } else {
    if (handleCanvasTap()) return;
    touchAttacking = true;
    doAttack();
    clearInterval(attackHoldTimer);
    attackHoldTimer = setInterval(doAttack, 240);
  }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch' || !joy || e.pointerId !== joy.id) return;
  mouse.x = e.clientX; mouse.y = e.clientY;
  joyStickUpdate(e);
});
function endTouch(e) {
  if (e.pointerType !== 'touch') return;
  if (joy && e.pointerId === joy.id) {
    const wasTap = Date.now() - joy.t0 < 260 && Math.hypot(e.clientX - joy.ox, e.clientY - joy.oy) < 14;
    joy = null;
    keys.up = keys.down = keys.left = keys.right = false;
    $('joyBase').classList.add('hidden');
    const st = $('joyStick'); if (st) st.style.transform = 'translate(-50%,-50%)';
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (wasTap && save && !anyModalOpen()) handleCanvasTap();
  }
  if (touchAttacking) { touchAttacking = false; clearInterval(attackHoldTimer); }
  mouse.down = false;
}
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
function openStand(k) {
  if (k === 'market') openModal('modalMarket');
  else if (k === 'auctions') openModal('modalAuctions');
  else if (k === 'games') openModal('modalGames');
  else if (k === 'packs') openModal('modalPacks');
}
function openVault() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'openVault' })); }
function triggerInteract() {
  if (!currentInteract) return;
  const a = currentInteract;
  if (a.type === 'portal') enterDungeon(a.level);
  else if (a.type === 'stand') openStand(a.key);
  else if (a.type === 'lobby') enterLobby();
  else if (a.type === 'vault') openVault();
}
addEventListener('keydown', e => {
  if (isTyping()) {
    if (e.key === 'Escape') document.activeElement.blur();
    return;
  }
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'w' || k === 'arrowup') keys.up = true;
  if (k === 's' || k === 'arrowdown') keys.down = true;
  if (k === 'a' || k === 'arrowleft') keys.left = true;
  if (k === 'd' || k === 'arrowright') keys.right = true;
  if (e.code === 'Space') { doAttack(); }
  if (k === 'e') triggerInteract();
  if (k === 'q') usePotion();
  if (k === 'm') { if ($('modalMarket').classList.contains('hidden')) openModal('modalMarket'); else closeModal('modalMarket'); }
  if (k === 'i') { if ($('modalInventory').classList.contains('hidden')) openModal('modalInventory'); else closeModal('modalInventory'); }
  if (k === 'b') { if (snapshot && snapshot.zone !== 'lobby') enterLobby(); }
  if (k === 'enter') { $('chatInput').focus(); }
  if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => m.classList.add('hidden'));
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'arrowup') keys.up = false;
  if (k === 's' || k === 'arrowdown') keys.down = false;
  if (k === 'a' || k === 'arrowleft') keys.left = false;
  if (k === 'd' || k === 'arrowright') keys.right = false;
});

/* ---------- seeded props ---------- */
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const propsCache = new Map();
function getProps(zoneKey, w, h, seed, count) {
  const key = zoneKey + ':' + w + 'x' + h;
  if (propsCache.has(key)) return propsCache.get(key);
  const r = mulberry(seed);
  const arr = [];
  for (let i = 0; i < count; i++) arr.push({ x: 70 + r() * (w - 140), y: 70 + r() * (h - 140), s: 0.6 + r() * 1.3, kind: Math.floor(r() * 3), rot: r() * Math.PI * 2 });
  propsCache.set(key, arr);
  return arr;
}
function hashId(id) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h); }

/* ---------- drawing helpers ---------- */
function poly(points, fill, stroke, lw) {
  ctx.beginPath();
  points.forEach((p, i) => i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
}
function circle(x, y, r, fill, stroke, lw) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
}
function label(text, x, y, size, color, weight) {
  ctx.font = `${weight || 700} ${size}px "Courier New", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(3,4,8,.85)';
  ctx.fillText(text, Math.round(x) + 2, Math.round(y) + 2);
  ctx.fillStyle = color || '#fff';
  ctx.fillText(text, Math.round(x), Math.round(y));
}
function shadow(x, y, r) {
  // stepped pixel shadow: stacked shrinking rects
  for (let i = 0; i < 3; i++) {
    const w = r * 2 * (1 - i * 0.22);
    ctx.globalAlpha = 0.32 - i * 0.07;
    ctx.fillStyle = '#000';
    ctx.fillRect(Math.round(x - w / 2), Math.round(y + r * 0.55 + i * 3), Math.round(w), 4);
  }
  ctx.globalAlpha = 1;
}
function hpBar(x, y, w, frac, color) {
  const fw = Math.round(clamp(frac, 0, 1) * w / 2) * 2; // snap fill to 2px pixels
  ctx.fillStyle = '#05070b'; ctx.fillRect(Math.round(x - w / 2 - 2), Math.round(y - 2), w + 4, 9);
  ctx.fillStyle = '#3f1d24'; ctx.fillRect(Math.round(x - w / 2), Math.round(y), w, 5);
  ctx.fillStyle = color || '#4ade80';
  ctx.fillRect(Math.round(x - w / 2), Math.round(y), fw, 5);
}
function drawPortal(x, y, r, color, level, t, sub) {
  shadow(x, y + r * 0.4, r);
  const step = Math.floor(t / 180); // quantized rotation = chunky pixel animation
  for (let ring = 0; ring < 3; ring++) {
    const rr = r - ring * 10, n = 10 + ring * 4, off = step * 0.16 * (ring % 2 ? -1.3 : 1);
    const sq = ring === 0 ? 6 : 5;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      const px = Math.round((x + Math.cos(a) * rr) / 3) * 3, py = Math.round((y + Math.sin(a) * rr * 0.82) / 3) * 3;
      ctx.globalAlpha = 0.95 - ring * 0.22;
      pxRect(px - sq / 2, py - sq / 2, sq, sq, color);
    }
  }
  ctx.globalAlpha = 1;
  // stepped pixel glow core
  pxRect(x - r * 0.34, y - r * 0.26, r * 0.68, r * 0.52, color, 0.35);
  pxRect(x - r * 0.2, y - r * 0.16, r * 0.4, r * 0.32, color, 0.75);
  pxRect(x - r * 0.09, y - r * 0.07, r * 0.18, r * 0.14, '#ffffff', 0.95);
  // orbiting sparkle pixels
  for (let i = 0; i < 3; i++) {
    const a = step * 0.5 + i * 2.1;
    pxRect(x + Math.cos(a) * r * 0.55 - 2, y + Math.sin(a) * r * 0.45 - 2, 4, 4, '#ffffff', 0.8);
  }
  if (level != null) {
    const bx = x - 16, by = y - r - 30;
    pxRect(bx, by, 32, 27, color);
    pxRect(bx + 3, by + 3, 26, 21, '#0a0c12');
    label(String(level), x, by + 19, 15, '#fff', 900);
  }
  if (sub) label(sub, x, y + r + 20, 12, '#cbd5e1', 800);
}
function drawStall(s, t) {
  const { x, y, color, label: text, icon } = s;
  shadow(x, y + 44, 62);
  // stepped pixel tent roof: rows widen downward, alternating stripe blocks
  for (let row = 0; row < 5; row++) {
    const wRow = 44 + row * 22, yRow = y - 60 + row * 10;
    const segs = Math.max(2, Math.round(wRow / 11));
    const segW = wRow / segs;
    for (let i = 0; i < segs; i++) {
      pxRect(x - wRow / 2 + i * segW, yRow, segW + 0.6, 10, (i + row) % 2 ? '#f1f5f9' : color);
    }
  }
  // valance
  pxRect(x - 66, y - 12, 132, 12, color);
  for (let i = 0; i < 12; i++) pxRect(x - 66 + i * 11, y, 11, 6, i % 2 ? '#f1f5f9' : color);
  // posts
  pxRect(x - 60, y - 6, 7, 48, '#5b3a1a'); pxRect(x + 53, y - 6, 7, 48, '#5b3a1a');
  // counter: plank rows
  pxRect(x - 62, y + 16, 124, 8, '#a16207');
  pxRect(x - 58, y + 24, 116, 28, '#7c4a21');
  pxRect(x - 58, y + 33, 116, 3, '#5b3a1a'); pxRect(x - 58, y + 43, 116, 3, '#5b3a1a');
  // pixel sign badge
  pxRect(x - 19, y - 17, 38, 38, color);
  pxRect(x - 16, y - 14, 32, 32, '#0a0c12');
  ctx.font = '17px serif'; ctx.textAlign = 'center'; ctx.fillText(icon, x, y + 8);
  label(text, x, y + 74, 14, color, 900);
  const bob = (Math.floor(t / 300 + x) % 2) * 3;
  pxRect(x - 7, y - 76 + bob, 14, 5, color); pxRect(x - 4, y - 71 + bob, 8, 5, color); pxRect(x - 1, y - 66 + bob, 3, 5, color);
}
function drawPlayer(p, rp, t, isYou) {
  const { x, y } = rp;
  shadow(x, y + 6, 19);
  const moving = Math.abs(Math.sin(t * 0.012 + rp.x * 0.05)) > 0.25;
  const bob = moving ? (Math.floor(t / 150) % 2) * -2 : 0;
  const flip = (p.facing || 1) < 0;
  const pal = {
    H: p.color, h: shade(p.color, 0.55), c: shade(p.color, 0.32),
    S: p.skin || '#f2c99a', E: '#101623', B: '#92400e',
  };
  const spr = drawSprite(PLAYER_MAP, pal, x, y - 4 + bob, 2.6, flip);
  // pixel weapon toward aim (kind comes from equipped item)
  const a = p.aim || 0;
  const wmap = WEAPON_MAPS[clamp(p.weaponKind || 0, 0, 3)] || SWORD_MAP;
  const hx = x + Math.cos(a) * 13, hy = y - 2 + Math.sin(a) * 8 + bob;
  ctx.save(); ctx.translate(Math.round(hx), Math.round(hy)); ctx.rotate(a);
  drawSpriteXY(wmap, { S: '#d7e1ee', G: '#d97706', B: '#8a5a2b', C: p.color, W: '#ffffff' }, 0, 0, 2.1);
  ctx.restore();
  if (p.atkAnim) {
    // stepped pixel swoosh squares along the swing arc
    for (let i = 0; i < 7; i++) {
      const ang = a - 0.85 + i * 0.22;
      pxRect(x + Math.cos(ang) * 47 - 3, y + Math.sin(ang) * 47 - 3, 6, 6, '#fbbf24', 0.55 + i * 0.05);
    }
  }
  if (isYou) {
    const bobY = (Math.floor(t / 260) % 2) * 3;
    pxRect(x - 8, y - 56 + bobY, 16, 5, '#fbbf24');
    pxRect(x - 5, y - 51 + bobY, 10, 5, '#fbbf24');
    pxRect(x - 2, y - 46 + bobY, 4, 5, '#fbbf24');
  }
  label(p.name, x, y - 42, isYou ? 13 : 11.5, isYou ? '#fcd34d' : '#e2e8f0', 800);
  if (p.isBot) label('BOT', x, y - 54, 9, '#7dd3fc', 900);
  if (p.hp < p.maxHp) hpBar(x, y - 36, 44, p.hp / p.maxHp, p.isBot ? '#7dd3fc' : '#4ade80');
  void spr;
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = clamp(Math.round(r * f), 0, 255); g = clamp(Math.round(g * f), 0, 255); b = clamp(Math.round(b * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

/* ================= PIXEL ART SPRITES ================= */
const PLAYER_MAP = [
  ".....hhhhhh.....",
  "....hhhhhhhh....",
  "...hhHHHHHHhh...",
  "...hHHHHHHHHh...",
  "...hHSSSSSSHh...",
  "...hSESSSSESh...",
  "...hSSSSSSSh....",
  "....hhSSSShh....",
  "..HHHhhhhhhHHH..",
  "..HHHHHHHHHHHH..",
  ".HHHHHHHHHHHHHH.",
  ".HHHHHBBBBHHHHH.",
  ".HHHHHHHHHHHHHH.",
  ".HHhhhhhhhhhHHH.",
  "..HHHHHHHHHHHH..",
  "..chhhhhhhhhc...",
  "..cc........cc..",
];
const SWORD_MAP = [
  ".............SS",
  "............SSS",
  ".BBBGGSSSSSSSS",
  "............SSS",
  ".............SS",
];
const BOW_MAP = [
  "..BB........",
  ".B..B.......",
  "B....B......",
  "B.....B.....",
  "B......B....",
  "B.......B...",
  "BBBGGGGSSSSS",
  "B.......B...",
  "B......B....",
  "B.....B.....",
  "B....B......",
  ".B..B.......",
  "..BB........",
];
const STAFF_MAP = [
  "........CCC...",
  ".......CWCCC..",
  "........CCC...",
  ".........BB...",
  "........BB....",
  ".......BB.....",
  "......BB......",
  ".....BB.......",
  "....BB........",
  "...BB.........",
  "..BB..........",
  "..BB..........",
];
const AXE_MAP = [
  "...........SSSS",
  "..........SSSSS",
  ".........SSSSSS",
  ".........SSSBB.",
  "........BB.....",
  ".......BB......",
  "......BB.......",
  ".....BB........",
  "....BB.........",
  "...BB..........",
  "...BB..........",
];
const SLIME_MAP = [
  ".....gggggg.....",
  "...gggggggggg...",
  "..ggWWgggggggg..",
  "..gggggggggggg..",
  ".gggggggggggggg.",
  ".gggkkkggggkkkg.",
  ".gggggggggggggg.",
  "..gggggggggggg..",
  "..dddddddddddd..",
  "...dddddddddd...",
];
const BAT_MAP = [
  "dd............dd",
  "dddd..gggg..dddd",
  ".dddggggggggddd.",
  "..ddgRggggRgdd..",
  "...dggggggggd...",
  "....ggWggWgg....",
  ".....gggggg.....",
  "......g..g......",
];
const SKELETON_MAP = [
  "....WWWWWW......",
  "...WWWWWWWW.....",
  "...WWkWWkWW.....",
  "...WWWWWWWW.....",
  "....WkWkWkW.....",
  ".......ww.......",
  "..WWwwwwwwWW....",
  "...WwWwwWwW.....",
  "...WwWwwWwW.....",
  "....wwwwww......",
  "....WW....WW....",
  "....WW....WW....",
  "...WWW....WWW...",
];
const BRUTE_MAP = [
  "WW..............WW",
  ".WW....gggg....WW.",
  "..W...gggggg...W..",
  "..gggggggggggggg..",
  ".gggggggggggggggg.",
  ".ggggkkkkkkkkgggg.",
  ".ggggkYYkkYYkgggg.",
  ".ggggkkWkkWkkkggg.",
  ".gggggggggggggggg.",
  ".dddddddddddddddd.",
  "gggggggggggggggggg",
  "gggggggggggggggggg",
  ".gggggggggggggggg.",
  ".dddddddddddddddd.",
  "..gggggggggggggg..",
  "..dd........dd....",
];
const WRAITH_MAP = [
  ".....gggggg.....",
  "...gggggggggg...",
  "..gggggggggggg..",
  "..ggEEggggEEgg..",
  "..gggggggggggg..",
  "..gggggkkggggg..",
  "..gggggggggggg..",
  ".gggggggggggggg.",
  ".gggggggggggggg.",
  ".ggg..ggg..ggg..",
  ".gg....gg....gg.",
  "....gg..gg......",
];
const MOB_MAPS = [SLIME_MAP, BAT_MAP, SKELETON_MAP, BRUTE_MAP, WRAITH_MAP];
const CROWN_MAP = [
  "Y..Y..Y..Y..Y.",
  "GGGGGGGGGGGGGG",
  "GGGRGGGGGRGGGG",
  "GGGGGGGGGGGGGG",
];
const ROCK_MAP = [
  ".....RRR......",
  "....RRRRR.....",
  "...RRrrrrr....",
  "..Rrrrrrrrr...",
  ".Rrrrrrrrrrr..",
  ".rrrrrrrrrrrr.",
  "rrrrrrrrrrrrrr",
  "dddddddddddddd",
];
const CRYSTAL_MAP = [
  ".....WW.....",
  "....WCCC....",
  "....WCCC....",
  "...WCCCC....",
  "...WCCCC....",
  "...WCCCCCC..",
  "..CWCCCCCC..",
  "..CCCCCCCC..",
  "..CCCCCCCC..",
  ".CCCCCCCCCC.",
  ".CCCCCCCCCC.",
  "..CCCCCCCC..",
  "...cccccc...",
];
const BONE_MAP = [
  "WW..........WW",
  ".WW........WW.",
  "..WWWWWWWWWW..",
  ".WW........WW.",
  "WW..........WW",
];
const VAULT_MAP = [
  ".....BBBBBBBB.....",
  "...BBBBBBBBBBBB...",
  "..BBBBBBBBBBBBBB..",
  "..BWWBBBBBBBBBBB..",
  "..LLLLLLLLLLLLLL..",
  "..BBBBBBBBBBBBBB..",
  "..BBBBBKKBBBBBBB..",
  "..BBBBBKKBBBBBBB..",
  "..BBBBBBBBBBBBBB..",
  "..bbbbbbbbbbbbbb..",
  ".bbbbbbbbbbbbbbbb.",
];
const WEAPON_MAPS = [SWORD_MAP, BOW_MAP, STAFF_MAP, AXE_MAP];
function spriteWidth(map) { return Math.max(...map.map(r => r.length)); }
function drawSprite(map, palette, cx, cy, scale, flip, alpha, syScale) {
  const w = spriteWidth(map), h = map.length;
  const sy = syScale || 1;
  const ox = Math.round(cx - (w * scale) / 2), oy = Math.round(cy - (h * scale * sy) / 2);
  if (alpha != null) ctx.globalAlpha = alpha;
  for (let r = 0; r < map.length; r++) {
    const row = map[r];
    for (let c = 0; c < row.length; c++) {
      const ch = flip ? row[row.length - 1 - c] : row[c];
      if (!ch || ch === '.') continue;
      ctx.fillStyle = palette[ch] || '#ff00ff';
      ctx.fillRect(ox + c * scale, oy + r * scale * sy, scale + 0.6, scale * sy + 0.6);
    }
  }
  if (alpha != null) ctx.globalAlpha = 1;
  return { w: w * scale, h: h * scale * sy, topY: oy };
}
function drawSpriteXY(map, palette, ox, oyCenter, scale) {
  const h = map.length;
  const oy = Math.round(oyCenter - (h * scale) / 2);
  for (let r = 0; r < map.length; r++) {
    const row = map[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (!ch || ch === '.') continue;
      ctx.fillStyle = palette[ch] || '#ff00ff';
      ctx.fillRect(Math.round(ox + c * scale), oy + r * scale, scale + 0.6, scale + 0.6);
    }
  }
}
function pxRect(x, y, w, h, color, alpha) {
  if (alpha != null) ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  if (alpha != null) ctx.globalAlpha = 1;
}
function drawMob(m, rp, t, theme) {
  const { x, y } = rp;
  const s = m.size;
  shadow(x, y + s * 0.45, s * 0.85);
  const map = MOB_MAPS[clamp(m.kind || 0, 0, 4)] || SLIME_MAP;
  const flash = m.flash;
  const pal = flash
    ? { g: '#ffffff', d: '#e2e8f0', W: '#ffffff', w: '#ffffff', k: '#ffffff', R: '#ffd9d9', E: '#ffffff', Y: '#fff3c4' }
    : {
        g: theme.accent, d: shade(theme.accent, 0.5),
        W: '#e9e4d8', w: '#a8a29e',
        k: '#101623', R: '#ef4444', E: '#bae6fd', Y: '#facc15',
      };
  // quantized hop/flap/float offsets for retro motion
  const phase = hashId(m.id);
  let bobY = 0, sy = 1, alpha = 1;
  if (m.kind === 0) { const q = Math.floor(t / 160 + phase) % 2; sy = q ? 0.88 : 1.06; bobY = q ? 2 : -1; }
  else if (m.kind === 1) { bobY = -6 + (Math.floor(t / 130 + phase) % 2) * 5; sy = (Math.floor(t / 130 + phase) % 2) ? 0.85 : 1.08; }
  else if (m.kind === 4) { bobY = -4 + (Math.floor(t / 220 + phase) % 2) * 3; alpha = 0.82; }
  else { bobY = (Math.floor(t / 200 + phase) % 2) * -2; }
  const scale = (s * 2.0) / spriteWidth(map);
  const spr = drawSprite(map, pal, x, y + bobY, scale, false, flash ? 1 : alpha, sy);
  if (m.isBoss) {
    const crownScale = scale * 0.95;
    drawSprite(CROWN_MAP, flash ? { Y: '#ffffff', G: '#ffffff', R: '#ffd9d9' } : { Y: '#fbbf24', G: '#f59e0b', R: '#ef4444' },
      x, spr.topY - (CROWN_MAP.length * crownScale) / 2 + 3, crownScale);
    label('👑 ' + m.name, x, spr.topY - 16, 14, '#fcd34d', 900);
    hpBar(x, spr.topY - 8, 110, m.hp / m.maxHp, '#f59e0b');
  } else {
    hpBar(x, spr.topY - 8, 52, m.hp / m.maxHp, '#fb7185');
  }
}

/* ---------- world drawing ---------- */
function seededTile(seed, x, y) {
  let h = (seed * 374761393 + x * 668265263 + y * 2246822519) | 0;
  h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}
function drawFloor(w, h, base, dark, seed) {
  ctx.fillStyle = base; ctx.fillRect(camX - 20, camY - 20, innerWidth + 40, innerHeight + 40);
  const C = 24; // chunky pixel cells
  const cx0 = Math.max(0, Math.floor(camX / C)), cx1 = Math.min(Math.ceil(w / C), Math.floor((camX + innerWidth) / C));
  const cy0 = Math.max(0, Math.floor(camY / C)), cy1 = Math.min(Math.ceil(h / C), Math.floor((camY + innerHeight) / C));
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
    const r = seededTile(seed, cx, cy);
    if (r > 0.8) { ctx.fillStyle = dark; ctx.globalAlpha = 0.5; ctx.fillRect(cx * C, cy * C, C, C); ctx.globalAlpha = 1; }
    else if (r < 0.13) { ctx.fillStyle = 'rgba(255,255,255,.055)'; ctx.fillRect(cx * C, cy * C, C, C); }
  }
  // tile seams every 4 cells (96px), as hard pixel lines
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  for (let tx = Math.ceil(camX / 96) * 96; tx <= camX + innerWidth; tx += 96) ctx.fillRect(tx, Math.max(0, camY - 10), 3, Math.min(h, camY + innerHeight + 10) - Math.max(0, camY - 10));
  for (let ty = Math.ceil(camY / 96) * 96; ty <= camY + innerHeight; ty += 96) ctx.fillRect(Math.max(0, camX - 10), ty, Math.min(w, camX + innerWidth + 10) - Math.max(0, camX - 10), 3);
  // stepped pixel cracks
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  for (let cx = cx0; cx <= cx1; cx += 3) for (let cy = cy0; cy <= cy1; cy += 3) {
    const r = seededTile(seed + 77, cx, cy);
    if (r > 0.93) {
      let px = cx * C + 6, py = cy * C + 4;
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(px, py, 7, 5);
        px += Math.round((seededTile(seed + i, cx, cy) - 0.35) * 18);
        py += 7;
      }
    }
  }
}
function drawProps(props, accent) {
  for (const p of props) {
    if (p.x < camX - 90 || p.x > camX + innerWidth + 90 || p.y < camY - 90 || p.y > camY + innerHeight + 90) continue;
    const flip = p.rot > Math.PI;
    const scale = 2.1 * p.s;
    if (p.kind === 0) drawSprite(ROCK_MAP, { r: '#3d4457', R: '#6b7890', d: '#232936' }, p.x, p.y, scale, flip);
    else if (p.kind === 1) drawSprite(CRYSTAL_MAP, { C: accent, W: '#ffffff', c: shade(accent, 0.55) }, p.x, p.y, scale, flip);
    else drawSprite(BONE_MAP, { W: '#e9e4d8', w: '#a8a29e' }, p.x, p.y, scale * 0.8, flip);
  }
}
function drawBorder(w, h, color) {
  const B = 24, T = 36;
  const cA = shade(color, 1.5), cB = shade(color, 0.72);
  const x0 = Math.max(0, Math.floor((camX - B) / B) * B), x1 = Math.min(w, camX + innerWidth + B);
  const y0 = Math.max(0, Math.floor((camY - B) / B) * B), y1 = Math.min(h, camY + innerHeight + B);
  for (let x = x0; x < x1; x += B) {
    const i = Math.round(x / B);
    pxRect(x, 0, B, T, i % 2 ? cA : cB);
    pxRect(x, h - T, B, T, i % 2 ? cB : cA);
  }
  for (let y = y0; y < y1; y += B) {
    const i = Math.round(y / B);
    pxRect(0, y, T, B, i % 2 ? cA : cB);
    pxRect(w - T, y, B, T, i % 2 ? cB : cA);
  }
  // corner studs
  pxRect(4, 4, 10, 10, 'rgba(255,255,255,.14)'); pxRect(w - 14, 4, 10, 10, 'rgba(255,255,255,.14)');
  pxRect(4, h - 14, 10, 10, 'rgba(255,255,255,.14)'); pxRect(w - 14, h - 14, 10, 10, 'rgba(255,255,255,.14)');
}

function drawLobby(t) {
  drawFloor(LOBBY.width, LOBBY.height, '#272d3b', '#202633', 7);
  // central carpet (chunky pixel blocks + gold stud border) + fountain
  pxRect(430, 405, 840, 210, '#450a0f');
  pxRect(438, 413, 824, 194, '#7f1d2d');
  pxRect(466, 433, 768, 154, '#8a2133');
  for (let gx = 470; gx < 1230; gx += 44) { pxRect(gx, 419, 10, 8, '#f59e0b', 0.85); pxRect(gx, 593, 10, 8, '#f59e0b', 0.85); }
  shadow(850, 510, 58);
  pxRect(850 - 62, 500 - 44, 124, 88, '#1e3a4c');
  pxRect(850 - 52, 500 - 34, 104, 68, '#25607d');
  pxRect(850 - 34, 500 - 22, 68, 44, '#2f7ca3');
  pxRect(850 - 6, 500 - 52, 12, 34, '#7dd3fc');
  pxRect(850 - 14, 500 - 58, 28, 8, '#bae6fd');
  for (let i = 0; i < 8; i++) {
    const a = Math.floor(t / 240) * 0.4 + i * Math.PI / 4;
    pxRect(850 + Math.cos(a) * 30 - 3, 500 + Math.sin(a) * 20 - 3, 6, 6, '#7dd3fc', 0.75);
  }
  label('GRAND LOBBY', 850, 350, 26, '#f1f5f9', 900);
  drawProps(getProps('lobby', LOBBY.width, LOBBY.height, 42, 46), '#7dd3fc');
  drawBorder(LOBBY.width, LOBBY.height, '#171c26');
  // stands
  drawStall(STANDS.market, t); drawStall(STANDS.auctions, t); drawStall(STANDS.games, t);
  // pack shrine around fountain top
  drawStall(STANDS.packs, t);
  // banner (pixel blocks with a notched bottom edge)
  pxRect(756, 88, 188, 52, '#f59e0b');
  pxRect(760, 92, 180, 44, '#7c2d12');
  pxRect(760, 136, 72, 12, '#7c2d12'); pxRect(868, 136, 72, 12, '#7c2d12');
  pxRect(838, 136, 24, 6, '#7c2d12');
  label('⚔ DELVE · LOOT · TRADE ⚔', 850, 120, 14, '#fde68a', 900);
  // portals
  for (let l = 1; l <= 20; l++) {
    const p = portalPos(l);
    const meta = DUNGEONS_META[l - 1];
    const col = meta ? meta.accent : '#38bdf8';
    drawPortal(p.x, p.y, 44, col, l, t + l * 300, null);
    if (meta) label(meta.rarityName, p.x, p.y + 64, 10.5, RCOLORS[meta.rarity], 800);
  }
  label('▼ 20 DUNGEON PORTALS — WALK CLOSE & PRESS E ▼', 850, 642, 15, '#fcd34d', 900);
}
function drawDungeon(t) {
  const lvl = snapshot.dungeonLevel;
  const meta = DUNGEONS_META[lvl - 1];
  const w = snapshot.world.width, h = snapshot.world.height;
  const accent = meta ? meta.accent : '#f97316';
  drawFloor(w, h, meta ? meta.floor : '#2b2119', 'rgba(0,0,0,.35)', 100 + lvl);
  drawProps(getProps('dungeon' + lvl, w, h, 900 + lvl * 77, 80), accent);
  drawBorder(w, h, '#12100d');
  // boss arena: ring of pixel blocks
  for (let i = 0; i < 44; i++) {
    if (i % 2) continue;
    const a = (i / 44) * Math.PI * 2;
    pxRect(w / 2 + Math.cos(a) * 190 - 4, 215 + Math.sin(a) * 110 - 4, 8, 8, '#f59e0b', 0.55);
  }
  // (boss name is drawn on the boss entity itself — no duplicate arena label)
  // boss vault: pixel chest sprite
  if (snapshot.vault) {
    const v = snapshot.vault;
    const has = v.hasKey;
    shadow(v.x, v.y + 16, 46);
    drawSprite(VAULT_MAP, has
      ? { B: '#b45309', b: '#78350f', L: '#fbbf24', K: '#451a03', W: '#fde68a' }
      : { B: '#4b5563', b: '#1f2937', L: '#9ca3af', K: '#111827', W: '#d1d5db' },
      v.x, v.y, 3.4);
    label(has ? '🔐 BOSS VAULT — press E!' : '🔒 VAULT — Lv ' + lvl + ' Boss Key', v.x - 36, v.y + 54, 12.5, has ? '#fcd34d' : '#94a3b8', 800);
    if (has) {
      const stepA = Math.floor(t / 220) * 0.5;
      for (let i = 0; i < 8; i++) {
        const a = stepA + i * Math.PI / 4;
        pxRect(v.x + Math.cos(a) * 54 - 3, v.y + Math.sin(a) * 40 - 3, 6, 6, '#fbbf24', 0.7);
      }
    }
  }
  // return portal at spawn
  drawPortal(w / 2, h - 140, 52, '#38bdf8', null, t, 'LOBBY');
  label('press E to return to lobby', w / 2, h - 196, 12, '#7dd3fc', 700);
}

/* ---------- menu background ---------- */
function drawMenuBG(t) {
  ctx.fillStyle = '#0b0e16'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  const g = ctx.createRadialGradient(innerWidth / 2, innerHeight * 0.42, 40, innerWidth / 2, innerHeight * 0.42, innerWidth * 0.55);
  g.addColorStop(0, 'rgba(249,115,22,.20)'); g.addColorStop(0.5, 'rgba(56,189,248,.07)'); g.addColorStop(1, 'rgba(0,0,0,.35)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, innerWidth, innerHeight);
  // floating embers
  for (let i = 0; i < 42; i++) {
    const seed = i * 97.3;
    const x = (seed * 13 + t * (0.008 + (i % 5) * 0.004)) % (innerWidth + 40) - 20;
    const y = (innerHeight - ((seed * 7 + t * 0.02 * (1 + i % 4)) % (innerHeight + 30)));
    const esz = 3 + (i % 3) * 2;
    ctx.globalAlpha = 0.55; pxRect(x - esz / 2, y - esz / 2, esz, esz, i % 4 === 0 ? '#fbbf24' : '#fb923c');
    ctx.globalAlpha = 0.25; pxRect(x - esz, y - esz, esz * 2, esz * 2, i % 4 === 0 ? '#fbbf24' : '#fb923c');
    ctx.globalAlpha = 1;
  }
  // silhouette spires: stepped pixel towers
  const baseY = innerHeight;
  const spires = [[0.02, 0.34], [0.1, 0.5], [0.2, 0.3], [0.78, 0.42], [0.88, 0.55], [0.96, 0.36]];
  for (const [fx, fh] of spires) {
    const x = fx * innerWidth, hgt = fh * innerHeight;
    for (let sy = 0; sy < hgt; sy += 24) {
      const frac = sy / hgt;
      const ww = Math.max(8, 56 * (1 - frac * 0.82));
      pxRect(x - ww / 2, baseY - sy - 24, ww, 24, frac > 0.86 ? '#1a2233' : '#11151f');
    }
    pxRect(x - 4, baseY - hgt * 0.45, 8, 8, '#fbbf24');
  }
  // big portal behind card
  drawPortal(innerWidth / 2, innerHeight * 0.42, 150, '#fb923c', null, t, null);
}

/* ---------- main loop ---------- */
let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  ctx.setTransform(Math.min(2, window.devicePixelRatio || 1), 0, 0, Math.min(2, window.devicePixelRatio || 1), 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (!save || !snapshot) { drawMenuBG(now); return; }

  const w = snapshot.world.width, h = snapshot.world.height;
  // smoothing render positions
  for (const p of snapshot.players) {
    let rp = renderPos.get(p.id);
    if (!rp) { rp = { x: p.x, y: p.y }; renderPos.set(p.id, rp); }
    rp.x += (p.x - rp.x) * Math.min(1, dt * 14);
    rp.y += (p.y - rp.y) * Math.min(1, dt * 14);
    if (Math.hypot(p.x - rp.x, p.y - rp.y) > 260) { rp.x = p.x; rp.y = p.y; }
  }
  for (const m of snapshot.mobs) {
    let rp = renderPos.get('mob' + m.id);
    if (!rp) { rp = { x: m.x, y: m.y }; renderPos.set('mob' + m.id, rp); }
    rp.x += (m.x - rp.x) * Math.min(1, dt * 10);
    rp.y += (m.y - rp.y) * Math.min(1, dt * 10);
    if (Math.hypot(m.x - rp.x, m.y - rp.y) > 300) { rp.x = m.x; rp.y = m.y; }
  }
  const meRp = renderPos.get(snapshot.you);
  const px = meRp ? meRp.x : w / 2, py = meRp ? meRp.y : h / 2;
  camX = clamp(px - innerWidth / 2, 0, Math.max(0, w - innerWidth));
  camY = clamp(py - innerHeight / 2, 0, Math.max(0, h - innerHeight));
  if (w < innerWidth) camX = (w - innerWidth) / 2;
  if (h < innerHeight) camY = (h - innerHeight) / 2;
  playerScreen = { x: px - camX, y: py - camY };

  ctx.save();
  // bg outside world
  ctx.fillStyle = '#07080c'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.translate(-camX, -camY);

  if (snapshot.zone === 'lobby') drawLobby(now); else drawDungeon(now);

  // entities sorted by y
  const theme = snapshot.zone === 'lobby'
    ? { accent: '#fb923c' }
    : { accent: (DUNGEONS_META[snapshot.dungeonLevel - 1] || {}).accent || '#f97316' };
  const entities = [];
  for (const m of snapshot.mobs) entities.push({ y: m.y, kind: 'mob', o: m, rp: renderPos.get('mob' + m.id) || m });
  for (const p of snapshot.players) entities.push({ y: p.y, kind: 'player', o: p, rp: renderPos.get(p.id) || p });
  entities.sort((a, b) => a.y - b.y);
  for (const e of entities) {
    if (e.kind === 'mob') drawMob(e.o, e.rp, now, theme);
    else drawPlayer(e.o, e.rp, now, e.o.id === snapshot.you);
  }

  // particles
  particles = particles.filter(pt => pt.t < pt.life);
  for (const pt of particles) {
    pt.t += dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 260 * dt; pt.vx *= 0.96;
    ctx.globalAlpha = clamp(1 - pt.t / pt.life, 0, 1);
    pxRect(pt.x - pt.r, pt.y - pt.r, pt.r * 2, pt.r * 2, pt.color);
  }
  ctx.globalAlpha = 1;
  // damage numbers
  dmgNums = dmgNums.filter(d => d.t < d.life);
  for (const d of dmgNums) {
    d.t += dt; d.y -= dt * 46;
    ctx.globalAlpha = clamp(1 - d.t / d.life, 0, 1);
    label(d.text, d.x, d.y, d.big ? 19 : 14.5, d.color, 900);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // vignette
  const vg = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, innerHeight * 0.45, innerWidth / 2, innerHeight / 2, innerHeight * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.32)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, innerWidth, innerHeight);

  updateInteract(now);
  drawMinimap();
}
function updateInteract(t) {
  currentInteract = null;
  const promptEl = $('prompt');
  if (!snapshot || anyModalOpen()) { promptEl.classList.add('hidden'); return; }
  const me = snapshot.players.find(p => p.id === snapshot.you);
  if (!me) { promptEl.classList.add('hidden'); return; }
  const rp = renderPos.get(me.id) || me;
  let text = '';
  if (snapshot.zone === 'lobby') {
    for (let l = 1; l <= 20; l++) {
      const pp = portalPos(l);
      if (dist2(rp.x, rp.y, pp.x, pp.y) < 88) {
        const meta = DUNGEONS_META[l - 1];
        currentInteract = { type: 'portal', level: l, x: pp.x, y: pp.y };
        text = `Press <kbd>E</kbd> — Enter Dungeon ${l}: ${meta ? meta.name : ''}`;
        break;
      }
    }
    if (!currentInteract) {
      for (const [k, s] of Object.entries(STANDS)) {
        if (dist2(rp.x, rp.y, s.x, s.y) < 125) {
          currentInteract = { type: 'stand', key: k, x: s.x, y: s.y };
          const names = { market: '🏪 Market', auctions: '⚖ Auction House', games: '🎲 Minigames', packs: '🎁 Pack Shrine' };
          text = `Press <kbd>E</kbd> — ${names[k]}`;
          break;
        }
      }
    }
  } else {
    const w = snapshot.world.width, h = snapshot.world.height;
    const ret = { x: w / 2, y: h - 140 };
    if (dist2(rp.x, rp.y, ret.x, ret.y) < 100) {
      currentInteract = { type: 'lobby', x: ret.x, y: ret.y };
      text = 'Press <kbd>E</kbd> — Return to Lobby (or press B anywhere)';
    } else if (snapshot.vault && dist2(rp.x, rp.y, snapshot.vault.x, snapshot.vault.y) < 135) {
      currentInteract = { type: 'vault', x: snapshot.vault.x, y: snapshot.vault.y };
      text = snapshot.vault.hasKey
        ? 'Press <kbd>E</kbd> — Open Boss Vault 🔐 (Boss Pack + bonus item!)'
        : 'Boss Vault locked — kill the boss for a 25% Boss Key drop';
    }
  }
  if (text) { promptEl.innerHTML = text; promptEl.classList.remove('hidden'); }
  else promptEl.classList.add('hidden');
}
function drawMinimap() {
  const cv = $('minimap'); if (!cv || !snapshot) return;
  const c = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const w = snapshot.world.width, h = snapshot.world.height;
  const sx = W / w, sy = H / h;
  c.clearRect(0, 0, W, H);
  const meta = DUNGEONS_META[snapshot.dungeonLevel - 1];
  c.fillStyle = snapshot.zone === 'lobby' ? '#272d3b' : (meta ? meta.floor : '#222');
  c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(255,255,255,.25)'; c.strokeRect(0.5, 0.5, W - 1, H - 1);
  const dot = (x, y, r, col) => { c.fillStyle = col; c.fillRect(x * sx - r, y * sy - r, r * 2, r * 2); };
  if (snapshot.zone === 'lobby') {
    for (let l = 1; l <= 20; l++) { const p = portalPos(l); dot(p.x, p.y, 2.6, (DUNGEONS_META[l - 1] || {}).accent || '#38bdf8'); }
  } else {
    for (const m of snapshot.mobs) dot(m.x, m.y, m.isBoss ? 5 : 2.2, m.isBoss ? '#f59e0b' : '#fb7185');
    if (snapshot.vault) { c.fillStyle = '#fbbf24'; c.fillRect(snapshot.vault.x * sx - 3, snapshot.vault.y * sy - 3, 6, 6); }
    dot(w / 2, h - 140, 3.4, '#38bdf8');
  }
  for (const p of snapshot.players) dot(p.x, p.y, p.id === snapshot.you ? 4 : 2.4, p.id === snapshot.you ? '#facc15' : (p.isBot ? '#7dd3fc' : '#4ade80'));
  c.fillStyle = 'rgba(226,232,240,.9)'; c.font = 'bold 9px Segoe UI'; c.textAlign = 'left';
  c.fillText(snapshot.zone === 'lobby' ? 'LOBBY' : 'DUNGEON ' + snapshot.dungeonLevel, 5, 12);
}
requestAnimationFrame(frame);

/* ---------- boot ---------- */
(async function boot() {
  try {
    const s = await fetch(SERVER_BASE + '/api/stats').then(r => r.json());
    $('storeNote').textContent = s.store === 'postgres'
      ? '✓ Connected: accounts stored in PostgreSQL (Render). 50 bots online.'
      : 'Running with local file store (set DATABASE_URL on Render for Postgres). 50 bots online.';
  } catch (e) {}
  if (token) {
    try {
      const r = await api('/api/me');
      enterGame(token, r.username, r.save);
      return;
    } catch (e) { token = ''; localStorage.removeItem('oubliette_token'); }
  }
})();
