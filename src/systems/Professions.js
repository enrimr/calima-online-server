/**
 * Profesiones que se entrenan desde el cliente: guardado de skills (update_stats) y Domador.
 */
import { SKILL_KEYS, MAX_SKILL } from './AdminCharacterEdit.js';
import { classModifier, CLASS_TO_WEB } from './Economy.js';

/**
 * Mezcla las skills que reporta el cliente con las guardadas: solo claves conocidas, 0..100,
 * y nunca bajan (un cliente con valores por defecto no borra lo entrenado en otro).
 */
export function mergeReportedSkills(current = {}, reported) {
  const out = {};
  if (!reported || typeof reported !== 'object' || Array.isArray(reported)) return out;
  for (const key of SKILL_KEYS) {
    if (reported[key] === undefined || reported[key] === null) continue;
    const n = Number(reported[key]);
    if (!Number.isFinite(n)) continue;
    const v = Math.max(0, Math.min(MAX_SKILL, Math.floor(n)));
    const prev = Number(current?.[key]) || 0;
    if (v > prev) out[key] = v;
  }
  return out;
}

/** Bestias que se pueden domar además de los animales (lobos, osos…) por nombre */
const BEAST_NAME = /lobo|huargo|oso|jabal[ií]|ara[ñn]a|serpiente|murci[eé]lago|rata/i;
export const TAME_RANGE = 2;

/** ¿Se puede domar este tipo de NPC? Animales y bestias; nunca dragones, humanos ni guardias */
export function isTameable(npcType) {
  if (!npcType || npcType.behavior?.isGuard || npcType.type === 'guard') return false;
  if (npcType.behavior?.tameable === false) return false; // medusa, tortuga marina
  if (npcType.behavior?.animal || npcType.type === 'animal') return true;
  return BEAST_NAME.test(String(npcType.name || ''));
}

/** Probabilidad de domar según la skill de Domar y el nivel de la criatura (5%..95%) */
export function tameChance(taming, creatureLevel) {
  const t = Math.max(0, Number(taming) || 0);
  const lvl = Math.max(1, Number(creatureLevel) || 1);
  return Math.max(0.05, Math.min(0.95, 0.4 + (t - lvl * 3) / 100));
}

// ==================== DOMAR CABALLOS SALVAJES ====================
// Un caballo salvaje domado no es una mascota: pasa al inventario como el objeto «Caballo»
// (el mismo que vende el Mercader general) y sirve para cabalgar.

/** npcTypeId del caballo salvaje (onlineSpawns.js) */
export const WILD_HORSE_NPC_TYPE = 25;
/** Domar mínima para intentarlo con la clase y raza de referencia (guerrero humano) */
export const HORSE_TAME_BASE_SKILL = 30;
/**
 * Factor de raza sobre la skill mínima (appearance.race): 1 humano, 2 enano, 3 criatura,
 * 4 tritón, 5 gallotia. Las criaturas tienen afinidad con las bestias; a los enanos les cuesta más
 * con los caballos; el tritón, criatura del mar, se entiende peor con ellos; el gallotia, lagarto
 * de las islas, algo mejor; 6 elfo, en armonía con la naturaleza, mejor; 7 orco, bruto, peor;
 * 8 drago, gente-árbol que no se mueve con soltura, bastante peor.
 */
export const HORSE_RACE_FACTOR = { 1: 1, 2: 1.25, 3: 0.75, 4: 1.15, 5: 0.9, 6: 0.85, 7: 1.2, 8: 1.3 };

/**
 * Clases que no pueden domar nada (claves del web, CLASS_SKILL_MODS): pirata, trampantojo,
 * ladrón y bandido. Ni caballos ni otros animales o criaturas: el caballo tienen que
 * comprarlo o recibirlo de otro jugador.
 */
export const UNTAMABLE_CLASSES = ['PIRATE', 'SHAPESHIFTER', 'THIEF', 'BANDIT'];
/** @deprecated alias de UNTAMABLE_CLASSES */
export const HORSE_UNTAMABLE_CLASSES = UNTAMABLE_CLASSES;

/** ¿Puede esta clase domar (caballos, animales o criaturas)? (acepta nombres en español o en inglés) */
export function canClassTame(cls) {
  const c = String(cls || '').toLowerCase();
  return !UNTAMABLE_CLASSES.includes((CLASS_TO_WEB[c] || c).toUpperCase());
}
/** @deprecated alias de canClassTame: las mismas clases no doman caballos ni nada más */
export const canClassTameHorse = canClassTame;

// ==================== 🌊 CABALLITO DE MAR ====================
// Montura del tritón: se doma como un caballo y pasa al inventario como «Caballito de mar»
// (SEAHORSE), con el que el tritón cabalga por el agua.

/** npcTypeId del caballito de mar (onlineSpawns.js) */
export const WILD_SEAHORSE_NPC_TYPE = 43;
/** appearance.race del tritón */
export const TRITON_RACE = 4;
export const isTritonRace = race => Number(race) === TRITON_RACE || String(race).toLowerCase() === 'triton';

/** ¿Es un caballito de mar salvaje? */
export function isWildSeahorse(npcType) {
  if (!npcType) return false;
  return Number(npcType.npcTypeId) === WILD_SEAHORSE_NPC_TYPE || /^caballito de mar\b/i.test(String(npcType.name || ''));
}

/** Domar mínima para el caballito de mar: como el caballo de un humano de esa clase, sin castigo de raza (es su animal) */
export function seahorseTameSkill(cls) {
  return horseTameSkill(cls, 1);
}

/** ¿Es un caballo salvaje (no una mascota)? */
export function isWildHorse(npcType) {
  if (!npcType) return false;
  return Number(npcType.npcTypeId) === WILD_HORSE_NPC_TYPE || /^caballo\b/i.test(String(npcType.name || ''));
}

/**
 * Domar mínima para domar un caballo salvaje según la clase y la raza.
 * La clase usa el mismo modificador de Domar que la experiencia (CLASS_SKILL_MODS.TAMING:
 * druida 1 … ladrón 2.5), así las clases que aprenden antes a domar también necesitan menos.
 *   druida 15, cazador 18, clérigo/arquero/bardo/trampantojo 23, paladín/trabajador 27,
 *   guerrero/mago/pirata 30, asesino/ladrón/bandido 38 (humano; enano ×1.25, criatura ×0.75)
 * Pirata, trampantojo, ladrón y bandido no pueden domar nada (canClassTame).
 */
export function horseTameSkill(cls, race) {
  const classFactor = classModifier(cls, 'TAMING') / 2;
  const raceFactor = HORSE_RACE_FACTOR[Number(race)] ?? 1;
  return Math.max(5, Math.round(HORSE_TAME_BASE_SKILL * classFactor * raceFactor));
}

/**
 * Probabilidad de domar el caballo cuando ya tienes la skill mínima: 30% justo en el mínimo
 * y +1% por cada punto por encima (máximo 90%). Por debajo del mínimo no se puede (0).
 */
export function horseTameChance(taming, required) {
  const t = Math.max(0, Number(taming) || 0);
  const req = Math.max(0, Number(required) || 0);
  if (t < req) return 0;
  return Math.min(0.9, 0.3 + (t - req) / 100);
}
