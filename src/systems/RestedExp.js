/**
 * Experiencia de descanso (idea tomada de World of Warcraft).
 *
 * Mientras el personaje está desconectado acumula una «bolsa de descanso». Al volver, la
 * experiencia que gana cazando vale el doble hasta gastar esa bolsa: lo ganado de más se
 * resta de ella. Premia volver al juego sin castigar a quien juega mucho (nunca resta nada).
 *
 * - Ritmo: REST_PER_HOUR (fracción de la experiencia del nivel actual) por hora desconectado.
 * - Tope: REST_CAP_LEVELS niveles de experiencia del nivel actual.
 * - Hace falta estar al menos MIN_OFFLINE_MS fuera para acumular (evita contar reconexiones).
 * - Solo afecta a la experiencia de cazar criaturas (no a misiones ni oro).
 */

export const REST_PER_HOUR = 0.02;       // 2 % del nivel por hora → 48 % por día
export const REST_CAP_LEVELS = 1.5;      // como mucho 1,5 niveles de bonificación guardada
export const MIN_OFFLINE_MS = 15 * 60 * 1000;
export const MAX_LEVEL = 50;

const HOUR_MS = 60 * 60 * 1000;

export function restCap(expForNext, level) {
  if ((level || 1) >= MAX_LEVEL) return 0;
  return Math.max(0, Math.floor((expForNext || 0) * REST_CAP_LEVELS));
}

/**
 * Bolsa de descanso tras una ausencia.
 * @returns {{ restExp: number, gained: number, cap: number }}
 */
export function accrueRest({ restExp = 0, lastPlayed, now = Date.now(), expForNext, level }) {
  const cap = restCap(expForNext, level);
  const current = Math.min(Math.max(0, Math.floor(restExp || 0)), cap);
  const last = lastPlayed ? new Date(lastPlayed).getTime() : NaN;
  const offline = Number.isFinite(last) ? now - last : 0;
  if (cap === 0 || offline < MIN_OFFLINE_MS) return { restExp: current, gained: 0, cap };
  const earned = Math.floor((offline / HOUR_MS) * REST_PER_HOUR * expForNext);
  const restExpNew = Math.min(cap, current + earned);
  return { restExp: restExpNew, gained: restExpNew - current, cap };
}

/**
 * Aplica la bolsa a una ganancia de experiencia: duplica hasta donde alcance.
 * @returns {{ total: number, bonus: number, restExp: number }}
 */
export function applyRest(exp, restExp) {
  const base = Math.max(0, Math.floor(exp || 0));
  const pool = Math.max(0, Math.floor(restExp || 0));
  const bonus = Math.min(base, pool);
  return { total: base + bonus, bonus, restExp: pool - bonus };
}
