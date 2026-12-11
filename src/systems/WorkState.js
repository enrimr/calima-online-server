/**
 * WorkState.js
 * Estado "trabajando" de un jugador (talar, minar, pescar, esquilar, serrar)
 * que se reenvía al resto del mapa para que vean la herramienta y la animación.
 */

export const WORK_TOOLS = new Set([
  'AXE', 'AXE_IRON', 'AXE_STEEL',
  'PICKAXE', 'PICKAXE_IRON', 'PICKAXE_STEEL',
  'FISHING_ROD', 'FISHING_ROD_GOOD',
  'SHEARS', 'CARPENTER_SAW'
]);
const WORK_RESOURCES = new Set(['tree', 'iron_vein', 'gold_vein', 'silver_vein', 'sheep', 'fishing_spot', 'wood']);

const clampDir = v => Math.max(-1, Math.min(1, Math.round(Number(v) || 0)));

/**
 * Valida lo que manda el cliente en 'work_state'.
 * @returns {Object|null} { tool, resource, dirX, dirY, caught? } o null si deja de trabajar / datos no válidos
 */
export function sanitizeWorkState(data) {
  if (!data || data.active === false || !WORK_TOOLS.has(data.tool)) return null;
  return {
    tool: data.tool,
    resource: WORK_RESOURCES.has(data.resource) ? data.resource : null,
    dirX: clampDir(data.dirX) || 1,
    dirY: clampDir(data.dirY),
    ...(data.caught === true ? { caught: true } : {})
  };
}
