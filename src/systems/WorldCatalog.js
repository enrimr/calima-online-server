/**
 * Catálogo del mundo para el panel de admin (GET /api/admin/world): todos los mapas
 * cargados (data/maps/*.json) con sus niveles, vecinos y NPCs fijos, y todas las
 * criaturas (monstruos y animales) con sus estadísticas, dibujo (`look`) y en qué mapas
 * aparecen. Sale de las mismas tablas que usa el servidor, así el admin no se queda
 * desfasado cuando se añaden mapas o criaturas.
 */
import { MONSTER_BALANCE } from '../config/balance.js';
import { ANIMAL_TYPES, SPAWN_TABLE, ANIMAL_SPAWN_TABLE, MONSTER_LOOKS } from '../data/onlineSpawns.js';
import { MONSTER_NAMES } from './BalanceReport.js';

/** "… Niveles 15-18." → [15, 18] */
export function levelRange(map) {
  const m = /Niveles?\s+(\d+)\s*[-–]\s*(\d+)/i.exec(map?.description || '');
  if (m) return [Number(m[1]), Number(m[2])];
  const types = map?.enemies?.types || [];
  const mins = types.map(t => t.minLevel).filter(Number.isFinite);
  const maxs = types.map(t => t.maxLevel).filter(Number.isFinite);
  return mins.length && maxs.length ? [Math.min(...mins), Math.max(...maxs)] : null;
}

/** Lista de criaturas: monstruos (MONSTER_BALANCE) + animales, con los mapas donde aparecen */
export function buildCreatures(mapIds = null) {
  const known = mapIds ? new Set(mapIds) : null;
  const where = {};
  for (const table of [SPAWN_TABLE, ANIMAL_SPAWN_TABLE]) {
    for (const [mapId, entries] of Object.entries(table)) {
      if (known && !known.has(mapId)) continue;
      for (const [id, count] of entries) (where[id] ||= []).push({ map: mapId, count });
    }
  }
  const monsters = Object.entries(MONSTER_BALANCE).map(([id, b]) => ({
    id: Number(id), name: MONSTER_NAMES[id] || `Tipo ${id}`, kind: b.boss ? 'boss' : 'monster',
    look: MONSTER_LOOKS[id] || null, level: b.level, designLevel: b.designLevel ?? b.level,
    hp: b.hp, minHit: b.minHit, maxHit: b.maxHit, defense: b.defense ?? 0, evasion: b.evasion ?? 0,
    experience: b.experience, gold: b.gold, maps: where[id] || []
  }));
  const animals = ANIMAL_TYPES.map(t => ({
    id: t.npcTypeId, name: t.name, kind: 'animal', look: MONSTER_LOOKS[t.npcTypeId] || null,
    description: t.description, level: t.stats.level, designLevel: t.stats.level,
    hp: t.stats.maxHp, minHit: t.stats.minHit, maxHit: t.stats.maxHit, defense: t.stats.defense,
    evasion: t.stats.evasion, experience: t.rewards.experience, gold: 0, maps: where[t.npcTypeId] || []
  }));
  return [...monsters, ...animals].sort((a, b) => a.designLevel - b.designLevel || a.id - b.id);
}

/** @param {Map<string, object>} maps mapId → datos JSON (MapManager.maps) */
export function buildWorldCatalog(maps) {
  const ids = [...maps.keys()];
  const creatures = buildCreatures(ids);
  const nameOf = Object.fromEntries(creatures.map(c => [c.id, c.name]));
  const spawnsOf = (table, id) => (table[id] || []).map(([cid, count]) => ({ id: cid, name: nameOf[cid] || `Tipo ${cid}`, count }));
  const list = ids.map(id => {
    const m = maps.get(id) || {};
    const base = m.layers?.base;
    return {
      id, name: m.name || id, description: m.description || '', type: m.type || 'field',
      safeZone: !!m.safeZone, worldPosition: m.worldPosition || null,
      width: base?.[0]?.length || 0, height: base?.length || 0,
      levels: levelRange(m),
      adjacent: m.adjacentMaps || {},
      portals: (m.portals || []).filter(p => p && p.targetMap).map(p => ({ to: p.targetMap, name: p.name || '' })),
      npcs: (m.npcs || []).map(n => ({ name: n.name || n.type, type: n.type })),
      monsters: spawnsOf(SPAWN_TABLE, id),
      animals: spawnsOf(ANIMAL_SPAWN_TABLE, id)
    };
  }).sort((a, b) => (a.levels?.[0] ?? 0) - (b.levels?.[0] ?? 0) || a.name.localeCompare(b.name, 'es'));
  return {
    summary: {
      maps: list.length, towns: list.filter(m => m.safeZone).length,
      monsters: creatures.filter(c => c.kind !== 'animal').length,
      animals: creatures.filter(c => c.kind === 'animal').length
    },
    maps: list,
    creatures
  };
}
