/**
 * Animales no hostiles (caballo, gallina, pájaro, gusano, vaca, oveja): tipos, reparto por
 * los mapas (también en las ciudades), criminalidad al atacarlos en ciudad y vuelo de los pájaros.
 * Ejecutar: node src/tests/testAnimals.js
 */
import assert from 'assert';
import { MapManager } from '../systems/MapManager.js';
import NPCManager from '../systems/NPCManager.js';
import { ANIMAL_TYPES, ANIMAL_SPAWN_TABLE, ANIMAL_CRIME, buildSpawnMaps, getMonsterLook, animalCrimePoints, isSpawnedType } from '../data/onlineSpawns.js';

const LOOKS = { 25: 'horse', 26: 'chicken', 27: 'bird', 28: 'worm', 29: 'cow', 30: 'sheep', 39: 'majorera_goat', 40: 'camel', 43: 'seahorse', 44: 'jellyfish', 45: 'sea_turtle' };
assert.deepStrictEqual(ANIMAL_TYPES.map(t => t.npcTypeId).sort((a, b) => a - b), Object.keys(LOOKS).map(Number));
for (const t of ANIMAL_TYPES) {
  assert.strictEqual(getMonsterLook(t), LOOKS[t.npcTypeId]);
  assert.strictEqual(t.behavior.hostile, false, `${t.name} no ataca por iniciativa propia`);
  assert.ok(t.behavior.attackable && t.behavior.retaliates && t.behavior.animal, `${t.name} devuelve el golpe`);
  assert.ok(t.stats.maxHit <= 3 && t.stats.hp <= 60, `${t.name} es muy débil`);
  assert.strictEqual(t.rewards.gold, 0);
  assert.ok(isSpawnedType(t));
}
assert.strictEqual(ANIMAL_TYPES.filter(t => t.behavior.flies).map(t => getMonsterLook(t)).join(), 'bird');

// Criminalidad: solo en ciudad y solo por animales
const cow = ANIMAL_TYPES.find(t => t.npcTypeId === 29);
assert.strictEqual(animalCrimePoints(cow, true, false), ANIMAL_CRIME.perHit);
assert.strictEqual(animalCrimePoints(cow, true, true), ANIMAL_CRIME.perHit + ANIMAL_CRIME.perKill);
assert.strictEqual(animalCrimePoints(cow, false, true), 0);
assert.strictEqual(animalCrimePoints({ behavior: { hostile: true } }, true, true), 0);

// Reparto: puntos válidos en todos los mapas de la tabla, ciudades incluidas
const mm = new MapManager();
await mm.loadAllMaps();
const byType = buildSpawnMaps(id => mm.getMap(id), (m, x, y) => mm.isWalkable(m, x, y));
const perMap = {};
for (const id of Object.keys(LOOKS).map(Number)) {
  for (const { mapId, spawnPoints } of byType.get(id) || []) {
    for (const p of spawnPoints) {
      assert(mm.isWalkable(mapId, p.x, p.y), `${mapId} (${p.x},${p.y}) no caminable`);
      assert(!mm.getPortalAt(mapId, p.x, p.y), `${mapId} (${p.x},${p.y}) sobre portal`);
    }
    perMap[mapId] = (perMap[mapId] || 0) + spawnPoints.length;
  }
}
for (const [mapId, entries] of Object.entries(ANIMAL_SPAWN_TABLE)) {
  assert(mm.getMap(mapId), `mapa ${mapId} no existe`);
  assert.strictEqual(perMap[mapId], entries.reduce((s, [, n]) => s + n, 0), `${mapId}: puntos de animales`);
}
assert(mm.getMap('newbie_city').safeZone && perMap.newbie_city > 0, 'hay animales en la ciudad');
for (const id of ['bandit_cave', 'forest_cave', 'mountain_dungeon']) assert(!perMap[id], `${id} sin animales`);

// Pájaro: sale volando a otra casilla libre y avisa con flying:true
const sent = [];
const npcm = new NPCManager({ to: () => ({ emit: (ev, d) => sent.push([ev, d]) }) });
npcm.mapManager = mm;
npcm.persist = async () => {};
npcm.getPlayersInMap = () => [];
const bird = ANIMAL_TYPES.find(t => t.behavior.flies);
const pt = byType.get(27)[0];
const instance = { position: { ...pt.spawnPoints[0], map: pt.mapId, heading: 3 }, target: { type: 'none', id: null }, state: { isAlive: true, isInCombat: false } };
npcm.activeNPCs.set('b1', { instance, npcType: bird, lastMovement: 0, lastAttack: 0 });
assert.ok(await npcm.flyAway('b1'));
const [ev, data] = sent.at(-1);
assert.strictEqual(ev, 'npc_moved');
assert.strictEqual(data.flying, true);
assert.ok(Math.max(Math.abs(data.position.x - data.from.x), Math.abs(data.position.y - data.from.y)) >= 6, 'vuela lejos');
assert(mm.isWalkable(pt.mapId, data.position.x, data.position.y));

// Variantes de aspecto: cada caballo/pájaro tiene una fija (por instanceId), igual para todos
{
  const { getLookVariant, hashString, LOOK_VARIANTS } = await import('../data/onlineSpawns.js');
  assert.strictEqual(hashString('abc'), 440920331, 'FNV-1a de 32 bits (misma que web y Godot)');
  assert.strictEqual(getLookVariant('cow', 'x1'), null);
  assert.strictEqual(getLookVariant('horse', 'npc_1'), getLookVariant('horse', 'npc_1'));
  const seen = { horse: new Set(), bird: new Set() };
  for (let i = 0; i < 200; i++) for (const lk of ['horse', 'bird']) {
    const v = getLookVariant(lk, `npc_${i}`);
    assert.ok(v >= 0 && v < LOOK_VARIANTS[lk]);
    seen[lk].add(v);
  }
  assert.strictEqual(seen.horse.size, LOOK_VARIANTS.horse, 'salen todos los pelajes');
  assert.strictEqual(seen.bird.size, LOOK_VARIANTS.bird, 'salen todos los colores');
  console.log('✓ variantes de caballos y pájaros');
}

console.log(`✅ testAnimals OK (${Object.entries(perMap).map(([k, v]) => `${k}:${v}`).join(' ')})`);
process.exit(0);

