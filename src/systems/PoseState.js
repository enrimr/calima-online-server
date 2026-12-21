/**
 * PoseState.js
 * Pose de un jugador que se reenvía al resto del mapa (sprites de la propuesta 5):
 * dormir, tocar un instrumento o ir a caballo. Navegar no hace falta: se deduce del agua.
 */
export const POSES = ['sleep', 'play', 'ride'];

/**
 * Valida lo que manda el cliente en 'pose_state'.
 * @returns {string|null} la pose o null si la deja / datos no válidos
 */
export function sanitizePoseState(data) {
  const pose = data && data.pose;
  return POSES.includes(pose) ? pose : null;
}

/** Al moverse se deja de dormir y de tocar; a caballo se sigue montado */
export function poseAfterMove(pose) {
  return pose === 'ride' ? pose : null;
}

/** Dirección de un golpe (para que los demás vean la animación de ataque) */
export function sanitizeSwing(data) {
  const f = data && data.facing;
  return ['up', 'down', 'left', 'right'].includes(f) ? f : null;
}
