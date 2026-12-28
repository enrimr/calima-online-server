/**
 * Pastor: la clase que cuida a los animales.
 *
 *  - Los animales no le atacan nunca (ni la fauna que devuelve el golpe ni las bestias hostiles).
 *  - Hechizo «Curar Animal» (HEAL_ANIMAL): cura vida a un animal.
 *  - Hechizo «Fortalecer Animal» (EMPOWER_ANIMAL): sube un nivel al animal (hasta +5 sobre su
 *    nivel base), con más vida máxima y más golpe. Dura mientras el animal viva (al morir
 *    reaparece con sus stats normales).
 *
 * Los hechizos usan el sistema normal (SpellRules: maná, enfriamiento y hechizos conocidos) y
 * llegan por 'cast_status_spell'. Solo el pastor los conoce (se le dan al crear el personaje).
 */
import { resolveClass, CLASS_START_STATS } from '../config/classes.js';

export const ANIMAL_CARER_CLASS = 'pastor';

/**
 * Monstruos hostiles que son animales reales (bestias): lobos, arañas, osos, cabras, murciélagos,
 * escorpiones, cangrejos, lagartos, el mono y el león. No entran goblins, orcos, trolls,
 * gigantes, gólems, dragones, elementales, demonios, esqueletos, slimes ni la Tibicena (demonio).
 */
export const BEAST_TYPE_IDS = new Set([2, 3, 5, 6, 8, 9, 11, 13, 15, 16, 18, 32, 33, 38]);

/** ¿Es un animal? (fauna con behavior.animal o bestia hostil de BEAST_TYPE_IDS) */
export function isAnimalType(npcType) {
  if (!npcType) return false;
  return !!(npcType.behavior && npcType.behavior.animal) || BEAST_TYPE_IDS.has(Number(npcType.npcTypeId));
}

/** ¿Es un pastor? (acepta la clase en español o en inglés; clase desconocida no lo es) */
export function isAnimalCarer(player) {
  const cls = String(player?.class || '').toLowerCase();
  if (!cls || (!CLASS_START_STATS[cls] && cls !== 'shepherd')) return false;
  return resolveClass(cls) === ANIMAL_CARER_CLASS;
}

/** ¿Puede este NPC atacar a este jugador? (los animales nunca atacan al pastor) */
export function npcIgnoresPlayer(npcType, player) {
  return isAnimalType(npcType) && isAnimalCarer(player);
}

/** Hechizos de la clase (también en SpellRules.SPELL_RULES) */
export const HEAL_ANIMAL = 'HEAL_ANIMAL';
export const EMPOWER_ANIMAL = 'EMPOWER_ANIMAL';
export const ANIMAL_SPELLS = [HEAL_ANIMAL, EMPOWER_ANIMAL];
export const CLASS_SPELLS = { pastor: ANIMAL_SPELLS };

/** Hechizos propios de una clase */
export function classSpells(cls) {
  return isAnimalCarer({ class: cls }) ? CLASS_SPELLS[ANIMAL_CARER_CLASS] : [];
}

export const isAnimalSpell = (spellId) => ANIMAL_SPELLS.includes(spellId);

/** Máximo de niveles que se pueden sumar a un animal sobre su nivel base */
export const MAX_BONUS_LEVELS = 5;
/** Por cada nivel extra: +20% de vida máxima base y +15% de golpe base (mínimo +1) */
export const EMPOWER_HP_PER_LEVEL = 0.2;
export const EMPOWER_HIT_PER_LEVEL = 0.15;

/** Vida que cura «Curar Animal»: 20 + 4 por nivel del pastor */
export function animalHealAmount(casterLevel) {
  return 20 + 4 * Math.max(1, Number(casterLevel) || 1);
}

/** Stats de un animal con `bonus` niveles extra a partir de sus stats base (npcType.stats) */
export function empoweredStats(base, bonus) {
  const b = Math.max(0, Math.min(MAX_BONUS_LEVELS, Number(bonus) || 0));
  const minHit = base.minHit || 1;
  const maxHit = Math.max(minHit, base.maxHit || 5);
  const hit = (v) => v + Math.max(b, Math.round(v * EMPOWER_HIT_PER_LEVEL * b));
  return {
    level: (base.level || 1) + b,
    maxHp: Math.round(base.maxHp * (1 + EMPOWER_HP_PER_LEVEL * b)),
    minHit: b ? hit(minHit) : minHit,
    maxHit: b ? hit(maxHit) : maxHit
  };
}
