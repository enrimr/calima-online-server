# Open-source & modding roadmap

This document covers three repositories:

- **Server:** `calima-online-server`
- **Web client:** `game-web-argentum-web-clone`
- **Godot client:** `calima-online-godot`

It lists what stops someone else from running their own Calima server or writing mods today, and what to change to fix that, in priority order.

## 1. Current state (findings)

| Area | Finding | Impact |
|------|---------|--------|
| License | None of the three repos has a `LICENSE` file. | Without one, the code is not legally open source. Nobody may reuse it. |
| Hardcoded hosting | The server always trusted `*.enri.me` in CORS. The web client commits `env.js` with the production URLs. There are Railway- and Vercel-specific files (`railway.json`, `vercel.json`, `RAILWAY_*` in `docker-entrypoint.sh`). | Other operators must edit code to deploy. |
| Admin bootstrap | Accounts have `role: player/moderator/admin`, but there is no way to create the first admin. | A fresh install has no usable admin panel. |
| Self-hosting | There are Dockerfiles, but nothing starts server + MongoDB + web together. | High barrier for a "run it at home" install. |
| **Game data duplicated 3×** | Items, spells, classes, NPC/monster types, vessels, factions and skills are JS constants in the web client (`js/systems/*.js`, `js/entities/NPCTypes.js`). They are partially re-declared on the server (`src/config/balance.js`, `classes.js`, `src/data/*.js`, `src/systems/Boat.js`, …). Godot copies them by hand into `data/game_data.json`. Parity tests (`classesServerParity`) exist because these copies drift. | **Main blocker for mods.** A new item or monster means editing 3 repos in JS and GDScript. |
| Maps | Map JSON lives in the server (`src/data/maps`). The web client already downloads maps from the server (`/api/maps/manifest` + `/api/maps/bundle`, see `js/world/MapSync.js`), but it still ships a copy in `js/world/maps`. | Maps are almost mod-ready already. They are the pattern to copy for everything else. |
| Branding | The name "Calima Online", the logos, the landing page, the legal pages (with the owner's details) and the Canary-Islands map names are spread through the HTML and JS. | Forks have to search and replace everything. |
| Game rules | Some rules are already centralized in `src/config/gameConfig.js` (spawn, limits, starting stats). Others are constants inside systems (`TRADE_CONFIG`, `PARTY_CONFIG`, `GUARD_DAMAGE`, `RESOURCE_CONFIG`, rested XP, bonfires…). | Operators can't tune their server without patching code. |
| Extension points | Gameplay is in ~40 server systems called directly from socket handlers. There is no event bus and no hook API. | Mods that add behaviour (events, quests, commands) must fork the core. |
| Docs & tests | About 40 Spanish `*.md` files sit at the repo roots, many of them stale implementation notes. Server tests are separate `npm run test:*` scripts, and `npm test` fails on purpose. | Hard to onboard contributors. No single CI command. |

## 2. Done in this change (server)

- `CORS_TRUSTED_DOMAINS` (env) replaces the hardcoded `*.enri.me`. The default stays `enri.me`, so the official deployment does not change. Self-hosters set their own domain, or set it to empty to trust no domain.
- `npm run set-role -- <username|email> admin` promotes an account, so a fresh install can get its first admin.
- `docker-compose.yml` starts the server and MongoDB with one command (`docker compose up -d`).

## 3. Proposed architecture: content packs

The goal: the **server is the single source of truth** for game content, and clients download it the same way they already download maps.

```
content/
  base/                    # the official Calima content (what is hardcoded today)
    pack.json              # { id, name, version, requires: [] }
    items.json  spells.json  classes.json  creatures.json  npcs.json
    shops.json  factions.json  resources.json  vessels.json  loot.json
    maps/*.json
    assets/                # optional sprites/sounds referenced by id
    i18n/es.json en.json
  my-mod/
    pack.json              # { id: "my-mod", requires: ["base"] }
    items.json             # new ids add content; existing ids override fields (deep merge)
```

- **Server:** a `ContentRegistry` loads `CONTENT_PACKS=base,my-mod` in order, validates each file against a JSON Schema, deep-merges the packs and exposes the result:
  - `GET /api/content/manifest`: pack list plus a hash per file.
  - `GET /api/content/bundle`: the merged data.

  Systems (`Economy`, `NPCManager`, `onlineSpawns`, `balance`, `Boat`…) read from the registry instead of from module constants.
- **Web client:** at boot, the same mechanism as `MapSync` (manifest, cache by hash, bundle) fills `ITEM_TYPES`, `SPELLS`, `CHARACTER_CLASSES`, `NPC_DEFINITIONS`… The current JS tables stay as an offline fallback during the migration.
- **Godot client:** replace the hand-copied `data/game_data.json` with a download of the same bundle. This removes the manual sync step.
- **Assets:** sprites are procedural today (`js/graphics/sprites/Cozy*.js`). Allow an item or creature to reference either a built-in procedural `look` or an image path inside its pack, served by the server.

Migration order (each step can ship alone and keeps the parity tests green):

1. Items and shops.
2. Spells.
3. Creatures, spawns and loot.
4. Classes and races.
5. Factions, resources and vessels.
6. Delete the duplicated client tables and `game_data.json`.

## 4. Proposed architecture: server plugins (code mods)

Data packs cover most mods. For new behaviour, add an optional `plugins/` folder (`PLUGINS=…`). Each plugin exports `register(api)`:

```js
export default {
  id: 'double-xp-weekend',
  register(api) {
    api.on('creature:killed', ({ player, creature, xp }) => ({ xp: xp * 2 }));
    api.command('/event', { role: 'admin' }, (player, args) => { /* … */ });
    api.config.define('doubleXp.enabled', true);
  }
};
```

- Introduce a small **event bus** in the core and emit events from the existing systems:
  - `player:login`
  - `player:death`
  - `creature:killed`
  - `item:crafted`
  - `chat:message`
  - `map:enter`
  - `tick`

  Hooks may return patches (XP, loot, damage) that the core validates.
- Server-only: clients never run mod code, which keeps the game authoritative and safe.
- Version the plugin API (`api.version`). Document which events are stable.

## 5. Operator configuration

- Move the system constants (`TRADE_CONFIG`, `PARTY_CONFIG`, guards, rested XP, bonfires, respawn timers, XP rates, PvP rules) into `gameConfig`. Let a `config/server.json` or env vars override them (`XP_RATE`, `GOLD_RATE`, `PVP_ENABLED`, `MAX_PLAYERS`…).
- Add a **server identity** served by the API (`GET /api/server-info`: name, MOTD, logo URL, legal page URLs, links). Let the web client read its title, logo, landing page and legal pages from it. The legal pages become templates filled from config, not files with the owner's data.
- Web client: generate `env.js` from env vars at container start (the Dockerfile entrypoint already does this). Stop committing the production `env.js`; commit only `env.example.js`. Keep Railway and Vercel files as optional examples under `deploy/`.

## 6. Project hygiene for open source

- Choose a license. This is the owner's decision:
  - **AGPL-3.0** for the server, if you want hosted forks to share their changes.
  - **MIT** or **GPL-3.0** for the clients.
  - A separate license (for example **CC BY-SA**) for art and maps.
- Add `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` and `SECURITY.md`, plus a "Self-hosting" and a "Writing a mod" guide in English.
- Move the root-level Spanish notes into `docs/`, archive the stale ones, and keep one README per repo.
- Make `npm test` run the whole server suite. Add a GitHub Actions CI workflow to the three repos.
- Check the git history for secrets before making the repos public (for example with `gitleaks`), and rotate anything found.
- Add a `CHANGELOG` and semantic versioning. Content packs declare `requires: { "calima-server": "^1.2" }`.

## 7. Suggested order

1. License, secrets audit, `env.js` cleanup, server-info and branding config (small, unblocks publishing).
2. ContentRegistry and the content API, then migrate items and shops end-to-end in all 3 repos (proves the pattern).
3. Migrate the remaining content and delete the duplicated tables.
4. Event bus and plugin API, with one example plugin.
5. Docs, CI and an example mod repository (`calima-mod-example`).
