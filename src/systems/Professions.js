/**
 * Profesiones que se entrenan desde el cliente: guardado de skills (update_stats) y Domador.
 */
import { SKILL_KEYS, MAX_SKILL } from './AdminCharacterEdit.js';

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
  if (npcType.behavior?.animal || npcType.type === 'animal') return true;
  return BEAST_NAME.test(String(npcType.name || ''));
}

/** Probabilidad de domar según la skill de Domar y el nivel de la criatura (5%..95%) */
export function tameChance(taming, creatureLevel) {
  const t = Math.max(0, Number(taming) || 0);
  const lvl = Math.max(1, Number(creatureLevel) || 1);
  return Math.max(0.05, Math.min(0.95, 0.4 + (t - lvl * 3) / 100));
}
