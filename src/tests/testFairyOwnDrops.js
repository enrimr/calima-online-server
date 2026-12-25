// El hada no recoge lo que ha tirado su dueño (ni al otro lado del borde); sí el botín y lo de otros. A mano, sí.
import assert from 'assert';
import registerEconomyHandlers from '../socket/handlers/economy.js';
import { GroundItems, isThrownBy } from '../systems/GroundItems.js';

const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill(0));
const maps = {
  c: { layers: { base: grid(10, 8) }, adjacentMaps: { north: 'n' } },
  n: { layers: { base: grid(10, 6) }, adjacentMaps: { south: 'c' } }
};
const mapManager = { getMap: (id) => maps[id], getMapNPCs: () => [] };

const groundItems = new GroundItems();
const chars = {
  A: { stats: { gold: 50 }, inventory: [{ itemId: 'IRON_INGOT', quantity: 3 }], markModified() {} },
  B: { stats: { gold: 50 }, inventory: [{ itemId: 'IRON_INGOT', quantity: 3 }], markModified() {} }
};
const players = new Map([
  ['A', { characterId: 'A', username: 'Ana', level: 2, map: 'c', position: { x: 3, y: 2 } }],
  ['B', { characterId: 'B', username: 'Beto', level: 2, map: 'c', position: { x: 4, y: 2 } }]
]);
function makeSocket(id) {
  const s = { id, handlers: {}, emitted: [] };
  s.on = (ev, fn) => { s.handlers[ev] = fn; };
  s.emit = (ev, data) => s.emitted.push({ ev, data });
  s.to = () => ({ emit() {} });
  const characterAction = (name, run) => async (data) => {
    const player = players.get(id);
    const r = await run({ player, character: chars[player.characterId], data: data ?? {} });
    if (typeof r === 'function') await r();
  };
  registerEconomyHandlers(s, {
    connectedPlayers: players, mapManager, merchantStock: {}, resourceNodes: {}, stockOf: () => [],
    trainSkill: () => null, acceptReportedInventory: () => {}, lockInventory: () => {}, characterAction, groundItems,
    io: { to: () => ({ emit() {} }) }
  });
  return s;
}
const last = (s, ev) => [...s.emitted].reverse().find(e => e.ev === ev)?.data;
const sA = makeSocket('A');
const sB = makeSocket('B');

// A tira un lingote y oro: le llegan marcados (mine) y el servidor sabe quién los tiró
await sA.handlers.ground_drop({ itemId: 'IRON_INGOT', qty: 1 });
const ingot = last(sA, 'ground_dropped');
assert.strictEqual(ingot.mine, true);
await sA.handlers.ground_drop({ itemId: 'GOLD', qty: 10 });
const gold = last(sA, 'ground_dropped');
assert.ok(isThrownBy(groundItems.get(ingot.dropId), 'A'));
assert.ok(!isThrownBy(groundItems.get(ingot.dropId), 'B'));

// 1) El hada de A no recoge lo que tiró A (aunque esté en su misma casilla)
for (const d of [ingot, gold]) {
  await sA.handlers.ground_pickup({ dropId: d.dropId, fairy: true });
  assert.strictEqual(last(sA, 'ground_pickup_failed').reason, 'own_drop');
  assert.ok(groundItems.get(d.dropId), 'sigue en el suelo');
}
assert.strictEqual(chars.A.stats.gold, 40);

// 2) El hada de B sí recoge lo que tiró A (otro jugador), a 1 casilla
await sB.handlers.ground_pickup({ dropId: ingot.dropId, fairy: true });
assert.strictEqual(last(sB, 'ground_picked').dropId, ingot.dropId);

// ...y el botín de monstruos (sin dueño que lo tirase), también el hada de A, a 2 casillas
const loot = groundItems.add({ itemId: 'IRON_INGOT', qty: 2, map: 'c', x: 5, y: 2 }).drop;
await sA.handlers.ground_pickup({ dropId: loot.dropId, fairy: true });
assert.strictEqual(last(sA, 'ground_picked').dropId, loot.dropId);
// Lo que suelta un muerto (owner pero no tirado con ground_drop) tampoco cuenta como tirado
const corpse = groundItems.add({ itemId: 'IRON_INGOT', qty: 1, map: 'c', x: 3, y: 2 }, 'A').drop;
await sA.handlers.ground_pickup({ dropId: corpse.dropId, fairy: true });
assert.strictEqual(last(sA, 'ground_picked').dropId, corpse.dropId);

// 3) A mano, A recoge su propio oro
await sA.handlers.ground_pickup({ dropId: gold.dropId });
assert.strictEqual(last(sA, 'ground_picked').gold, 50);

// Mundo continuo: lo tirado por A en el mapa vecino tampoco lo trae su hada; a mano sí
const pa = players.get('A');
pa.map = 'n'; pa.position = { x: 3, y: 5 };
await sA.handlers.ground_drop({ itemId: 'IRON_INGOT', qty: 1 });
const across = last(sA, 'ground_dropped');
assert.strictEqual(across.map, 'n');
pa.map = 'c'; pa.position = { x: 3, y: 0 }; // fila 5 de n = fila 1 de c: a 1 casilla
await sA.handlers.ground_pickup({ dropId: across.dropId, fairy: true });
assert.strictEqual(last(sA, 'ground_pickup_failed').reason, 'own_drop');
await sA.handlers.ground_pickup({ dropId: across.dropId });
assert.strictEqual(last(sA, 'ground_picked').dropId, across.dropId);

console.log('✅ testFairyOwnDrops OK');
