/**
 * PoseState.js
 * Pose de un jugador que se reenvía al resto del mapa (sprites de la propuesta 5):
 * dormir, tocar un instrumento, ir a caballo o descansar junto a la hoguera.
 * Navegar no hace falta: se deduce del agua.
 */
export const POSES = ['sleep', 'play', 'ride', 'rest'];
/** Objeto «Caballo» (mismo id que ItemTypes.js del web): sin él no se puede cabalgar */
export const HORSE_ITEM = 'HORSE';

/** ¿Lleva un caballo en el inventario [{ itemId }]? */
export function hasHorse(inventory) {
  return (inventory || []).some(it => it && it.itemId === HORSE_ITEM && (it.quantity ?? 1) > 0);
}

/**
 * Valida lo que manda el cliente en 'pose_state'.
 * @returns {string|null} la pose o null si la deja / datos no válidos
 */
export function sanitizePoseState(data) {
  const pose = data && data.pose;
  return POSES.includes(pose) ? pose : null;
}

/** Al moverse se deja de dormir, tocar o descansar; a caballo se sigue montado */
export function poseAfterMove(pose) {
  return pose === 'ride' ? pose : null;
}

/** Dirección de un golpe (para que los demás vean la animación de ataque) */
export function sanitizeSwing(data) {
  const f = data && data.facing;
  return ['up', 'down', 'left', 'right'].includes(f) ? f : null;
}
