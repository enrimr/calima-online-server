// node src/tests/testPassiveCreatures.js — Fauna no hostil: gallinas, pájaros, gusanos, ovejas, vacas y caballos
import assert from 'assert';
import { MapManager } from '../systems/MapManager.js';
import {
  PASSIVE_CREATURE_TYPES, PASSIVE_SPAWN_TABLE, EXTRA_MONSTER_TYPES, buildSpawnMaps, getMonsterLook, passiveCrimePoints
} from '../data/onlineSpawns.js';
import NPCManager from '../systems/NPCManager.js';

const looks = PASSIVE_CREATURE_TYPES.map(t => getMonsterLook(t)).sort();
assert.deepStrictEqual(looks, ['bird', 'chicken', 'cow', 'horse', 'sheep', 'worm']);
const monsterIds = new Set(EXTRA_MONSTER_TYPES.map(t => t.npcTypeId));
for (const t of PASSIVE_CREATURE_TYPES) {
  assert(!monsterIds.has(t.npcTypeId), `${t.name}: id repetido`);
  assert.strictEqual(t.behavior.hostile, false, `${t.name} no ataca solo`);
  assert(t.behavior.passive && t.behavior.retaliates && t.behavior.attackable, `${t.name} se defiende`);
  assert(t.stats.maxHit <= 3 && t.stats.hp <= 50, `${t.name} es muy débil`);
  assert.strictEqual(t.rewards.gold, 0);
}
assert(PASSIVE_CREATURE_TYPES.find(t => getMonsterLook(t) === 'bird').behavior.flying, 'los pájaros vuelan');

// Aparecen en mapas que tienen sentido: granja en las ciudades, nada en cuevas/mazmorras
const mm = new MapManager();
await mm.loadAllMaps();
const byType = buildSpawnMaps(id => mm.getMap(id), (m, x, y) => mm.isWalkable(m, x, y));
const fauna = {};
for (const t of PASSIVE_CREATURE_TYPES) {
  for (const { mapId, spawnPoints } of byType.get(t.npcTypeId) || []) {
    const map = mm.getMap(mapId);
    for (const p of spawnPoints) {
      assert(mm.isWalkable(mapId, p.x, p.y), `${mapId} (${p.x},${p.y}) no caminable`);
      assert(!map.layers.roofs?.[p.y]?.[p.x], `${t.name} dentro de una casa en ${mapId}`);
    }
    (fauna[mapId] ||= new Set()).add(getMonsterLook(t));
  }
}
for (const look of ['chicken', 'sheep', 'cow', 'horse', 'bird']) assert(fauna.newbie_city?.has(look), `newbie_city sin ${look}`);
assert(fauna.mountain_city?.has('chicken'));
assert(fauna.training_fields?.has('worm'));
for (const id of ['bandit_cave', 'forest_cave', 'forest_crypt', 'mountain_dungeon', 'mountain_dungeon_deep', 'mountain_peak', 'dragon_isle']) {
  assert(!fauna[id] && !PASSIVE_SPAWN_TABLE[id], `${id} no debería tener fauna`);
}
for (const id of Object.keys(PASSIVE_SPAWN_TABLE)) assert(mm.getMap(id), `mapa ${id}`);

// Criminalidad: solo en ciudad (zona segura) y solo con animales
const chicken = PASSIVE_CREATURE_TYPES[0];
assert.strictEqual(passiveCrimePoints(chicken, false, true), 0, 'fuera de la ciudad no es delito');
assert(passiveCrimePoints(chicken, true, false) > 0);
assert(passiveCrimePoints(chicken, true, true) > passiveCrimePoints(chicken, true, false), 'matarla suma más');
assert.strictEqual(passiveCrimePoints(EXTRA_MONSTER_TYPES[0], true, true), 0, 'monstruos no cuentan');

// Pájaros: salen volando si te acercas y vuelven volando
const emitted = [];
const io = { to: () => ({ emit: (ev, data) => emitted.push([ev, data]) }) };
const mgr = new NPCManager(io);
mgr.persist = async () => {};
const bird = PASSIVE_CREATURE_TYPES.find(t => t.behavior.flying);
const instance = {
  position: { x: 10, y: 10, map: 'newbie_city' }, state: { isAlive: true }, target: { type: 'none', id: null }
};
mgr.activeNPCs.set('b1', { instance, npcType: bird });
mgr.getPlayersInMap = () => [{ position: { x: 20, y: 20 }, isAlive: true }];
assert.strictEqual(mgr.maybeFlyAway('b1', () => 0), false, 'nadie cerca: se queda');
mgr.getPlayersInMap = () => [{ position: { x: 11, y: 12 }, isAlive: true }];
assert.strictEqual(mgr.maybeFlyAway('b1', () => 0.99), false, 'a veces aguanta');
assert.strictEqual(mgr.maybeFlyAway('b1', () => 0), true, 'sale volando');
assert.strictEqual(instance.state.isAlive, false);
assert(instance.respawnScheduled && instance.respawnAt > new Date());
assert.deepStrictEqual(emitted.map(e => e[0]), ['npc_flew_away']);

console.log(`✅ testPassiveCreatures OK (${PASSIVE_CREATURE_TYPES.length} tipos en ${Object.keys(fauna).length} mapas)`);
process.exit(0);
