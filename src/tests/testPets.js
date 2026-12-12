// node src/tests/testPets.js — mascotas del Domador: siguen, luchan, se guardan y vuelven
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';
import { PetSystem, choosePetTarget } from '../systems/PetSystem.js';

const emitted = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
const wolfType = { npcTypeId: 3, name: 'Lobo', stats: { maxHp: 40, minHit: 4, maxHit: 4, level: 3 },
  behavior: { hostile: true, attackRange: 1 }, appearance: {}, rewards: { experience: 0, gold: 0 }, spawnConfig: { respawnTime: 1000 } };
const updates = [];
const Character = {
  updateOne: async (q, u) => { updates.push({ q, u }); },
  findById: () => ({ select: () => ({ lean: async () => ({ pet: { npcTypeId: 3, name: 'Lobo', hp: 40 } }) }) })
};
const NPC = { findOne: async ({ npcTypeId }) => (npcTypeId === 3 ? wolfType : null) };

const mgr = new NPCManager(io);
const owner = { characterId: 'c1', username: 'Ana', map: 'field', position: { x: 10, y: 10, map: 'field' }, hp: 100, isAlive: true };
mgr.getPlayer = (sid) => (sid === 's1' ? owner : null);
const pets = new PetSystem({ io, npcManager: mgr, Character, NPC });
mgr.petSystem = pets;
pets.findSocket = () => 's1';

// Restaurar la mascota guardada (reinicio del servidor / nueva conexión)
const petId = await pets.restore('s1', owner, { npcTypeId: 3, name: 'Lobo', hp: 25 });
assert.ok(petId && mgr.activeNPCs.get(petId).isPet);
assert.strictEqual(mgr.activeNPCs.get(petId).instance.state.hp, 25);
const spawned = emitted.find(e => e.ev === 'npc_spawned');
assert.strictEqual(spawned.data.petOf.name, 'Ana');
assert.ok(emitted.some(e => e.ev === 'pet_update' && e.data.pet.name === 'Lobo'));
clearInterval(pets.timers.get(petId)); // los ticks los llamamos a mano

// Los jugadores no pueden pegar a la mascota
assert.strictEqual((await mgr.damageNPC(petId, 's2', 'Bob', 10)).success, false);

// Sigue al dueño
const pet = mgr.activeNPCs.get(petId);
pet.instance.position.x = 5; pet.instance.position.y = 10;
await pets.tick(petId);
assert.strictEqual(pet.instance.position.x, 6, 'da un paso hacia su dueño');

// Otro mapa: aparece junto al dueño
owner.map = 'cave'; owner.position = { x: 3, y: 3, map: 'cave' };
await pets.tick(petId);
assert.strictEqual(pet.instance.position.map, 'cave');
assert.ok(Math.hypot(pet.instance.position.x - 3, pet.instance.position.y - 3) <= 2);

// Defiende al dueño: ataca al NPC que le ataca, y el NPC se revuelve contra la mascota
const wild = { instanceId: 'w1', position: { x: pet.instance.position.x + 1, y: pet.instance.position.y, map: 'cave' },
  state: { hp: 100, maxHp: 100, isAlive: true, isInCombat: true }, target: { type: 'player', id: 's1' },
  damageDealt: [], save: async () => {}, calculateRewards: () => ({ distribution: [] }) };
mgr.activeNPCs.set('w1', { instance: wild, npcType: { ...wolfType, name: 'Jabalí' }, lastAttack: 0 });
assert.strictEqual(choosePetTarget(petId, pet, owner, mgr.activeNPCs), 'w1');
await pets.tick(petId);
assert.strictEqual(wild.state.hp, 96, 'la mascota muerde');
assert.strictEqual(wild.damageDealt[0].playerId, 's1', 'la experiencia es para el dueño');
// Ataca lo que ataca el dueño aunque no le esté atacando
wild.target = { type: 'none', id: null };
pet.instance.target = { type: 'none', id: null };
owner.lastAttackedNpc = { instanceId: 'w1', at: Date.now() };
assert.strictEqual(choosePetTarget(petId, pet, owner, mgr.activeNPCs), 'w1');

// NPC contra mascota: si llega a 0 queda derrotada, se guarda y vuelve más tarde
wild.target = { type: 'npc', id: petId };
pet.instance.state.hp = 3;
await mgr.attackNpcTarget('w1');
assert.ok(!mgr.activeNPCs.has(petId), 'derrotada: desaparece');
assert.ok(updates.some(u => u.u.$set?.['pet.faintedUntil']), 'se guarda cuándo vuelve');
assert.ok(emitted.some(e => e.ev === 'pet_update' && e.data.event === 'fainted'));
assert.strictEqual(wild.target.type, 'none', 'el salvaje la olvida');
assert.ok(pets.returnTimers.has('c1'));

// Desconexión: se guarda y se retira; liberar la borra
await pets.dismiss('c1');
assert.ok(!pets.returnTimers.has('c1'));
const id2 = await pets.summon('s1', owner, { npcTypeId: 3, name: 'Lobo', hp: 40 });
clearInterval(pets.timers.get(id2));
await pets.release('c1');
assert.ok(!mgr.activeNPCs.has(id2));
assert.ok(updates.some(u => u.u.$set && u.u.$set.pet === null));

console.log('✅ testPets OK');
process.exit(0);
