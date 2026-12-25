// node src/tests/testCrossBorderInteraction.js — mundo continuo: atacar, hablar y recoger a través del borde
import assert from 'assert';
import { mapOffset, positionFrom } from '../systems/NeighborView.js';
import { outOfAttackRange } from '../systems/AttackRange.js';
import { GroundItems } from '../systems/GroundItems.js';
import registerCombatHandlers from '../socket/handlers/combat.js';
import registerEconomyHandlers from '../socket/handlers/economy.js';

const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill(0));
const maps = {
  c: { layers: { base: grid(10, 8) }, adjacentMaps: { north: 'n', east: 'e' } },
  n: { layers: { base: grid(10, 6) }, adjacentMaps: { south: 'c', east: 'ne' } },
  e: { layers: { base: grid(12, 8) }, adjacentMaps: { west: 'c' } },
  ne: { layers: { base: grid(12, 6) }, adjacentMaps: { west: 'n', south: 'e' } },
  far: { layers: { base: grid(10, 8) }, adjacentMaps: {} }
};
const getMap = (id) => maps[id];

// ---- Geometría: misma que la vista de vecinos (fila H-2 del norte = fila 0 de c) ----
assert.deepStrictEqual(mapOffset('c', 'c', getMap), { dx: 0, dy: 0 });
assert.deepStrictEqual(mapOffset('c', 'n', getMap), { dx: 0, dy: -4 });
assert.deepStrictEqual(mapOffset('n', 'c', getMap), { dx: 0, dy: 4 });
assert.deepStrictEqual(mapOffset('c', 'ne', getMap), { dx: 8, dy: -4 });
assert.strictEqual(mapOffset('c', 'far', getMap), null);
assert.deepStrictEqual(positionFrom('c', { x: 3, y: 4 }, 'n', getMap), { x: 3, y: 0, map: 'c' });
assert.strictEqual(positionFrom('c', { x: 3, y: 4 }, 'far', getMap), null);
// Simétrico: lo que A ve de B a distancia d, B lo ve de A a la misma distancia
const a = { x: 3, y: 1 }, b = { x: 3, y: 3 }; // a en c, b en n
const ab = positionFrom('c', b, 'n', getMap), ba = positionFrom('n', a, 'c', getMap);
assert.strictEqual(Math.hypot(a.x - ab.x, a.y - ab.y), Math.hypot(b.x - ba.x, b.y - ba.y));

// ---- Rango: las mismas distancias a través del borde ----
const from = { x: 3, y: 1, map: 'c' };
assert.strictEqual(outOfAttackRange(from, positionFrom('c', { x: 3, y: 4 }, 'n', getMap), 'melee'), false); // 1 casilla
assert.strictEqual(outOfAttackRange(from, positionFrom('c', { x: 3, y: 2 }, 'n', getMap), 'melee'), true);  // 3 casillas
assert.strictEqual(outOfAttackRange(from, positionFrom('c', { x: 3, y: 0 }, 'n', getMap), 'ranged'), false); // 5 casillas
assert.strictEqual(outOfAttackRange(from, { x: 3, y: 4, map: 'n' }, 'melee'), true); // sin traducir: otro mapa

// ---- Sockets falsos ----
function fakeSocket(id) {
  const handlers = {}, emitted = [], roomEmits = [];
  return {
    id, handlers, emitted, roomEmits,
    on: (ev, fn) => { handlers[ev] = fn; },
    emit: (ev, data) => emitted.push({ ev, data }),
    to: (room) => ({ emit: (ev, data) => roomEmits.push({ room, ev, data }) })
  };
}
const mapManager = { getMap, isSafeZone: (id) => id === 'town' };
const last = (s, ev) => [...s.emitted].reverse().find(e => e.ev === ev)?.data;

// ---- Ataque PvP a un jugador del mapa vecino ----
{
  const connectedPlayers = new Map();
  const attacker = { username: 'Ana', characterId: 'A', map: 'c', position: { x: 3, y: 1 }, hp: 50, recentAttacks: [] };
  connectedPlayers.set('s1', attacker);
  connectedPlayers.set('s2', { username: 'Bea', characterId: 'B', map: 'n', position: { x: 3, y: 4 }, hp: 50 });
  connectedPlayers.set('s3', { username: 'Lejos', characterId: 'C', map: 'n', position: { x: 3, y: 1 }, hp: 50 });
  connectedPlayers.set('s4', { username: 'Otro', characterId: 'D', map: 'far', position: { x: 3, y: 1 }, hp: 50 });
  let loaded = 0;
  const Character = { findById: async () => { loaded++; return null; } }; // corta tras validar
  const socket = fakeSocket('s1');
  registerCombatHandlers(socket, {
    io: { to: () => ({ emit() {} }) }, Character, connectedPlayers, npcManager: { activeNPCs: new Map() }, mapManager,
    guardSystem: { isGuard: () => false }, statusEffects: {}, botManager: {}, pvpEvent: null,
    characterAction: () => () => {}, revealPlayer: () => {}
  });
  const hit = async (target) => { attacker.lastPvpAttackAt = 0; attacker.recentAttacks = []; socket.emitted.length = 0; await socket.handlers.player_attack({ targetSocketId: target, weaponType: 'melee' }); };
  await hit('s2');
  assert.strictEqual(last(socket, 'player_attack_result'), undefined, 'vecino al lado: pasa las validaciones');
  assert.strictEqual(loaded, 1);
  await hit('s3');
  assert.strictEqual(last(socket, 'player_attack_result').reason, 'Objetivo fuera de rango');
  await hit('s4');
  assert.strictEqual(last(socket, 'player_attack_result').reason, 'El jugador objetivo está en otro mapa');
  // Quien está en una ciudad no se puede atacar desde el otro lado
  maps.c.adjacentMaps.west = 'town';
  maps.town = { layers: { base: grid(10, 8) }, adjacentMaps: { east: 'c' } };
  connectedPlayers.set('s5', { username: 'Ciudad', characterId: 'E', map: 'town', position: { x: 9, y: 1 }, hp: 50 });
  attacker.position = { x: 1, y: 1 };
  await hit('s5');
  assert.ok(last(socket, 'player_attack_result').safeZone, 'zona segura del defensor');
  delete maps.c.adjacentMaps.west; delete maps.town;
  attacker.position = { x: 3, y: 1 };

  // ---- Ataque a un monstruo del mapa vecino ----
  const npcManager = { activeNPCs: new Map([
    ['wolf', { instance: { position: { x: 3, y: 4, map: 'n' } }, npcType: { stats: {} } }],
    ['wolfFar', { instance: { position: { x: 3, y: 1, map: 'n' } }, npcType: { stats: {} } }]
  ]) };
  const s2 = fakeSocket('s1');
  registerCombatHandlers(s2, {
    io: { to: () => ({ emit() {} }) }, Character, connectedPlayers, npcManager, mapManager,
    guardSystem: { isGuard: () => false }, statusEffects: {}, botManager: {}, pvpEvent: null,
    characterAction: () => () => {}, revealPlayer: () => {}
  });
  loaded = 0;
  await s2.handlers.attack_npc({ instanceId: 'wolf', weaponType: 'melee' });
  assert.strictEqual(last(s2, 'attack_npc_result'), undefined, 'monstruo vecino al lado: pasa el rango');
  assert.strictEqual(loaded, 1);
  attacker.recentAttacks = [];
  await s2.handlers.attack_npc({ instanceId: 'wolfFar', weaponType: 'melee' });
  assert.ok(last(s2, 'attack_npc_result').outOfRange);
}

// ---- Recoger un objeto del suelo del mapa vecino ----
{
  const groundItems = new GroundItems();
  const near = groundItems.add({ itemId: 'IRON_INGOT', qty: 1, map: 'n', x: 3, y: 4 }).drop; // y=0 en c
  const farDrop = groundItems.add({ itemId: 'IRON_INGOT', qty: 1, map: 'n', x: 3, y: 2 }).drop; // y=-2 en c
  const gold = groundItems.add({ itemId: 'GOLD', qty: 7, map: 'e', x: 1, y: 3 }).drop; // x=9 en c
  const player = { username: 'Ana', map: 'c', position: { x: 3, y: 1 } };
  const character = { inventory: [], stats: { gold: 0 }, markModified() {} };
  const socket = fakeSocket('s1');
  const characterAction = (name, fn) => async (data) => { const r = await fn({ player, character, data }); if (typeof r === 'function') r(); };
  registerEconomyHandlers(socket, {
    io: { to: () => ({ emit() {} }) }, connectedPlayers: new Map([['s1', player]]), mapManager, groundItems,
    characterAction, acceptReportedInventory: () => {}, lockInventory: () => {}
  });
  await socket.handlers.ground_pickup({ dropId: farDrop.dropId });
  assert.strictEqual(last(socket, 'ground_pickup_failed').reason, 'too_far');
  assert.ok(groundItems.get(farDrop.dropId), 'sigue en el suelo');
  await socket.handlers.ground_pickup({ dropId: near.dropId });
  assert.strictEqual(last(socket, 'ground_picked').dropId, near.dropId);
  assert.ok(character.inventory.some(it => it.id === 'IRON_INGOT' || it.itemId === 'IRON_INGOT' || it.type === 'IRON_INGOT'), 'al inventario');
  assert.strictEqual(groundItems.get(near.dropId), undefined, 'ya no está en el suelo');
  const rooms = socket.roomEmits.filter(e => e.ev === 'ground_item_removed').map(e => e.room).sort();
  assert.deepStrictEqual(rooms, ['c', 'n'], 'desaparece para los de los dos mapas');
  player.position = { x: 8, y: 3 };
  await socket.handlers.ground_pickup({ dropId: gold.dropId });
  assert.strictEqual(last(socket, 'ground_picked').gold, 7);
}

console.log('✅ testCrossBorderInteraction OK');
