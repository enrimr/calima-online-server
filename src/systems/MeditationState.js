/**
 * MeditationState.js
 * Estado "meditando" de un jugador que se reenvía al resto del mapa
 * para que vean el aura de meditación (más grande cuanto más nivel de Meditación).
 */

/**
 * Valida lo que manda el cliente en 'meditate_state'.
 * @returns {{level:number}|null} null si deja de meditar / datos no válidos
 */
export function sanitizeMeditationState(data) {
  if (!data || data.active !== true) return null;
  const level = Math.round(Number(data.level));
  return { level: Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : 0 };
}
