// node src/tests/testPets.js — mascotas del Domador (seguir, luchar, guardarse y volver)
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';
import { PetSystem, pickPetTarget, petDamage, petInstanceId, PET_TELEPORT_DIST } from '../systems/PetSystem.js';

const events = [];
const io = { to: (room) => ({ emit: (ev, data) => events.push({ room, ev, data }) }) };
const mapManager = { isWalkable: (m, x, y) => x >= 0 && y >= 0 && x < 40 && y < 40 && !(x === 10 && y >= 3 && y <= 7) };

const npcManager = new NPCManager(io);
npcManager.mapManager = mapManager;
const players = new Map();
npcManager.getPlayersInMap = (map) => [...players.entries()].filter(([, p]) => p.map === map).map(([socketId, p]) => ({ ...p, socketId }));
npcManager.getPlayer = (id) => players.get(id) || null;

const saved = {};
const Character = { updateOne: async ({ _id }, { $set }) => { Object.assign(saved[_id] ||= {}, $set); } };
const wolfType = { npcTypeId: 7, name: 'Lobo', stats: { level: 3, maxHp: 40, minHit: 4, maxHit: 6 },
  behavior: { hostile: true, attackable: true, animal: false, movement: 'random' }, appearance: {}, spawnConfig: { respawnTime: 30000 } };
const NPC = { findOne: () => ({ lean: async () => wolfType }) };
const pets = new PetSystem({ io, npcManager, connectedPlayers: players, Character, NPC, rng: () => 0 });

function addWild(id, typeOver, x, y, map = 'bosque') {
  const instance = { instanceId: id, position: { x, y, map, heading: 3 }, spawnPosition: { x, y, map },
    state: { isAlive: true, hp: 40, maxHp: 40, isInCombat: false }, target: { type: 'none', id: null },
    damageDealt: [], save: async () => {}, calculateRewards: () => ({ distribution: [] }) };
  npcManager.activeNPCs.set(id, { instance, npcType: { ...wolfType, ...typeOver }, lastAttack: 0 });
  return instance;
}

// Daño: el de la especie, mejor con más Domar
assert.strictEqual(petDamage({ minHit: 4, maxHit: 6 }, 0, () => 0), 4);
assert.strictEqual(petDamage({ minHit: 4, maxHit: 6 }, 100, () => 0), 8);
assert.ok(petDamage({}, 0) >= 1);

// Domar: el salvaje desaparece, nace la mascota junto al dueño y se guarda en el personaje
players.set('s1', { characterId: 'c1', username: 'Ana', map: 'bosque', position: { x: 5, y: 5, map: 'bosque' }, hp: 50, isAlive: true });
addWild('wild1', {}, 6, 5);
const res = await pets.adopt('s1', 'wild1', 20);
assert.deepStrictEqual(res, { replaced: null });
assert.deepStrictEqual({ ...saved.c1.pet, tamedAt: undefined }, { npcTypeId: 7, name: 'Lobo', tamedAt: undefined });
assert.strictEqual(npcManager.activeNPCs.get('wild1').instance.state.isAlive, false, 'el salvaje se va');
assert.ok(npcManager.activeNPCs.get('wild1').instance.respawnScheduled, 'y reaparecerá otro salvaje');
const petId = petInstanceId('c1');
const pet = npcManager.activeNPCs.get(petId);
assert.ok(pet && pet.pet, 'la mascota existe');
assert.strictEqual(pet.npcType.name, 'Lobo de Ana');
assert.strictEqual(pet.npcType.behavior.attackable, false);
assert.ok(events.some(e => e.ev === 'npc_despawned' && e.data.instanceId === 'wild1'));
assert.ok(events.some(e => e.ev === 'npc_spawned' && e.data.instanceId === petId));
assert.ok((await npcManager.getNPCsInMap('bosque')).some(n => n.instanceId === petId), 'sale en la lista del mapa');

// No se le puede hacer daño
assert.strictEqual((await npcManager.damageNPC(petId, 's2', 'Otro', 10)).success, false);

// Te sigue: si te alejas, se acerca
players.get('s1').position = { x: 5, y: 12, map: 'bosque' };
const before = { ...pet.instance.position };
await pets.tick();
assert.ok(Math.abs(pet.instance.position.y - 12) < Math.abs(before.y - 12), 'se acerca al dueño');
for (let i = 0; i < 10; i++) await pets.tick();
assert.ok(Math.max(Math.abs(pet.instance.position.x - 5), Math.abs(pet.instance.position.y - 12)) <= 2, 'llega junto al dueño');

// Rodea obstáculos (muro en x=10, y 3..7)
players.get('s1').position = { x: 12, y: 5, map: 'bosque' };
Object.assign(pet.instance.position, { x: 8, y: 5 });
for (let i = 0; i < 12; i++) await pets.tick();
assert.ok(Math.max(Math.abs(pet.instance.position.x - 12), Math.abs(pet.instance.position.y - 5)) <= 2, 'rodea el muro');

// Lejos o en otro mapa: aparece contigo
players.get('s1').map = 'pueblo';
players.get('s1').position = { x: 20, y: 20, map: 'pueblo' };
await pets.tick();
assert.strictEqual(pet.instance.position.map, 'pueblo', 'cambia de mapa con el dueño');
assert.ok(events.some(e => e.ev === 'npc_spawned' && e.room === 'pueblo' && e.data.instanceId === petId));
players.get('s1').position = { x: 20 + PET_TELEPORT_DIST + 5, y: 20, map: 'pueblo' };
await pets.tick();
assert.ok(Math.abs(pet.instance.position.x - players.get('s1').position.x) <= 4, 'teletransporte si se queda muy atrás');

// Lucha a tu lado: ataca al que te ataca
const p1 = players.get('s1');
p1.position = { x: 20, y: 20, map: 'pueblo' };
Object.assign(pet.instance.position, { x: 21, y: 20 });
const foe = addWild('foe', { name: 'Huargo' }, 23, 20, 'pueblo');
foe.target = { type: 'player', id: 's1' };
let t = Date.now();
for (let i = 0; i < 6; i++) { t += 2000; await pets.tick(t); }
assert.ok(foe.state.hp < 40, 'la mascota pega al que ataca a su dueño');
assert.ok(foe.damageDealt.every(d => d.playerId === 's1'), 'el daño cuenta como del dueño (experiencia y botín)');

// …y a lo que atacas tú
const prey = addWild('prey', { name: 'Jabalí', behavior: { hostile: false, attackable: true } }, 18, 20, 'pueblo');
foe.state.isAlive = false;
p1.lastAttackedNpc = { id: 'prey', at: t };
assert.strictEqual(pickPetTarget({ ...pet, petTarget: null }, { ...p1, socketId: 's1' }, npcManager.activeNPCs, t), 'prey');
// Un fantasma no tiene quien le defienda
assert.strictEqual(pickPetTarget(pet, { ...p1, socketId: 's1', isGhost: true }, npcManager.activeNPCs, t), null);
// No ataca a otras mascotas
npcManager.activeNPCs.get('prey').pet = { ownerCharId: 'x' };
assert.strictEqual(pickPetTarget({ ...pet, petTarget: null }, { ...p1, socketId: 's1' }, npcManager.activeNPCs, t), null);
npcManager.activeNPCs.delete('prey');

// Desconexión: desaparece; al volver (servidor reiniciado incluido) vuelve desde Character.pet
pets.despawnFor('s1');
assert.ok(!npcManager.activeNPCs.has(petId));
await pets.spawnFor('s1', saved.c1.pet, 20);
assert.ok(npcManager.activeNPCs.has(petId), 'vuelve al conectarse');

// Domar otra sustituye a la anterior; liberar la olvida
addWild('wild2', { name: 'Lobo' }, 19, 21, 'pueblo');
assert.deepStrictEqual(await pets.adopt('s1', 'wild2'), { replaced: 'Lobo' });
assert.strictEqual([...npcManager.activeNPCs.values()].filter(d => d.pet).length, 1, 'una sola mascota');
assert.strictEqual(await pets.release('s1'), 'Lobo de Ana');
assert.strictEqual(saved.c1.pet, null);
assert.ok(!npcManager.activeNPCs.has(petId));

console.log('✅ testPets OK');
process.exit(0);
