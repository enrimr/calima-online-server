/**
 * Validación de la vida que reporta cada cliente en update_stats.
 *
 * El servidor lleva su propia vida del jugador en memoria (player.hp): la baja cuando un NPC,
 * un guardia, el veneno o otro jugador le hacen daño. Lo que el cliente reporta se acepta así:
 *  - Se limita a [0, maxHp].
 *  - Bajar la vida siempre se acepta (daño que solo conoce el cliente).
 *  - Subirla (pociones, hechizos de curación, regeneración) consume un "presupuesto de curación"
 *    que se recarga a HEAL_REFILL_PER_SEC * maxHp por segundo, con un máximo de maxHp.
 *    Así un cliente legítimo puede curarse del todo, pero uno trucado no puede ignorar el daño
 *    del servidor ni ponerse la vida al máximo continuamente.
 */

const HEAL_REFILL_PER_SEC = 0.1; // 10% de maxHp por segundo (curación completa en 10 s)

/**
 * @param {object} player  jugador en memoria (hp, maxHp, healBudget, healBudgetAt)
 * @param {number} reported vida reportada por el cliente
 * @param {number} maxHp    vida máxima válida
 * @param {number} now      ms
 * @returns {number} vida aceptada
 */
function validateReportedHp(player, reported, maxHp, now = Date.now()) {
  const max = Math.max(1, Math.floor(Number(maxHp) || 1));
  const current = Math.min(max, Math.max(0, Math.floor(Number(player.hp) || 0)));
  let value = Math.floor(Number(reported));
  if (!Number.isFinite(value)) return current;
  value = Math.min(max, Math.max(0, value));

  // Recargar presupuesto
  const last = player.healBudgetAt ?? now;
  const budget = Math.min(max, (player.healBudget ?? max) + ((now - last) / 1000) * HEAL_REFILL_PER_SEC * max);
  player.healBudgetAt = now;

  if (value <= current) {
    player.healBudget = budget;
    return value;
  }
  const gain = Math.min(value - current, Math.floor(budget));
  player.healBudget = budget - gain;
  return current + gain;
}

/**
 * maxHp que reporta el cliente: solo puede subir si sube el nivel (como mucho MAX_HP_PER_LEVEL por nivel).
 */
const MAX_HP_PER_LEVEL = 50;
function validateReportedMaxHp(oldMaxHp, oldLevel, reportedMaxHp, reportedLevel) {
  const old = Math.max(1, Math.floor(Number(oldMaxHp) || 1));
  const value = Math.floor(Number(reportedMaxHp));
  if (!Number.isFinite(value) || value <= 0) return old;
  const levels = Math.max(0, Math.floor(Number(reportedLevel) || 0) - Math.floor(Number(oldLevel) || 0));
  return Math.min(value, old + levels * MAX_HP_PER_LEVEL);
}

export { validateReportedHp, validateReportedMaxHp, HEAL_REFILL_PER_SEC, MAX_HP_PER_LEVEL };
