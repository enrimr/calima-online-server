/**
 * Hiding.js
 * 🥷 Ocultarse (habilidad "stealth"): el jugador se vuelve invisible un rato.
 * Mientras está oculto los monstruos no le persiguen ni le atacan y los demás
 * jugadores no le ven ni le pueden atacar. Se rompe al moverse, atacar,
 * lanzar un hechizo, ponerse a trabajar o al acabarse el tiempo.
 */

export const HIDE_BASE_CHANCE = 0.3;      // probabilidad con la habilidad a 0
export const HIDE_CHANCE_PER_LEVEL = 0.006; // +0,6 % por nivel (100 → +60 %)
export const HIDE_MIN_CHANCE = 0.05;
export const HIDE_MAX_CHANCE = 0.95;
export const HIDE_BASE_MS = 15000;        // duración con la habilidad a 0
export const HIDE_MS_PER_LEVEL = 450;     // +0,45 s por nivel (100 → 60 s)
export const HIDE_RETRY_MS = 1500;        // espera entre intentos

/** Clases de pícaro: más fácil ocultarse y durante más tiempo */
export const CLASS_HIDE_BONUS = {
  asesino: { chance: 0.2, duration: 1.5 }, assassin: { chance: 0.2, duration: 1.5 },
  ladron: { chance: 0.15, duration: 1.25 }, thief: { chance: 0.15, duration: 1.25 },
  bandido: { chance: 0.1, duration: 1.1 }, bandit: { chance: 0.1, duration: 1.1 }
};

const skillLevel = s => Math.max(0, Math.min(100, Number(s) || 0));
const bonusOf = cls => CLASS_HIDE_BONUS[String(cls || '').toLowerCase()] || { chance: 0, duration: 1 };

export function hideChance(skill, cls) {
  const c = HIDE_BASE_CHANCE + skillLevel(skill) * HIDE_CHANCE_PER_LEVEL + bonusOf(cls).chance;
  return Math.max(HIDE_MIN_CHANCE, Math.min(HIDE_MAX_CHANCE, c));
}

export function hideDurationMs(skill, cls) {
  return Math.round((HIDE_BASE_MS + skillLevel(skill) * HIDE_MS_PER_LEVEL) * bonusOf(cls).duration);
}

/** ¿Está oculto ahora? (un ocultamiento caducado no cuenta aunque no se haya limpiado) */
export function isHidden(player, now = Date.now()) {
  return !!player && !!player.hiddenUntil && player.hiddenUntil > now;
}

/**
 * Comprobaciones antes de tirar el dado.
 * @returns {{ok:true}|{ok:false, reason:string}}
 */
export function canTryHide(player, now = Date.now()) {
  if (!player) return { ok: false, reason: 'not_found' };
  if (player.isGhost || player.isAlive === false || player.hp <= 0) return { ok: false, reason: 'dead' };
  if (player.hideRetryAt && now < player.hideRetryAt) return { ok: false, reason: 'cooldown' };
  return { ok: true };
}

/**
 * Tira el dado y, si sale bien, marca al jugador como oculto.
 * @returns {{success:boolean, chance:number, durationMs?:number, until?:number}}
 */
export function attemptHide(player, skill, now = Date.now(), rand = Math.random) {
  const chance = hideChance(skill, player.class);
  player.hideRetryAt = now + HIDE_RETRY_MS;
  if (rand() >= chance) return { success: false, chance };
  const durationMs = hideDurationMs(skill, player.class);
  player.hiddenUntil = now + durationMs;
  return { success: true, chance, durationMs, until: player.hiddenUntil };
}

/** Deja de estar oculto. @returns {boolean} true si lo estaba */
export function reveal(player, now = Date.now()) {
  if (!player) return false;
  const was = isHidden(player, now);
  player.hiddenUntil = 0;
  return was;
}
