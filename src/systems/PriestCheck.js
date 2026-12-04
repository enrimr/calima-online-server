/**
 * Validación de resurrección: el jugador debe estar junto a un sacerdote.
 *
 * Los sacerdotes son NPCs de ciudad estáticos definidos en los JSON de mapas
 * (`npcs[]` con `type` que empieza por "priest"). En el web y en Godot se habla con
 * ellos estando en su casilla o adyacente; se da 1 casilla de margen por latencia.
 */
export const PRIEST_RANGE = 2;

/**
 * @param {object} mapManager  con getMapNPCs(mapId)
 * @param {string} mapId
 * @param {number} x
 * @param {number} y
 * @param {number} [range]
 * @returns {object|null} el sacerdote cercano o null
 */
export function findNearbyPriest(mapManager, mapId, x, y, range = PRIEST_RANGE) {
  if (!mapManager || !mapId || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return null;
  const npcs = mapManager.getMapNPCs(mapId) || [];
  return npcs.find(n => n && String(n.type || '').startsWith('priest')
    && Math.abs(Number(n.x) - Number(x)) + Math.abs(Number(n.y) - Number(y)) <= range) || null;
}
