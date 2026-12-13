// Rango de ataque: se mide SIEMPRE desde la posición que tiene el servidor (la que manda el
// cliente se ignora; si no, se podía pegar desde cualquier punto del mapa). +1 de margen para
// NPCs/bots, que pueden haberse movido una casilla mientras el golpe viaja.
export const ATTACK_RANGE = { melee: 1.5, ranged: 8, magic: 8 };
// Alcance de cada arco (mismos valores que ItemTypes.js del web); otros 'ranged': ATTACK_RANGE.ranged
export const BOW_RANGES = { BOW: 8, BOW_ELVEN: 10, BOW_LONG_ELVEN: 11 };
/** Alcance real de un tipo de ataque; para 'ranged' depende del arco equipado (weaponId). */
export function attackRange(weaponType, weaponId = null) {
  if (weaponType === 'ranged' && weaponId) {
    const r = BOW_RANGES[baseItemId(weaponId)];
    if (r) return r;
  }
  return ATTACK_RANGE[weaponType] ?? ATTACK_RANGE.melee;
}
export function outOfAttackRange(from, to, weaponType, slack = 0, weaponId = null) {
  if (!from || !to) return true;
  if (from.map && to.map && from.map !== to.map) return true;
  const range = attackRange(weaponType, weaponId);
  return Math.hypot(from.x - to.x, from.y - to.y) > range + slack;
}
export const xy = p => p && { x: p.x, y: p.y };

import { baseItemId } from '../data/itemRarity.js';

// Armas a distancia (arcos; la rareza va tras el id base, ver data/itemRarity.js)
export const RANGED_WEAPONS = new Set(['BOW', 'BOW_ELVEN', 'BOW_LONG_ELVEN']);
export const isRangedWeapon = id => !!id && RANGED_WEAPONS.has(baseItemId(id));

/**
 * Tipo de ataque real (para el rango): el cliente solo lo propone.
 * - 'magic' si es un hechizo de daño conocido (isDamageSpell).
 * - 'ranged' solo si pide distancia Y lleva un arco equipado (equipo del servidor).
 * - 'melee' en cualquier otro caso.
 */
export function resolveAttackType({ claimed, weaponId, isDamageSpell = false }) {
  if (isDamageSpell) return 'magic';
  if (claimed === 'ranged' && isRangedWeapon(weaponId)) return 'ranged';
  return 'melee';
}
