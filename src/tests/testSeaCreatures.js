/**
 * 🌊 Tritón nadador y criaturas marinas: aparecen y se mueven solo por el agua, el tritón entra al
 * agua sin barca y doma (y monta) el caballito de mar.
 * Ejecutar: node src/tests/testSeaCreatures.js
 */
import assert from 'assert';
import { MapManager } from '../systems/MapManager.js';
import NPCManager from '../systems/NPCManager.js';
import { ANIMAL_TYPES, SEA_SPAWN_TABLE, buildSpawnMaps, getMonsterLook, isAquaticType } from '../data/onlineSpawns.js';
import { isTameable, isWildSeahorse, isWildHorse, isTritonRace, seahorseTameSkill, canClassTame } from '../systems/Professions.js';
import { poseItemsFor, hasSeahorse, SEAHORSE_ITEM } from '../systems/PoseState.js';

const sea = ANIMAL_TYPES.filter(isAquaticType);
assert.deepStrictEqual(sea.map(getMonsterLook).sort(), ['jellyfish', 'sea_turtle', 'seahorse']);
for (const t of sea) assert.strictEqual(t.behavior.canWalkOnLand, false);

// Domar: solo el caballito de mar (las otras dos no son mascotas que te sigan por tierra)
const seahorse = sea.find(t => t.npcTypeId === 43);
assert.ok(isWildSeahorse(seahorse) && !isWildHorse(seahorse) && isTameable(seahorse));
for (const t of sea.filter(t => t !== seahorse)) assert.strictEqual(isTameable(t), false, t.name);
assert.ok(isTritonRace(4) && isTritonRace('triton') && !isTritonRace(1));
assert.ok(seahorseTameSkill('warrior') > 0);
assert.strictEqual(canClassTame('pirata'), false, 'un tritón pirata sigue sin poder domar');
assert.deepStrictEqual(poseItemsFor('ride'), ['HORSE', SEAHORSE_ITEM]);
assert.ok(hasSeahorse([{ itemId: 'SEAHORSE', quantity: 1 }]));

const mm = new MapManager();
await mm.loadAllMaps();

// Puntos de aparición: todos en agua
const byType = buildSpawnMaps(id => mm.getMap(id), (m, x, y) => mm.isWalkable(m, x, y), (m, x, y) => mm.isWater(m, x, y));
let n = 0;
for (const id of [43, 44, 45]) {
  const maps = byType.get(id) || [];
  assert.ok(maps.length > 0, `tipo ${id} aparece en algún mapa`);
  for (const { mapId, spawnPoints } of maps) {
    assert.ok(SEA_SPAWN_TABLE[mapId]);
    for (const p of spawnPoints) { assert.ok(mm.isWater(mapId, p.x, p.y), `${id} en ${mapId} ${p.x},${p.y} es agua`); n++; }
  }
}
assert.ok(n >= 20, `hay criaturas marinas suficientes (${n})`);

// Movimiento: nunca pisan tierra
const npcm = new NPCManager({ to: () => ({ emit() {} }) });
npcm.mapManager = mm;
const map = 'sunny_coast';
const p0 = byType.get(43).find(m => m.mapId === map).spawnPoints[0];
const inst = { instanceId: 'sea1', position: { ...p0, map }, state: { isAlive: true, isInCombat: false }, target: {} };
npcm.activeNPCs.set('sea1', { instance: inst, npcType: seahorse });
npcm.isPositionOccupiedByNPC = () => false;
npcm.isPositionOccupiedByPlayer = () => false;
npcm.broadcastNPCMove = () => {};
npcm.io = { to: () => ({ emit() {} }) };
for (let i = 0; i < 300; i++) {
  try { await npcm.randomMovement('sea1'); } catch { /* sin BD */ }
  assert.ok(mm.isWater(map, inst.position.x, inst.position.y), `sigue en el agua (${inst.position.x},${inst.position.y})`);
}
assert.strictEqual(npcm.canNpcStand(seahorse, map, p0.x, p0.y), true);
assert.strictEqual(npcm.canNpcStand(ANIMAL_TYPES[0], map, p0.x, p0.y), false, 'el caballo no entra al agua');

// El tritón entra al agua sin barca (mismo flag que la barca en validateMovement)
let wx = null;
const base = mm.getMap(map).layers.base;
for (let y = 1; y < base.length - 1 && !wx; y++) for (let x = 1; x < base[0].length - 1 && !wx; x++)
  if (mm.isWalkable(map, x, y) && mm.isWater(map, x + 1, y)) wx = { x, y };
assert.ok(wx, 'hay orilla');
assert.strictEqual(mm.validateMovement(map, wx.x, wx.y, wx.x + 1, wx.y).valid, false, 'sin barca no se entra');
assert.strictEqual(mm.validateMovement(map, wx.x, wx.y, wx.x + 1, wx.y, { hasBoat: true }).valid, true, 'tritón (o barca) sí');

console.log('✅ testSeaCreatures OK');
process.exit(0);
