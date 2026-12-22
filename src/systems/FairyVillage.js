/**
 * Poblado de las hadas (mapa fairy_glade). Cada personaje que pasa de nivel 7 libera su hada
 * (FairySystem.hasFairy deja de ser cierto) y esta se va a vivir al poblado.
 *
 * - Liberadas = personajes con nivel > FAIRY_MAX_LEVEL (contado en la BD, en caché un minuto).
 * - Población = min(FAIRY_VILLAGE_MAX, FAIRY_VILLAGE_BASE + liberadas): crece con las liberadas.
 * - Hada asignada: hash(userId) % población la primera vez; se guarda en Character.villageFairy
 *   para que siga siendo la misma aunque el poblado crezca (las hadas no se van nunca).
 *
 * Mismos valores y hash que el cliente (js/world/FairyVillage.js): evento fairy_village_get → fairy_village.
 */
import { FAIRY_MAX_LEVEL } from './FairySystem.js';

export const FAIRY_VILLAGE_MAP = 'fairy_glade';
export const FAIRY_VILLAGE_BASE = 3;
export const FAIRY_VILLAGE_MAX = 120;
export const FREED_CACHE_MS = 60000;

export function villagePopulation(freed) {
  const n = Math.max(0, Math.floor(Number(freed) || 0));
  return Math.min(FAIRY_VILLAGE_MAX, FAIRY_VILLAGE_BASE + n);
}

/** FNV-1a de 32 bits (igual que en el cliente) */
export function hashId(id) {
  let h = 0x811c9dc5;
  const s = String(id ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function assignedFairy(userId, population) {
  return hashId(userId) % Math.max(1, Math.floor(Number(population) || 1));
}

/** Respuesta para el jugador: si aún no tiene hada guardada se le asigna (y se avisa con changed) */
export function villageFor(stored, userId, freed) {
  let population = villagePopulation(freed);
  const valid = Number.isInteger(stored) && stored >= 0 && stored < FAIRY_VILLAGE_MAX;
  const assigned = valid ? stored : assignedFairy(userId, population);
  // Si se borraron personajes la población puede bajar: su hada sigue viviendo allí
  population = Math.max(population, assigned + 1);
  return { population, assigned, freed: Math.max(0, Number(freed) || 0), changed: !valid };
}

/** Contador de hadas liberadas con caché (countFn devuelve una promesa con el número) */
export function createFreedCounter(countFn, now = () => Date.now()) {
  let cache = null;
  return {
    async get() {
      if (cache && now() - cache.at < FREED_CACHE_MS) return cache.value;
      const value = Math.max(0, Number(await countFn()) || 0);
      cache = { value, at: now() };
      return value;
    },
    invalidate() { cache = null; }
  };
}

export const freedQuery = () => ({ 'stats.level': { $gt: FAIRY_MAX_LEVEL } });
