/**
 * Game content as data: the base of the mod system.
 *
 * Content = collections of entries keyed by id. Two sources:
 *  - content/base/*.json  (items, spells, monsters, npcs, classes) exported from the web client
 *    with `node tools/exportContent.mjs` (web repo). Served to clients.
 *  - the server's own rule tables (shops, sell prices, recipes, loot…). Mods change them
 *    IN PLACE, so the systems that already import them see the modded values.
 *
 * Data mods: mods/<id>/mod.json + mods/<id>/content/<collection>.json, enabled with MODS=a,b,c
 * (load order = override order). Each collection file is `{ "<entryId>": entry | null }`:
 * objects are deep-merged into the existing entry (or added), `null` removes the entry.
 *
 * Everything is validated at startup; a broken mod stops the server with a clear ModError.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { SHOPS, SHOP_STOCK, SELL_PRICES, RESOURCES, CRAFT_RECIPES, CLASS_SKILL_MODS } from '../data/economyData.js';
import { MONSTER_LOOT } from '../data/monsterLoot.js';
import { BONFIRES } from '../data/bonfires.js';
import { SPELL_RULES } from '../systems/SpellRules.js';
import { CLASS_START_STATS } from '../config/classes.js';
import { CLASS_STARTING_KITS } from '../config/startingKits.js';
import { BASE_MONSTER_TYPES, EXTRA_MONSTER_TYPES, ANIMAL_TYPES } from '../data/onlineSpawns.js';
import { MONSTER_BALANCE, applyMonsterBalance } from '../config/balance.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_CONTENT_DIR = join(ROOT, 'content', 'base');
export const DEFAULT_MODS_DIR = join(ROOT, 'mods');

/** Collections exported from the web client (data only, served as-is) */
export const BASE_COLLECTIONS = ['items', 'spells', 'monsters', 'npcs', 'classes'];

const recipeKey = r => `${r.profession}:${r.result}`;

/**
 * Server rule tables. `get` returns a keyed object; `set` writes it back in place.
 * Object tables are mutated directly; array tables are rebuilt in the same array.
 */
function objectTable(obj) {
  return { get: () => obj, set: next => { for (const k of Object.keys(obj)) delete obj[k]; Object.assign(obj, next); } };
}
function arrayTable(arr, keyOf) {
  return {
    get: () => Object.fromEntries(arr.map(e => [keyOf(e), e])),
    set: next => { arr.length = 0; arr.push(...Object.values(next)); }
  };
}
/**
 * Online NPC types (enemies and animals) keyed by npcTypeId: data/onlineSpawns.js with the
 * numbers of config/balance.js. Every type has its full definition (name, stats, behavior…);
 * a balance-only type without definition would get a partial entry. NPCManager writes this table into the `npcs` MongoDB collection on startup.
 */
export const NPC_TYPES = {};
for (const def of [...BASE_MONSTER_TYPES, ...EXTRA_MONSTER_TYPES, ...ANIMAL_TYPES]) NPC_TYPES[def.npcTypeId] = structuredClone(def);
for (const id of Object.keys(MONSTER_BALANCE)) {
  if (!NPC_TYPES[id]) NPC_TYPES[id] = applyMonsterBalance({ npcTypeId: Number(id) });
}

export const RULE_TABLES = {
  npcTypes: objectTable(NPC_TYPES),
  shops: objectTable(SHOPS),
  shopStock: objectTable(SHOP_STOCK),
  sellPrices: objectTable(SELL_PRICES),
  resources: objectTable(RESOURCES),
  classSkillMods: objectTable(CLASS_SKILL_MODS),
  monsterLoot: objectTable(MONSTER_LOOT),
  spellRules: objectTable(SPELL_RULES),
  classStats: objectTable(CLASS_START_STATS),
  startingKits: objectTable(CLASS_STARTING_KITS),
  recipes: arrayTable(CRAFT_RECIPES, recipeKey),
  bonfires: arrayTable(BONFIRES, b => b.id)
};

// Unmodded copy of the rule tables, so reloading content (tests, admin tools) starts from scratch
const PRISTINE_RULES = Object.fromEntries(Object.entries(RULE_TABLES).map(([k, t]) => [k, structuredClone(t.get())]));

export class ModError extends Error {
  constructor(mod, message) {
    super(`Mod "${mod}": ${message}`);
    this.name = 'ModError';
    this.mod = mod;
  }
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => structuredClone(v);

/** Deep merge: plain objects merge recursively, everything else (arrays included) replaces */
export function deepMerge(target, patch) {
  if (!isPlainObject(target) || !isPlainObject(patch)) return clone(patch);
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : clone(v);
  return out;
}

function readJson(file, owner) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (err) {
    throw new ModError(owner, `cannot read ${file}: ${err.message}`);
  }
}

/** Applies one collection patch ({ id: entry|null }) and returns the new collection */
export function applyPatch(collection, patch, { modId, name }) {
  if (!isPlainObject(patch)) throw new ModError(modId, `content/${name}.json must be an object { "<id>": entry | null }`);
  const out = { ...collection };
  const sample = Object.values(collection).find(v => v !== undefined);
  const scalar = sample !== undefined && !isPlainObject(sample);
  for (const [id, entry] of Object.entries(patch)) {
    if (!/^[A-Za-z0-9_:.-]{1,64}$/.test(id)) throw new ModError(modId, `${name}: invalid id "${id}"`);
    if (entry === null) { delete out[id]; continue; }
    if (scalar) {
      if (typeof entry !== typeof sample) throw new ModError(modId, `${name}.${id} must be a ${typeof sample}`);
      out[id] = entry;
      continue;
    }
    if (!isPlainObject(entry)) throw new ModError(modId, `${name}.${id} must be an object or null`);
    if (!(id in out) && name === 'items' && typeof entry.name !== 'string') {
      throw new ModError(modId, `new item "${id}" needs a "name"`);
    }
    out[id] = deepMerge(out[id], entry);
  }
  return out;
}

/** Reads and validates mods/<id>/mod.json for the enabled ids, in order */
export function readModManifests(modsDir, modIds) {
  const loaded = [];
  for (const id of modIds) {
    const dir = join(modsDir, id);
    const file = join(dir, 'mod.json');
    if (!existsSync(file)) throw new ModError(id, `not found (expected ${file})`);
    const manifest = readJson(file, id);
    if (manifest.id !== id) throw new ModError(id, `mod.json "id" must be "${id}"`);
    if (typeof manifest.version !== 'string') throw new ModError(id, 'mod.json needs a "version" string');
    for (const dep of manifest.requires || []) {
      if (!loaded.some(m => m.id === dep)) throw new ModError(id, `requires "${dep}", which must be listed before it in MODS`);
    }
    loaded.push({ id, version: manifest.version, name: manifest.name || id, description: manifest.description || '', dir });
  }
  return loaded;
}

export function parseModList(value) {
  return String(value || '').split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * Loads base content + server rule tables, applies data mods in order and returns the registry.
 * Rule tables are modified in place (call once at startup).
 */
export function loadContent({ contentDir = DEFAULT_CONTENT_DIR, modsDir = DEFAULT_MODS_DIR, modIds = [], branding } = {}) {
  const collections = {};
  for (const name of BASE_COLLECTIONS) {
    const file = join(contentDir, `${name}.json`);
    collections[name] = existsSync(file) ? readJson(file, 'base') : {};
  }
  for (const [name, table] of Object.entries(RULE_TABLES)) collections[name] = clone(PRISTINE_RULES[name]);

  const mods = readModManifests(modsDir, modIds);
  for (const mod of mods) {
    const dir = join(mod.dir, 'content');
    if (!existsSync(dir)) continue;
    for (const fileName of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
      const name = fileName.slice(0, -5);
      if (!(name in collections)) {
        throw new ModError(mod.id, `unknown collection "${name}" (valid: ${Object.keys(collections).join(', ')})`);
      }
      collections[name] = applyPatch(collections[name], readJson(join(dir, fileName), mod.id), { modId: mod.id, name });
    }
  }
  const modList = mods.map(({ id, version, name, description }) => ({ id, version, name, description }));
  const registry = { mods: modList, modDirs: mods.map(m => ({ id: m.id, dir: m.dir })), branding };
  // Content as it comes from files + mods (what "reset" goes back to when the DB overrides it)
  registry.fileCollections = clone(collections);
  setCollections(registry, collections);
  return registry;
}

/** Replaces the registry content: writes the rule tables in place and recomputes the version */
export function setCollections(registry, collections) {
  for (const [name, table] of Object.entries(RULE_TABLES)) table.set(clone(collections[name] || {}));
  if (registry.collections && registry.collections !== collections) {
    // Same object for whoever already holds it (rule mods get `content` once)
    for (const k of Object.keys(registry.collections)) delete registry.collections[k];
    Object.assign(registry.collections, collections);
  } else registry.collections = collections;
  registry.version = createHash('sha256').update(JSON.stringify({ collections, modList: registry.mods })).digest('hex').slice(0, 16);
  return registry;
}

/**
 * Rule mods: imports mods/<id>/server.js (if present) and calls its default export with the API.
 * Only the server runs mod code; clients only ever receive data.
 */
export async function loadRuleMods(registry, hooks, logger = console) {
  for (const { id, dir } of registry.modDirs) {
    const file = join(dir, 'server.js');
    if (!existsSync(file)) continue;
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.default !== 'function') throw new ModError(id, 'server.js must export a default function (api) => {}');
    await mod.default({
      on: (hook, fn) => hooks.on(hook, fn, id),
      registerChatCommand: (cmd, fn) => hooks.registerChatCommand(cmd, fn, id),
      content: registry.collections,
      log: (...args) => logger.log(`[mod ${id}]`, ...args)
    });
    logger.log(`🧩 Rule mod loaded: ${id}`);
  }
}

/** Public payload for GET /api/content */
export function publicContent(registry) {
  return { version: registry.version, branding: registry.branding, mods: registry.mods, content: registry.collections };
}
