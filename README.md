# ⚔ OUBLIETTE.IO — Vector MMO Dungeon Crawler

A playable MMO with **chunky pixel art** (sprite maps drawn as rects on canvas — no image files): spawn in a
grand lobby, delve **20 escalating dungeons**, rip open rarity **loot packs**, trade on the
**player auction house** and **market**, gamble at **minigames**, and fight alongside
**50 roaming bots** (every dungeon always has at least 2 on patrol).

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
| **Lobby** | Portal plaza (20 portals), Market 🏪, Pack Shrine 🎁, Auction Board ⚖, Minigames 🎲. Click stalls/portals or walk up + `E`. |
| **20 Dungeons** | Escalating HP/damage/speed/loot, each with its own palette, mob roster and boss. Designated pack rarity rises from Common → Mythic. |
| **Packs** | Mob kills (65%) drop a pack of the dungeon's rarity **±1 tier**. Open like a Pokémon pack → random item of that rarity (weapon/armor/accessory, power scales with tier + dungeon). |
| **Bosses** | Always drop a **Boss Pack** for that level + a **Boss Key for that level at 25%**. Keys open the Boss Vault (extra Boss Pack + bonus item). |
| **Return to lobby** | Anytime — the blue portal at spawn, `B` key, or the big gold button. |
| **Market** | Rotating stock: items, packs, potions, Boss Keys. Bots buy from it too. |
| **Auctions** | List bag items; bots and players buy them. Sales pay out even if you log off (credited to your Postgres save). |
| **Minigames** | Lucky Wheel (×0–×12), Dice Duel (under/over/exactly 7), Reflex Rift (timing) — all resolved server-side. |
| **Bots (50)** | Roam the lobby, farm dungeons, chat, trade. Server guarantees ≥2 bots in every dungeon; bots that die or get hurt rotate back to the lobby and are replaced. |
| **Accounts** | Sign up / log in (scrypt-hashed passwords, HMAC tokens). Saves persist in Postgres on Render. |

## Controls

`WASD`/arrows move · mouse aim · click/Space attack · `E` interact · `Q` potion ·
`B` back to lobby · `I` packs · `M` market · `Enter` chat · `Esc` close panels.

## Architecture

- `server.js` — Express + `ws`. Authoritative world tick (players, bots, mobs, boss AI,
  drops), REST for auth/inventory/market/auctions/minigames, Postgres via `pg` when
  `DATABASE_URL` is set, local JSON fallback otherwise.
- `public/` — single-page client. All art is pixel-art sprite maps rendered as crisp
  canvas rects (hooded delvers with per-weapon sprites, slime/bat/skeleton/brute/wraith
  mobs, bosses with crowns, pixel portals, stalls, vault, and pixel item/pack icons).
- `GET /api/stats` — live bot/dungeon population (handy for verifying the ≥2-bots rule),
  `GET /api/health` — Render health check.

## Tuning knobs (server.js)

`designatedRarity()`, mob/boss scaling formulas, bot DPS factor (0.45× so they help but
don't steal your packs), pack drop rates, `PACK_PRICE`, wheel weights.
