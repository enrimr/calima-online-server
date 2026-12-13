/**
 * ResourceNodes.js
 * Árboles y vetas de cada mapa: los decide el servidor (antes los ponía el navegador al azar).
 *  - Árboles de la capa de props del mapa (tiles 2 y 3), como convertPropTilesToResources del web.
 *  - Recursos sueltos por mapa (RESOURCE_CONFIG, addResourceObjects del web) en casillas de hierba/suelo,
 *    con un azar fijo por mapa: siempre los mismos sitios, para todos los jugadores y tras reiniciar.
 * El web los pide con get_resource_nodes y gather_attempt solo acepta casillas de esta lista.
 */
const PROP_TREE_TILES = new Set([2, 3]);
const GRASS = 0;
const FLOOR = 6;

/** addResourceObjects de js/world/ObjectGenerator.js (por id de mapa) */
export const RESOURCE_CONFIG = {
  field: [['TREE', 15, GRASS], ['IRON_VEIN', 5, GRASS]],
  newbie_field: [['TREE', 20, GRASS], ['IRON_VEIN', 3, GRASS]],
  forest: [['TREE', 30, GRASS]],
  dark_forest: [['TREE', 25, GRASS], ['IRON_VEIN', 8, GRASS]],
  dungeon: [['IRON_VEIN', 10, FLOOR], ['SILVER_VEIN', 5, FLOOR]],
  deep_dungeon: [['SILVER_VEIN', 8, FLOOR], ['GOLD_VEIN', 5, FLOOR]],
  mountain_pass_lower: [['TREE', 10, GRASS], ['IRON_VEIN', 8, GRASS]],
  mountain_pass_middle: [['TREE', 5, GRASS], ['IRON_VEIN', 10, GRASS], ['SILVER_VEIN', 5, GRASS]],
  mountain_pass_upper: [['IRON_VEIN', 12, GRASS], ['SILVER_VEIN', 8, GRASS], ['GOLD_VEIN', 3, GRASS]],
  mountain_peak: [['SILVER_VEIN', 10, GRASS], ['GOLD_VEIN', 6, GRASS]],
  newbie_city: [['TREE', 8, GRASS], ['IRON_VEIN', 5, GRASS]],
  city: [['TREE', 5, GRASS], ['IRON_VEIN', 3, GRASS]],
  training_fields: [['TREE', 12, GRASS], ['IRON_VEIN', 6, GRASS]]
};

/** PRNG determinista (mulberry32) sembrado con el id del mapa */
export function seededRng(seedText) {
  let h = 2166136261;
  for (const c of String(seedText)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lista de nodos { type, x, y } de un mapa (datos JSON del MapManager) */
export function buildResourceNodes(mapId, mapData) {
  const nodes = [];
  const taken = new Set();
  const base = mapData?.layers?.base;
  const props = mapData?.layers?.props;
  const portals = mapData?.portals || [];
  for (const p of Array.isArray(portals) ? portals : []) if (p && Number.isFinite(p.x)) taken.add(`${p.x},${p.y}`);
  for (const n of mapData?.npcs || []) if (n && Number.isFinite(n.x)) taken.add(`${n.x},${n.y}`);
  const cfg = RESOURCE_CONFIG[mapId];
  if (cfg && Array.isArray(base) && base.length > 2) {
    const h = base.length;
    const w = base[0]?.length || 0;
    const rng = seededRng(`resources:${mapId}`);
    for (const [type, count, tile] of cfg) {
      for (let added = 0; added < count; added++) {
        let x, y, tries = 0;
        do {
          x = Math.floor(rng() * (w - 2)) + 1;
          y = Math.floor(rng() * (h - 2)) + 1;
          tries++;
        } while ((base[y]?.[x] !== tile || taken.has(`${x},${y}`)) && tries < 100);
        if (tries >= 100) break;
        taken.add(`${x},${y}`);
        nodes.push({ type, x, y });
      }
    }
  }
  if (Array.isArray(props)) {
    props.forEach((row, y) => (row || []).forEach((t, x) => {
      if (PROP_TREE_TILES.has(t) && !taken.has(`${x},${y}`)) { taken.add(`${x},${y}`); nodes.push({ type: 'TREE', x, y, prop: true }); }
    }));
  }
  return nodes;
}

/** Caché por mapa: nodos y búsqueda por casilla */
export class ResourceNodeIndex {
  constructor(getMap) { this.getMap = getMap; this.cache = new Map(); }
  nodes(mapId) {
    let c = this.cache.get(mapId);
    if (!c) {
      const list = buildResourceNodes(mapId, this.getMap(mapId));
      c = { list, at: new Map(list.map(n => [`${n.x},${n.y}`, n.type])) };
      this.cache.set(mapId, c);
    }
    return c.list;
  }
  has(mapId, type, x, y) {
    this.nodes(mapId);
    return this.cache.get(mapId).at.get(`${x},${y}`) === type;
  }
  clear() { this.cache.clear(); }
}
