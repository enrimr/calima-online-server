/**
 * Distancia de detección y botín de los monstruos online (por npcTypeId).
 *
 * - Detección: a menos de esa distancia (casillas) el monstruo te ve, te persigue y te ataca.
 *   Si te alejas más de detección + CHASE_LEASH_EXTRA, te suelta.
 * - Botín: { item, chance (0-1), min, max }. `item` es el id de objeto del cliente
 *   (ITEM_TYPES de la web, p. ej. 'PELT', 'FANG', 'SWORD_IRON'). Se entrega a quien remata
 *   al monstruo (evento `npc_loot_dropped`, solo a su socket) y el cliente lo mete en el inventario.
 *
 * Mismo criterio que el modo local de la web (js/entities/EnemyTypes.js).
 */

import { WEAPON_BONUS, ARMOR_REDUCTION } from '../config/balance.js';
import { rollRarity, parseItemId, RARITIES } from './itemRarity.js';
import { rollSeasonalItem } from './seasonalLoot.js';
import { accessoryDropsFor } from '../config/accessories.js';

/** Armas y armaduras (las que pueden salir con rareza) */
export function isEquippable(itemId) {
  return itemId in WEAPON_BONUS || itemId in ARMOR_REDUCTION;
}

export const DEFAULT_DETECTION_RANGE = 6;
export const CHASE_LEASH_EXTRA = 4;

const L = (item, chance, min = 1, max = min) => ({ item, chance, min, max });

/** npcTypeId -> { name, detection, loot } */
export const MONSTER_LOOT = {
  1:  { name: 'Goblin',                 detection: 6,  loot: [L('GOBLIN_EAR', 0.6), L('SWORD', 0.05), L('HELMET_LEATHER', 0.05)] },
  2:  { name: 'Araña Gigante',          detection: 6,  loot: [L('SPIDER_SILK', 0.7, 1, 2), L('POTION_GREEN', 0.1)] },
  3:  { name: 'Lobo Salvaje',           detection: 9,  loot: [L('PELT', 0.7), L('FANG', 0.4, 1, 2)] },
  4:  { name: 'Goblin Bandido',         detection: 7,  loot: [L('GOBLIN_EAR', 0.6), L('POTION_RED', 0.25), L('BOW', 0.05), L('ARMOR_LEATHER', 0.05)] },
  5:  { name: 'Lobo Sombrío',           detection: 10, loot: [L('PELT', 0.8, 1, 2), L('FANG', 0.5, 1, 2)] },
  6:  { name: 'Araña de Cueva',         detection: 6,  loot: [L('SPIDER_SILK', 0.8, 1, 3), L('POTION_GREEN', 0.15)] },
  7:  { name: 'Orco Guerrero',          detection: 7,  loot: [L('FANG', 0.4), L('SWORD_IRON', 0.06), L('SHIELD_IRON', 0.05)] },
  8:  { name: 'Huargo de Montaña',      detection: 11, loot: [L('PELT', 0.85, 1, 2), L('FANG', 0.6, 1, 2)] },
  9:  { name: 'Tejedora Abisal',        detection: 7,  loot: [L('SPIDER_SILK', 0.9, 2, 4), L('POTION_BLUE', 0.3)] },
  10: { name: 'Señor de la Guerra Orco', detection: 9, loot: [L('SWORD_IRON', 0.3), L('ARMOR_PLATE', 0.2), L('HELMET_FULL', 0.2)] },
  11: { name: 'León Fiero',             detection: 10, loot: [L('PELT', 0.85, 1, 2), L('FANG', 0.6, 1, 2)] },
  12: { name: 'Gran Dragón Ancestral',  detection: 13, loot: [L('DRAGON_SCALE', 1, 5, 9), L('GOLD_INGOT', 0.8, 2, 4), L('ARMOR_PLATE_GOLD', 0.5), L('HELMET_GOLD', 0.5), L('SCIMITAR', 0.25)] },
  13: { name: 'Monoloco',               detection: 8,  loot: [L('PELT', 0.5), L('POTION_RED', 0.2)] },
  14: { name: 'Slime',                  detection: 4,  loot: [L('SLIME_GEL', 0.7, 1, 2)] },
  15: { name: 'Murciélago',             detection: 7,  loot: [L('BAT_WING', 0.6, 1, 2)] },
  16: { name: 'Oso Pardo',              detection: 7,  loot: [L('PELT', 0.8, 1, 2), L('FANG', 0.3)] },
  17: { name: 'Troll de las Cavernas',  detection: 6,  loot: [L('TROLL_HIDE', 0.6), L('POTION_RED', 0.2)] },
  18: { name: 'Cabra Montesa',          detection: 5,  loot: [L('PELT', 0.6), L('FANG', 0.2), L('PELLICO_MAHO', 0.05)] },
  19: { name: 'Troll',                  detection: 6,  loot: [L('TROLL_HIDE', 0.7), L('HELMET_FULL', 0.04)] },
  20: { name: 'Troll de Montaña',       detection: 6,  loot: [L('TROLL_HIDE', 0.8, 1, 2), L('SHIELD_IRON', 0.05)] },
  21: { name: 'Gigante de Montaña',     detection: 8,  loot: [L('TROLL_HIDE', 0.5), L('ARMOR_PLATE', 0.06)] },
  22: { name: 'Gólem de Piedra',        detection: 5,  loot: [L('STONE_CORE', 0.5), L('IRON_ORE', 0.6, 2, 4)] },
  23: { name: 'Guardián Ancestral',     detection: 8,  loot: [L('STONE_CORE', 0.7), L('ARMOR_PLATE', 0.12), L('HELMET_GOLD', 0.06), L('TRIDENTE_ATLANTE', 0.06), L('CORAZA_ORICALCO', 0.04)] },
  24: { name: 'Dragón',                 detection: 11, loot: [L('DRAGON_SCALE', 1, 2, 4), L('GOLD_ORE', 0.6, 2, 4), L('ARMOR_PLATE_GOLD', 0.15), L('HELMET_GOLD', 0.1)] },
  31: { name: 'Esqueleto',              detection: 6,  loot: [L('IRON_ORE', 0.4, 1, 2), L('SWORD', 0.06), L('SHIELD', 0.04)] },
  32: { name: 'Escorpión Gigante',      detection: 5,  loot: [L('FANG', 0.5), L('POTION_GREEN', 0.2)] },
  33: { name: 'Cangrejo Gigante',       detection: 4,  loot: [L('FISH', 0.6, 1, 2), L('SHIELD_BRONZE', 0.03), L('ELIXIR_ATLANTE', 0.15)] },
  34: { name: 'Elemental de Hielo',     detection: 8,  loot: [L('SILVER_ORE', 0.6, 1, 3), L('POTION_BLUE', 0.3)] },
  35: { name: 'Demonio de Lava',        detection: 8,  loot: [L('COAL', 0.7, 2, 4), L('GOLD_ORE', 0.2), L('POTION_RED', 0.25)] },
  36: { name: 'Dragoncillo',            detection: 9,  loot: [L('DRAGON_SCALE', 0.4), L('FANG', 0.5)] },
  38: { name: 'Lagarto Gigante',        detection: 5,  loot: [L('FANG', 0.5), L('QUESO_MAJORERO', 0.15), L('GOFIO', 0.25), L('TEZEZE_MAHO', 0.05), L('BONETE_MAHO', 0.05)] },
  41: { name: 'Tibicena',               detection: 10, loot: [L('FANG', 1, 2, 4), L('PELT', 0.8, 1, 2), L('GOLD_INGOT', 0.4), L('POTION_RED', 0.5, 1, 2), L('BANOT_GUANCHE', 0.2), L('TAMARCO_MENCEY', 0.15)] },
  42: { name: 'Guayota',                detection: 12, loot: [L('LEGEND_SCEPTER', 0.35), L('GOLD_INGOT', 0.8, 2, 4), L('COAL', 0.8, 3, 6), L('DRAGON_SCALE', 0.5, 1, 2), L('ARMOR_PLATE_GOLD', 0.3), L('TARJA_DRAGO', 0.3), L('TAMARCO_MENCEY', 0.2)] },
  37: { name: 'Dragón de Magma',        detection: 11, loot: [L('DRAGON_SCALE', 1, 3, 6), L('GOLD_INGOT', 0.6, 1, 3), L('COAL', 0.8, 3, 6), L('ARMOR_PLATE_GOLD', 0.25), L('SCIMITAR', 0.15)] }
};

/** Distancia de detección de un tipo (si no está en la tabla, la de la BD o la por defecto) */
export function getDetectionRange(npcTypeId, fallback) {
  return MONSTER_LOOT[npcTypeId]?.detection ?? fallback ?? DEFAULT_DETECTION_RANGE;
}

/**
 * Tira el botín de un tipo de monstruo.
 * @returns {Array<{itemId: string, amount: number}>}
 */
export function rollMonsterLoot(npcTypeId, rng = Math.random, date = new Date()) {
  const drops = [];
  // + accesorios únicos que suelta este monstruo (config/accessories.js, editable en la BD)
  const loot = [...(MONSTER_LOOT[npcTypeId]?.loot || []), ...accessoryDropsFor(npcTypeId).map(d => L(d.item, d.chance))];
  // Navidad: pieza de temporada (ver data/seasonalLoot.js), con su rareza como cualquier equipo
  const seasonal = loot.length ? rollSeasonalItem(rng, date) : null;
  for (const e of seasonal ? [...loot, L(seasonal, 1)] : loot) {
    if (rng() >= e.chance) continue;
    const amount = e.min + Math.floor(rng() * (e.max - e.min + 1));
    if (!isEquippable(e.item)) { drops.push({ itemId: e.item, amount }); continue; }
    // Armas y armaduras: cada una tira su rareza (normal, mágico, raro o legendario)
    for (let i = 0; i < amount; i++) {
      const itemId = rollRarity(e.item, rng);
      const { rarity } = parseItemId(itemId);
      drops.push(rarity ? { itemId, amount: 1, rarity: RARITIES[rarity].key } : { itemId, amount: 1 });
    }
  }
  return drops;
}
