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
  return hasItem(inventory, HORSE_ITEM);
}

/** Objeto «Caballito de mar» (mismo id que ItemTypes.js del web): montura del tritón en el agua */
export const SEAHORSE_ITEM = 'SEAHORSE';

/** ¿Lleva un caballito de mar en el inventario? */
export function hasSeahorse(inventory) {
  return hasItem(inventory, SEAHORSE_ITEM);
}

/** Objetos que sirven para la pose (cabalgar: caballo o caballito de mar) */
export function poseItemsFor(pose) {
  if (pose === 'ride') return [HORSE_ITEM, SEAHORSE_ITEM];
  return POSE_ITEMS[pose] ? [POSE_ITEMS[pose]] : [];
}

/** Objeto «Laúd» (mismo id que ItemTypes.js del web): sin él no se puede tocar */
export const LUTE_ITEM = 'LUTE';

/** ¿Lleva un laúd en el inventario [{ itemId }]? */
export function hasLute(inventory) {
  return hasItem(inventory, LUTE_ITEM);
}

function hasItem(inventory, id) {
  return (inventory || []).some(it => it && it.itemId === id && (it.quantity ?? 1) > 0);
}

/** Objeto que hace falta para cada pose (las demás no necesitan nada) */
export const POSE_ITEMS = { ride: HORSE_ITEM, play: LUTE_ITEM };
/** Motivo de rechazo que se manda al cliente si falta el objeto */
export const POSE_MISSING = { ride: 'no_horse', play: 'no_lute' };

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
