/**
 * Hogueras (idea de Dark Souls).
 *
 * - Vivo, junto a una hoguera: «Descansar» llena la vida y el maná, quita el veneno y la hace tu hoguera
 *   (se guarda en `character.bonfire`).
 * - Fantasma, junto a TU hoguera: «Reavivar» te devuelve a la vida ahí mismo, sin volver al sacerdote.
 *   Las demás hogueras no reconocen tu alma.
 * Son NPCs de mapa `type: 'bonfire'` (los coloca buildWorld.js a partir de data/bonfires.js).
 */
export const BONFIRE_RANGE = 2;

/** Hoguera a `range` casillas (Manhattan) de (x, y) en el mapa, o null */
export function findNearbyBonfire(mapManager, mapId, x, y, range = BONFIRE_RANGE) {
  if (!mapManager || !mapId || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return null;
  const npcs = mapManager.getMapNPCs(mapId) || [];
  return npcs.find(n => n && n.type === 'bonfire'
    && Math.abs(Number(n.x) - Number(x)) + Math.abs(Number(n.y) - Number(y)) <= range) || null;
}

/** Lo que se guarda en el personaje como su hoguera */
export function bonfireRecord(bonfire, mapId) {
  return { id: bonfire.id, map: mapId, x: Number(bonfire.x), y: Number(bonfire.y), name: bonfire.name || 'Hoguera' };
}

/**
 * Decide qué pasa al usar una hoguera.
 * @returns {{ ok: true, action: 'rest'|'rekindle' } | { ok: false, reason: string }}
 */
export function bonfireAction({ bonfire, isGhost, attunedId }) {
  if (!bonfire) return { ok: false, reason: 'No hay ninguna hoguera cerca' };
  if (!isGhost) return { ok: true, action: 'rest' };
  if (attunedId && attunedId === bonfire.id) return { ok: true, action: 'rekindle' };
  return { ok: false, reason: 'Esta hoguera no reconoce tu alma: solo puedes reavivar en la última en la que descansaste' };
}
