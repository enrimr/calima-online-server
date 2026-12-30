/**
 * Unique accessories: named items with fixed bonuses (no random rarity) worn in the
 * ring / amulet / belt equipment slots.
 *
 * This table is the code seed of the balance config in the DB (config/balanceConfig.js,
 * path `equipment.accessories`): the DB wins after the first start and the web client receives it
 * on connect (`balance_config`), so names, slots, bonuses and drops can be edited without a deploy.
 *
 * Bonuses are never stored in the character: they are added on the fly from what is equipped
 * (effectiveStats / accessoryBonuses), so unequipping restores the base stats.
 *
 *   strength      +N Fuerza    (melee damage: config/balance.js attributeBonus)
 *   dexterity     +N Agilidad  (arrow damage)
 *   intelligence  +N Inteligencia (spell damage)
 *   constitution  +N Constitución
 *   charisma      +N Carisma
 *   defense       +N% damage reduction (same cap as armor: MAX_ARMOR_REDUCTION)
 *
 * drops: [{ npcTypeId, chance }] monster loot (data/monsterLoot.js).
 */

export const ACCESSORY_SLOTS = ['ring', 'amulet', 'belt'];
export const ATTRIBUTE_KEYS = ['strength', 'dexterity', 'intelligence', 'constitution', 'charisma'];
export const ACCESSORY_BONUS_KEYS = [...ATTRIBUTE_KEYS, 'defense'];

export const UNIQUE_ACCESSORIES = {
  // Anillos
  RING_BEAR: { name: 'Anillo del Oso Pardo', slot: 'ring', bonuses: { strength: 6, constitution: 2 }, drops: [{ npcTypeId: 16, chance: 0.03 }, { npcTypeId: 7, chance: 0.02 }] },
  RING_HAWK: { name: 'Anillo del Halcón', slot: 'ring', bonuses: { dexterity: 6, charisma: 2 }, drops: [{ npcTypeId: 8, chance: 0.03 }, { npcTypeId: 36, chance: 0.04 }] },
  RING_SAGE: { name: 'Anillo del Sabio Guanche', slot: 'ring', bonuses: { intelligence: 6, charisma: 2 }, drops: [{ npcTypeId: 9, chance: 0.03 }, { npcTypeId: 34, chance: 0.04 }] },
  RING_MAGMA: { name: 'Anillo de Magma', slot: 'ring', bonuses: { strength: 4, intelligence: 4 }, drops: [{ npcTypeId: 35, chance: 0.03 }, { npcTypeId: 37, chance: 0.08 }] },
  // Cinturones
  BELT_TROLL: { name: 'Cinturón del Troll', slot: 'belt', bonuses: { constitution: 6, defense: 3 }, drops: [{ npcTypeId: 17, chance: 0.03 }, { npcTypeId: 20, chance: 0.03 }] },
  BELT_GIANT: { name: 'Cinturón del Gigante', slot: 'belt', bonuses: { strength: 8 }, drops: [{ npcTypeId: 21, chance: 0.04 }] },
  BELT_HUNTER: { name: 'Cinturón del Cazador', slot: 'belt', bonuses: { dexterity: 5, defense: 2 }, drops: [{ npcTypeId: 11, chance: 0.03 }, { npcTypeId: 41, chance: 0.08 }] },
  // Amuletos
  AMULET_TIBICENA: { name: 'Amuleto del Tibicena', slot: 'amulet', bonuses: { strength: 3, dexterity: 3, constitution: 3 }, drops: [{ npcTypeId: 41, chance: 0.1 }] },
  AMULET_GUAYOTA: { name: 'Amuleto de Guayota', slot: 'amulet', bonuses: { intelligence: 8, defense: 2 }, drops: [{ npcTypeId: 42, chance: 0.15 }] },
  AMULET_DRAGON: { name: 'Amuleto del Dragón Ancestral', slot: 'amulet', bonuses: { strength: 5, intelligence: 5, defense: 4 }, drops: [{ npcTypeId: 12, chance: 0.15 }, { npcTypeId: 24, chance: 0.05 }] }
};

const plain = e => (e && typeof e.toObject === 'function' ? e.toObject() : e);
const baseId = id => String(id ?? '').split('~')[0];

/** Definition of a unique accessory (null if the id is not one). */
export function accessoryDef(itemId) {
  if (typeof itemId !== 'string') return null;
  const def = UNIQUE_ACCESSORIES[baseId(itemId)];
  return def && typeof def === 'object' && ACCESSORY_SLOTS.includes(def.slot) ? def : null;
}
export const isAccessory = itemId => !!accessoryDef(itemId);

/** Sum of the bonuses of every unique accessory equipped ({ slot: itemId }). Only in its own slot. */
export function accessoryBonuses(equipment) {
  const total = Object.fromEntries(ACCESSORY_BONUS_KEYS.map(k => [k, 0]));
  const eq = plain(equipment);
  if (!eq || typeof eq !== 'object') return total;
  for (const slot of ACCESSORY_SLOTS) {
    const def = accessoryDef(eq[slot]);
    if (!def || def.slot !== slot) continue;
    for (const k of ACCESSORY_BONUS_KEYS) {
      const v = Number(def.bonuses?.[k]);
      if (Number.isFinite(v)) total[k] += Math.trunc(v);
    }
  }
  return total;
}

/**
 * Character stats with the accessory bonuses added to the attributes (a new object: the stored
 * stats are not touched, so unequipping restores them).
 */
export function effectiveStats(stats, equipment) {
  const base = plain(stats) || {};
  const b = accessoryBonuses(equipment);
  const out = { ...base };
  for (const k of ATTRIBUTE_KEYS) {
    if (b[k] && Number.isFinite(Number(base[k]))) out[k] = Number(base[k]) + b[k];
  }
  return out;
}

/**
 * Drops an accessory in the wrong slot (a ring in the belt slot, or a normal item in an accessory
 * slot). Returns { equipment, removed } like filterEquipmentForClass.
 */
export function filterAccessorySlots(equipment) {
  if (!equipment || typeof equipment !== 'object') return { equipment, removed: [] };
  const out = { ...equipment }, removed = [];
  for (const slot of ACCESSORY_SLOTS) {
    const id = out[slot];
    if (!id) continue;
    const def = accessoryDef(id);
    if (!def || def.slot !== slot) { out[slot] = null; removed.push(id); }
  }
  return { equipment: out, removed };
}

/** Accessory drops of a monster: [{ item, chance }] */
export function accessoryDropsFor(npcTypeId) {
  const out = [];
  for (const [id, def] of Object.entries(UNIQUE_ACCESSORIES)) {
    if (!accessoryDef(id) || !Array.isArray(def.drops)) continue;
    for (const d of def.drops) {
      if (Number(d?.npcTypeId) === Number(npcTypeId) && d.chance > 0) out.push({ item: id, chance: Math.min(1, Number(d.chance)) });
    }
  }
  return out;
}
