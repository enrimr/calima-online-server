/**
 * Balance configuration in the database (master copy).
 *
 *   code (config/classes.js, config/balance.js)  ──first start, empty DB──▶  MongoDB `gamesettings` { key: 'balance' }
 *                                                                              │  edited in the DB
 *   server tables (damage, armor, class rules)  ◀──── every start ─────────────┘
 *   web client  ◀── socket 'balance_config' (on connect) + game_joined.balanceConfig
 *
 * The DB document is written only when it does not exist; after that the DB wins and the code
 * values are only the fallback for keys missing in the DB (e.g. a class added in a later version).
 * Changing a value in the DB takes effect after a server restart (or reloadBalanceConfig()).
 *
 * Class start stats are NOT here: they are already a DB content collection (`classStats`,
 * content/ContentStore.js, editable from the admin panel). They are sent to the client read-only.
 *
 * The tables are updated in place, so every module that imports them sees the current values.
 * `store` is a small adapter ({ get, insert }) so this is testable without MongoDB.
 */
import {
  CLASS_START_STATS, CLASS_LEVEL_MODS, CLASS_DAMAGE_TAKEN, CLASS_ABILITIES, CLASS_ALIASES,
  HEAVY_ARMOR, MAGIC_ONLY_SPELLS
} from './classes.js';
import {
  PLAYER_MELEE, WEAPON_BONUS, ARMOR_REDUCTION, NPC_DEFENSE, SPELL_BALANCE, setBalanceScalars, balanceScalars
} from './balance.js';
import { UNIQUE_ACCESSORIES } from './accessories.js';

export const BALANCE_CONFIG_KEY = 'balance';
export const BALANCE_CONFIG_VERSION = 1;

/**
 * Race modifiers (same values as js/systems/CharacterManager.js RACES in the web client).
 * stats: attribute bonus; skillBonus: skill learning multiplier (<1 = learns faster).
 * The server does not apply them to combat yet (see docs/balanceo-razas-clases.md); they live here so
 * the DB is the single place to edit them and the web client gets them on connect.
 */
export const RACE_BALANCE = {
  human: { stats: { strengthBonus: 0, dexterityBonus: 0, constitutionBonus: 0, intelligenceBonus: 0, charismaBonus: 0 } },
  dwarf: { stats: { strengthBonus: 1, dexterityBonus: -1, constitutionBonus: 2, intelligenceBonus: 0, charismaBonus: -1 }, skillBonus: { MINING: 0.8, BLACKSMITHING: 0.8 } },
  creature: { stats: { strengthBonus: -1, dexterityBonus: 1, constitutionBonus: -1, intelligenceBonus: 2, charismaBonus: 0 }, skillBonus: { MAGIC: 0.8, MEDITATE: 0.8 } },
  triton: { stats: { strengthBonus: 0, dexterityBonus: 1, constitutionBonus: 1, intelligenceBonus: 0, charismaBonus: -1 }, skillBonus: { FISHING: 0.8, NAVIGATION: 0.8 } },
  gallotia: { stats: { strengthBonus: 1, dexterityBonus: 2, constitutionBonus: 0, intelligenceBonus: -1, charismaBonus: -1 }, skillBonus: { STEALTH: 0.8, TAMING: 0.8 } },
  elf: { stats: { strengthBonus: -1, dexterityBonus: 2, constitutionBonus: -1, intelligenceBonus: 1, charismaBonus: 1 }, skillBonus: { RANGED: 0.8, MAGIC: 0.9 } },
  orc: { stats: { strengthBonus: 3, dexterityBonus: 0, constitutionBonus: 1, intelligenceBonus: -2, charismaBonus: -1 }, skillBonus: { COMBAT: 0.8, MINING: 0.9 } },
  drago: { stats: { strengthBonus: 1, dexterityBonus: -2, constitutionBonus: 3, intelligenceBonus: 1, charismaBonus: -1 }, skillBonus: { WOODCUTTING: 0.8, ALCHEMY: 0.8 } }
};

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => structuredClone(v);

/** Deep merge: objects merge recursively, everything else (arrays included) is replaced by `patch`. */
function merge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? clone(base) : clone(patch);
  const out = clone(base);
  for (const [k, v] of Object.entries(patch)) out[k] = isPlainObject(v) && isPlainObject(out[k]) ? merge(out[k], v) : clone(v);
  return out;
}

/** Live tables: config path -> object/array updated in place. */
const OBJECT_TABLES = {
  'classes.levelMods': CLASS_LEVEL_MODS,
  'classes.damageTaken': CLASS_DAMAGE_TAKEN,
  'classes.abilities': CLASS_ABILITIES,
  races: RACE_BALANCE,
  'damage.playerMelee': PLAYER_MELEE,
  'damage.weaponBonus': WEAPON_BONUS,
  'damage.armorReduction': ARMOR_REDUCTION,
  'damage.npcDefense': NPC_DEFENSE,
  'damage.spells': SPELL_BALANCE,
  // Unique accessories (rings, amulets, belts): config/accessories.js
  'equipment.accessories': UNIQUE_ACCESSORIES
};
const ARRAY_TABLES = {
  'equipment.heavyArmor': HEAVY_ARMOR,
  'equipment.magicOnlySpells': MAGIC_ONLY_SPELLS
};

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.'), last = keys.pop();
  let o = obj;
  for (const k of keys) o = (o[k] ??= {});
  o[last] = value;
}

/** Current values of the tables, in the shape stored in the DB. */
export function currentBalanceConfig() {
  const cfg = { version: BALANCE_CONFIG_VERSION };
  for (const [path, table] of Object.entries(OBJECT_TABLES)) setPath(cfg, path, clone(table));
  for (const [path, arr] of Object.entries(ARRAY_TABLES)) setPath(cfg, path, [...arr]);
  const s = balanceScalars();
  setPath(cfg, 'damage.attributeBonus', { neutral: s.attributeNeutral, divisor: s.attributeDivisor });
  setPath(cfg, 'damage.defaultWeaponBonus', s.defaultWeaponBonus);
  setPath(cfg, 'damage.maxArmorReduction', s.maxArmorReduction);
  return cfg;
}

/** Values defined in the code (snapshot taken when the module loads, before any DB value). */
export const CODE_BALANCE_CONFIG = Object.freeze(currentBalanceConfig());
export const defaultBalanceConfig = () => clone(CODE_BALANCE_CONFIG);

/**
 * Applies a config (usually the DB document) to the live tables. Missing keys keep the code value;
 * values with the wrong type are ignored. Returns the effective config.
 */
export function applyBalanceConfig(cfg) {
  const eff = merge(CODE_BALANCE_CONFIG, isPlainObject(cfg) ? cfg : {});
  for (const [path, table] of Object.entries(OBJECT_TABLES)) {
    const next = getPath(eff, path);
    if (!isPlainObject(next)) continue;
    for (const k of Object.keys(table)) delete table[k];
    Object.assign(table, next);
  }
  for (const [path, arr] of Object.entries(ARRAY_TABLES)) {
    const next = getPath(eff, path);
    if (!Array.isArray(next)) continue;
    arr.length = 0;
    arr.push(...next.filter(v => typeof v === 'string'));
  }
  const attr = eff.damage?.attributeBonus || {};
  setBalanceScalars({
    attributeNeutral: attr.neutral, attributeDivisor: attr.divisor,
    defaultWeaponBonus: eff.damage?.defaultWeaponBonus, maxArmorReduction: eff.damage?.maxArmorReduction
  });
  return currentBalanceConfig();
}

/** Resets the tables to the code values (tests). */
export const resetBalanceConfig = () => applyBalanceConfig(CODE_BALANCE_CONFIG);

/** What the web client receives: the effective config plus read-only class data. */
export function clientBalanceConfig() {
  const cfg = currentBalanceConfig();
  cfg.classes = { ...cfg.classes, startStats: clone(CLASS_START_STATS), aliases: { ...CLASS_ALIASES } };
  return cfg;
}

export function mongoBalanceStore(Model) {
  return {
    get: async () => (await Model.findOne({ key: BALANCE_CONFIG_KEY }).lean())?.data ?? null,
    // $setOnInsert: never overwrites a document created meanwhile
    insert: data => Model.updateOne({ key: BALANCE_CONFIG_KEY }, { $setOnInsert: { key: BALANCE_CONFIG_KEY, data } }, { upsert: true })
  };
}

/**
 * Startup: seeds the DB with the code values when empty, otherwise loads the DB values.
 * @returns {Promise<{ seeded: boolean, config: object }>}
 */
export async function syncBalanceConfigWithDb(store) {
  const stored = await store.get();
  if (!isPlainObject(stored)) {
    const data = defaultBalanceConfig();
    await store.insert(data);
    return { seeded: true, config: applyBalanceConfig(data) };
  }
  return { seeded: false, config: applyBalanceConfig(stored) };
}
