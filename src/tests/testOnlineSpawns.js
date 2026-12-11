/**
 * Reparto de monstruos online: todos los mapas de combate (incluidas cuevas y mazmorras)
 * tienen puntos de aparición válidos y las ciudades/zonas seguras ninguno.
 * Ejecutar: node src/tests/testOnlineSpawns.js
 */
import assert from 'assert';
import { MapManager } from '../systems/MapManager.js';
import { SPAWN_TABLE, EXTRA_MONSTER_TYPES, PASSIVE_CREATURE_TYPES, buildSpawnMaps, getMonsterLook } from '../data/onlineSpawns.js';

const mm = new MapManager();
await mm.loadAllMaps();
const byType = buildSpawnMaps(id => mm.getMap(id), (m, x, y) => mm.isWalkable(m, x, y));

const passiveIds = new Set(PASSIVE_CREATURE_TYPES.map(t => t.npcTypeId));
const knownTypes = new Set([1, 2, 3, ...EXTRA_MONSTER_TYPES.map(t => t.npcTypeId), ...passiveIds]);
const perMap = {};
for (const [typeId, maps] of byType) {
  assert(knownTypes.has(typeId), `tipo desconocido ${typeId}`);
  if (passiveIds.has(typeId)) continue; // fauna pacífica: ver testPassiveCreatures.js
  for (const { mapId, spawnPoints, maxInMap } of maps) {
    assert.strictEqual(maxInMap, spawnPoints.length);
    for (const p of spawnPoints) {
      assert(mm.isWalkable(mapId, p.x, p.y), `${mapId} (${p.x},${p.y}) no caminable`);
      assert(!mm.getPortalAt(mapId, p.x, p.y), `${mapId} (${p.x},${p.y}) sobre portal`);
    }
    perMap[mapId] = (perMap[mapId] || 0) + spawnPoints.length;
  }
}

for (const [mapId, entries] of Object.entries(SPAWN_TABLE)) {
  const map = mm.getMap(mapId);
  assert(map, `mapa ${mapId} no existe`);
  assert(!map.safeZone, `${mapId} es zona segura`);
  const want = entries.reduce((s, [, n]) => s + n, 0);
  assert.strictEqual(perMap[mapId], want, `${mapId}: ${perMap[mapId]} de ${want} puntos`);
}

// Todo mapa con enemigos (cuevas y mazmorras incluidas) tiene monstruos online
for (const id of mm.getAllMapIds()) {
  const map = mm.getMap(id);
  if (map.enemies?.enabled) assert(perMap[id] > 0, `${id} sin monstruos online`);
  if (map.safeZone) assert(!perMap[id], `${id} es segura y tiene monstruos`);
}
for (const id of ['bandit_cave', 'forest_cave', 'forest_crypt', 'mountain_dungeon', 'mountain_dungeon_deep']) assert(perMap[id] > 0, id);

// Determinista
const again = buildSpawnMaps(id => mm.getMap(id), (m, x, y) => mm.isWalkable(m, x, y));
assert.deepStrictEqual([...again], [...byType]);

// Cada tipo de monstruo tiene dibujo (campo look) y los nuevos no se confunden con el base
for (const id of knownTypes) assert(getMonsterLook({ npcTypeId: id }), `look ${id}`);
assert.strictEqual(getMonsterLook({ npcTypeId: 7 }), 'orc');
assert.strictEqual(getMonsterLook({ npcTypeId: 8 }), 'wolf');
assert.strictEqual(getMonsterLook({ npcTypeId: 9 }), 'spider');
assert.strictEqual(getMonsterLook({ npcTypeId: 99, appearance: { body: 302 } }), 'spider');

console.log(`✅ testOnlineSpawns: ${Object.keys(perMap).length} mapas, ${Object.values(perMap).reduce((a, b) => a + b, 0)} puntos`);
console.log(Object.entries(perMap).map(([k, v]) => `${k}:${v}`).join(' '));
