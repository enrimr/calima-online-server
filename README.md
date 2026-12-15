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
| `CORS_ORIGIN` | Allowed web client origins (comma separated) |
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

## Tests

Each system has its own script, e.g. `npm run test:content` (content + mods), `npm run test:economy`,
`npm run test:security`. See `package.json` for the full list.

## License

Not decided yet (see the open-source roadmap in the web repo, `docs/OPEN_SOURCE.md`).
