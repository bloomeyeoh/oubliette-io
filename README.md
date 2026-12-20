# ⚔ OUBLIETTE.IO — Pixel-Art MMO Dungeon Crawler

A playable MMO with **chunky pixel art** (sprite maps drawn as rects on canvas — no image files): spawn in a
**large scrolling lobby town** (3400×2200), delve **20 escalating multi-room dungeons** (~3000–4000px wide,
with corridors, shortcuts, hidden treasure rooms and themed layouts), rip open rarity **loot packs**, trade on the
**player auction house** and **market**, gamble at **minigames**, and fight alongside
**50 roaming bots** (every dungeon always has at least 2 on patrol).

**Progression is gated:** only Dungeon 1 starts open. Every boss kill guarantees that dungeon's
**Boss Key**; kills also earn **🎶 Song Coins** (harder dungeons pay much more). Take the Boss Key +
the Song Coin cost to the **Key Forge** 🔨 in the east lobby to permanently unlock the next dungeon
for your account — enforced server-side, never sold in the market.

## Run it locally (no database needed)

```bash
npm install
npm start          # http://localhost:3000
```

Without `DATABASE_URL` the server falls back to a local JSON store (`data/store.json`) —
accounts, gold, packs and inventory all persist between restarts.

## Deploy on Render (with PostgreSQL)

1. Push this folder to a GitHub repo.
2. In [Render](https://dashboard.render.com): **New + → Blueprint**, select the repo.
   `render.yaml` provisions a **Web Service** (`oubliette-io`) and a **Postgres database**
   (`oubliette-db`), and injects `DATABASE_URL` + a generated `GAME_SECRET` automatically.
3. The server creates the `users` / `auctions` tables on first boot and stores saves as
   JSONB in Postgres. Manual option: create a Postgres instance, then set
   `DATABASE_URL=postgresql://…` (and `GAME_SECRET`) on any web service running `npm start`.
4. Note: Render's free Postgres databases expire after 30 days — recreate/upgrade when needed.
   Free web services also spin down when idle, so the first load after a quiet spell takes ~a minute.

## GitHub Pages (static frontend)

GitHub Pages can't run the Node/WebSocket/Postgres backend, so it hosts the **`public/`
frontend only**, which connects to the Render backend (CORS is enabled server-side):

- `.github/workflows/pages.yml` deploys `public/` to Pages on every push to `main`.
  Enable it once under **Settings → Pages → Build and deployment → Source: GitHub Actions**
  (or `gh api -X POST repos/:owner/:repo/pages -f build_type=workflow`).
- The client's backend URL resolves in this order: `?server=https://…` query param →
  `localStorage` override (the "Backend URL override" field on the login screen) →
  `https://oubliette-io.onrender.com` when served from `*.github.io` → same origin.
  So Pages works out of the box once the Render service named `oubliette-io` exists;
  if your Render URL differs, set it via `?server=` or the override field.

## How the game works

| System | Detail |
|---|---|
| **Lobby town** | 3400×2200 scrolling town: 20 portals along the north boulevard, Market 🏪 west, **Key Forge 🔨 east**, Pack Shrine 🎁, Auction Board ⚖, Minigames 🎲, buildings that block movement, keeper NPCs at every stall. Click stalls/portals or walk up + `E`. |
| **20 Dungeons** | Each is a generated-but-fixed multi-room labyrinth (rooms + L-corridors + loop shortcuts + a hidden treasure room), one of five layout styles (maze/ruins/crypt/arena/abyss) with its own palette, props (torches, pillars, crystals…), mob roster and boss. Walls collide; bots/mobs pathfind through corridors. Designated pack rarity rises Common → Mythic. |
| **Progression** | Dungeon 1 open; every later dungeon is **locked** until forged. Boss kill → guaranteed **Boss Key** for that dungeon. Mobs/bosses → **🎶 Song Coins** (bosses pay most; deeper dungeons pay more). At the **Key Forge** (`POST /api/forge`, server-validated, must stand at the forge) spend Boss Key + `40 + 30×level` Song Coins → next dungeon permanently unlocked on that account only. Market never sells keys/coins. |
| **Packs** | Mob kills drop a pack of the dungeon's rarity **±1 tier**. Open like a Pokémon pack → random item of that rarity (weapon/armor/accessory, power scales with tier + dungeon). |
| **Bosses** | Always drop a **Boss Pack** + that dungeon's **Boss Key**. Keys also open the Boss Vault in the boss chamber (consumes the key). |
| **Treasure chests** | One hidden chest per dungeon (minimap shows unopened ones), once per account: gold + Song Coins + a bonus item. |
| **Inventory & hotbar** | Minecraft-style: 9-slot hotbar (keys `1–9`, mouse-wheel to select, `F` or double-click to use — drink potion / equip weapon / open pack). Open `I` to drag & drop between bag and hotbar, reorder/swap bag slots, stack potions (64/stack) and split stacks (shift-drag). All moves are server-validated (`POST /api/inventory/move`, `…/useHotbar`) and saved. |
| **Return to lobby** | Anytime — the blue portal at spawn, `B` key, or the big gold button. |
| **Market** | Rotating stock: items, packs, potions. Bots buy from it too. (Boss Keys/Song Coins are earn-only.) |
| **Auctions** | List bag items; bots and players buy them. Sales pay out even if you log off (credited to your Postgres save). |
| **Minigames** | Lucky Wheel (×0–×12), Dice Duel (under/over/exactly 7), Reflex Rift (timing) — all resolved server-side. |
| **Bots (50)** | Roam/district the lobby, farm dungeons through real corridor pathfinding, chat, trade. Server guarantees ≥2 bots in every dungeon. |
| **Accounts** | Sign up / log in (scrypt-hashed passwords, HMAC tokens). Inventory, equipment, gold, Song Coins, Boss Keys, dungeon unlocks, hotbar and potion stacks all persist in Postgres on Render (local JSON fallback offline). Legacy saves migrate automatically. |

## Controls

`WASD`/arrows move · mouse aim · click/Space attack · `E` interact · `Q` potion ·
`1`–`9` / wheel select hotbar slot · `F` use selected slot ·
`B` back to lobby · `I` inventory · `M` market · `Enter` chat · `Esc` close panels.
Touch: left-half joystick to move, right-half press/hold to attack, tap hotbar slots to select, USE button or double-tap to use.

## Tests

```bash
npm test   # scripts/smoke-test.js — boots a throwaway server and verifies
           # registration/login, locked-dungeon gating, hotbar move/split/use,
           # a real boss kill granting Boss Key + Song Coins, Key Forge unlock
           # at the forge, two-player co-presence, and persistence across restart
```

## Architecture

- `server.js` — Express + `ws`. Authoritative world tick (players, bots, mobs, boss AI,
  drops), REST for auth/inventory/hotbar/forge/market/auctions/minigames, Postgres via `pg` when
  `DATABASE_URL` is set, local JSON fallback otherwise (`OUBLIETTE_DATA_DIR` overrides the local
  store directory — used by the smoke test). Dungeon layouts are generated deterministically
  (`genDungeonLayout`, seeded per level) and sent to clients in the welcome packet; the lobby
  layout (stands, portals, building blockers, forge) is likewise server-defined. Collision is
  disc-vs-floor-union in dungeons and disc-vs-buildings in the lobby; bots/mobs navigate with a
  cached grid-BFS (`findDungeonPath`). Save schema migrations run in `normalizeSave()` on load.
- `public/` — single-page client. All art is pixel-art sprite maps rendered as crisp
  canvas rects (hooded delvers with walk cycles and per-weapon sprites, slime/bat/skeleton/brute/wraith
  mobs, bosses with crowns, pixel portals — greyed with padlocks while locked — stalls, district
  buildings, the Key Forge hearth, vaults/chests, torches/pillars/plants, pixel item/pack icons).
  Camera scrolls smoothly with viewport culling; minimap draws the dungeon floor plan.
- `GET /api/stats` — live bot/dungeon population (handy for verifying the ≥2-bots rule),
  `GET /api/health` — Render health check, `GET /api/forge` — your forge recipes/balances.

## Tuning knobs (server.js)

`designatedRarity()`, `songCostForUnlock()` (40 + 30×level), `mobSongCoins()`, mob/boss scaling
formulas, bot DPS factor (0.45× so they help but don't steal your packs), pack drop rates,
`PACK_PRICE`, wheel weights, `LAYOUT_STYLES` (room counts/corridor widths per dungeon style).
