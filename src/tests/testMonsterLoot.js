// node src/tests/testMonsterLoot.js — detección por tipo y botín (pieles, colmillos, equipo) al que remata
import assert from 'assert';
import { MONSTER_LOOT, getDetectionRange, rollMonsterLoot, DEFAULT_DETECTION_RANGE } from '../data/monsterLoot.js';
import { EXTRA_MONSTER_TYPES } from '../data/onlineSpawns.js';
import NPCManagerModule from '../systems/NPCManager.js';

// Todos los monstruos hostiles tienen detección y botín
for (const t of EXTRA_MONSTER_TYPES) {
  assert.ok(MONSTER_LOOT[t.npcTypeId], `botín para ${t.name}`);
  assert.strictEqual(MONSTER_LOOT[t.npcTypeId].name, t.name);
}
for (const id of [1, 2, 3]) assert.ok(MONSTER_LOOT[id], `tipo base ${id}`);
// Cada uno con su distancia: el lobo ve más lejos que el slime
assert.ok(getDetectionRange(3) > getDetectionRange(14));
assert.strictEqual(getDetectionRange(999), DEFAULT_DETECTION_RANGE);
assert.strictEqual(getDetectionRange(999, 5), 5);

// rng = 0 => todo cae con la cantidad mínima; rng ~1 => nada
const wolf = rollMonsterLoot(3, () => 0);
assert.deepStrictEqual(wolf.map(i => i.itemId), ['PELT', 'FANG']);
assert.deepStrictEqual(rollMonsterLoot(3, () => 0.999), []);

// dropNPCLoot: solo al socket del que remata
const emitted = [];
const Mgr = NPCManagerModule.default || NPCManagerModule;
const fake = Object.create(Mgr.prototype);
fake.io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
fake.activeNPCs = new Map([['i1', { instance: { position: { x: 1, y: 2, map: 'm' } }, npcType: { npcTypeId: 3, name: 'Lobo Salvaje' } }]]);
const items = await fake.dropNPCLoot('i1', 'sock-killer', () => 0);
assert.strictEqual(items.length, 2);
assert.strictEqual(emitted.length, 1);
assert.strictEqual(emitted[0].room, 'sock-killer');
assert.strictEqual(emitted[0].ev, 'npc_loot_dropped');
assert.strictEqual(emitted[0].data.npcName, 'Lobo Salvaje');
assert.deepStrictEqual(await fake.dropNPCLoot('i1', null, () => 0), []);
console.log('✅ testMonsterLoot OK');
process.exit(0);
