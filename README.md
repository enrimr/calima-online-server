# Calima Online Server

Authoritative game server for **Calima Online**, a 2D online RPG. Node.js + Express + Socket.IO + MongoDB.
It handles accounts, characters, combat, economy, NPCs and the world, serves the game **content as data**
(`GET /api/content`) and loads **mods**.

Clients: [web](https://github.com/enrimr/game-web-argentum-web-clone) and [Godot](https://github.com/enrimr/calima-online-godot).
Spanish docs from earlier development: [`docs/README.es.md`](docs/README.es.md).

## Run it

The easiest way is the self-hosting Docker Compose in the web repo (`docker-compose.selfhost.yml`):
database, server and web client with one command.

Manually:

```bash
npm install
cp .env.example .env     # MONGODB_URI, JWT_SECRET (32+ chars), CORS_ORIGIN…
npm start                # http://localhost:3000
npm run make-admin -- <username>   # after registering in the game
```

## Configuration

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Long random secret for login tokens |
| `CORS_ORIGIN` | Allowed web client origins (comma separated, `*` = any client) |
| `SERVER_NAME`, `SERVER_REGION` | Name/region shown in the clients' server picker (via `/health`) |
| `GAME_NAME` | Name of your game (default `Calima Online`) |
| `GAME_TAGLINE`, `LOGO_URL`, `CONTACT_EMAIL` | Optional branding sent to clients |
| `MODS` | Enabled mods, in load order: `MODS=my-mod,other-mod` |

## Content API

- `GET /api/content` – all game content with mods applied, plus branding:
  `{ version, branding, mods, content: { items, spells, monsters, npcs, classes, shops, shopStock,
  sellPrices, recipes, resources, monsterLoot, spellRules, classStats, startingKits, classSkillMods, bonfires } }`.
  Sends an `ETag` (= `version`); answer `304` to `If-None-Match`.
- `GET /api/content/version` – `{ version, branding, mods }` (cheap cache check).

Base content lives in `content/base/*.json` (items, spells, monsters, NPCs, classes), exported from the web
client with `node tools/exportContent.mjs <path-to-server>` (web repo). The rest comes from the server's own
rule tables in `src/data` and `src/config`. Clients download the content and merge it over their built-in copy.

## Content in the database

The files are the defaults; MongoDB holds the live copy:

1. On startup the server loads `content/base/*.json`, the server data tables (`src/data`, `src/config`) and the enabled mods.
2. Every entry is written to the `contententries` collection. Entries that nobody edited keep following the files, so a file change reaches the DB on the next deploy.
3. Entries edited, added or deleted from the admin panel (**Contenido** section) are marked `edited`. They win over the files and survive restarts until someone presses **Restablecer**, which goes back to the file value.

Edits apply live: `/api/content` gets a new version, and the server tables (shops, loot, prices…) change in place. Enemies and animals are the `npcTypes` collection (keyed by `npcTypeId`). It is written to the `npcs` collection, and new spawns and respawns use the new stats. Spawn points are always computed from the maps.

Admin API (`Authorization: Bearer <token>`; moderators can read, only admins can write):

| Method | Path | |
| --- | --- | --- |
| GET | `/api/admin/content` | collections with entry and edit counts |
| GET | `/api/admin/content/:collection` | entries `{ id, state: file\|edited\|added, data }` + deleted ids |
| PUT | `/api/admin/content/:collection/:id` | `{ "data": … }` replaces or creates the entry |
| DELETE | `/api/admin/content/:collection/:id` | deletes it (the files will not bring it back) |
| POST | `/api/admin/content/:collection/:id/reset` | back to the file value |

## Mods

A mod is a folder in `mods/<id>/`. Enable it with `MODS=<id>`. Two examples ship in this repo:
`mods/example-cheap-potions` (data) and `mods/example-welcome` (rules).

```
mods/my-mod/
  mod.json          { "id": "my-mod", "version": "1.0.0", "name": "…", "requires": ["other-mod"] }
  content/*.json    data mod: one file per collection
  server.js         rule mod (optional)
```

### Data mods

Each `content/<collection>.json` is `{ "<entryId>": entry | null }`:
objects are **deep-merged** into the existing entry (or added as new), `null` **removes** the entry.
Arrays and plain values are replaced. Example – cheaper potions and a new item for sale:

```json
// content/shops.json
{ "merchant_general": { "POTION_RED": 10, "POTION_ELDER": 300 } }
// content/items.json
{ "POTION_ELDER": { "name": "Elder Potion", "icon": "🧪", "type": "consumable", "effect": "heal_hp", "value": 100 } }
```

Server tables (`shops`, `sellPrices`, `monsterLoot`, `spellRules`, `classStats`, `startingKits`, `recipes`…)
are changed in place, so the game rules use the modded values. Recipe ids are `PROFESSION:RESULT`.
Everything is validated at startup: an unknown mod, a missing `requires`, an unknown collection or a
malformed entry stops the server with a clear `Mod "<id>": …` error. Bonfire changes need `npm run build:world`.

### Rule mods

`server.js` runs **only on the server** (clients never execute mod code):

```js
export default function register(api) {
  api.registerChatCommand('/roll', ({ player, args, reply }) => reply(`${player.username} rolls ${1 + Math.floor(Math.random() * 6)}`));
  api.on('onKill', ({ npcType, killerId }) => api.log(`${npcType.name} killed by ${killerId}`));
}
```

Hooks: `onPlayerDeath { socketId, player }`, `onKill { npcType, instanceId, killerId, rewards }`,
`onEnterMap { socketId, player, map, previousMap }`. `api.content` is the modded content (read-only).
A failing handler is logged and never crashes the server.

## Multiple servers / unofficial servers

Each server is an independent world: its own MongoDB, accounts and characters (no shared login).
The official web client shows a server picker on the login screen:

- **Official servers** are listed in the client's `SERVERS` env var (see the web client's `docs/MULTI_SERVER.md`).
- **Unofficial servers**: players add your URL with the "+" button, or you share a link
  `https://<official-client>/?server=https://your-server.example`.

To let the official client connect to your own server, deploy this repo with its own `MONGODB_URI`
and `JWT_SECRET`, set `SERVER_NAME`, and allow the official client's origin in `CORS_ORIGIN`
(or `CORS_ORIGIN=*` for a public server). `/health` returns `name`, `region`, `onlinePlayers`
and `protocolVersion` for the picker.

## Tests

Each system has its own script, e.g. `npm run test:content` (content + mods), `npm run test:economy`,
`npm run test:security`. See `package.json` for the full list.

## License

Not decided yet (see the open-source roadmap in the web repo, `docs/OPEN_SOURCE.md`).

## Bot AI

Server bots (`src/systems/BotBrain.js`) behave like players: they read nearby/private/party chat and reply,
accept or send party invites and follow/assist the party, trade through the regular `TradeSystem`
(they only confirm trades where they don't lose value), and fight hostile monsters (PvP only in self-defence
and only where PvP rules allow it). All actions go through the same server systems and validations as players.

- **Rewards:** monster kills give bots experience and gold through `NPCManager.updatePlayerRewards`
  (class modifier, rested exp, level-ups) and the party split rules of `PartySystem.shareRewards`.
- **Following across maps:** when the party leader changes map, the bot walks to the edge/portal the leader
  used and crosses with the same `MapManager.validateMapChange` check as `player_move`.
- **Criminality:** bots have `criminalStatus`; hitting a player adds points with the same rule as
  `player_attack` (`PlayerDamage.pvpCriminalityGain`).

Dialogue and decisions use an LLM when configured; otherwise (or if the call fails) a rule-based fallback is used:

| Variable | Description |
|---|---|
| `BOT_AI_API_KEY` | API key (falls back to `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`). Without a key, bots use the fallback. |
| `BOT_AI_PROVIDER` | `openai` (default, any `/chat/completions`-compatible API) or `anthropic` |
| `BOT_AI_MODEL` | Model (default `gpt-4o-mini` / `claude-haiku-4-5`) |
| `BOT_AI_BASE_URL` | Optional API base URL |
| `BOT_AI_TIMEOUT_MS` | Request timeout (default 8000) |
| `BOT_AI_ENABLED` | `false` disables the LLM even if a key is set |

Per bot (admin API): `ai` (use the LLM), `personality`, `gold` and `inventory` (items it can trade).
Test: `npm run test:botbrain`.
