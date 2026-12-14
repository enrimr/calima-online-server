// node src/tests/testBoat.js — barca: coste en madera y navegación por agua
import assert from 'assert';
import { BOAT_WOOD_COST, countWood, consumeWood, checkBoatRequirements, BOAT_TOOL, BOAT_MIN_CARPENTRY } from '../systems/Boat.js';
import { getInstance } from '../systems/MapManager.js';
import { SPAWN_TABLE, EXTRA_MONSTER_TYPES, getMonsterLook } from '../data/onlineSpawns.js';

assert.strictEqual(BOAT_WOOD_COST, 10000);
const inv = [{ slot: 1, itemId: 'WOOD', quantity: 6000 }, { slot: 2, itemId: 'AXE', quantity: 1 }, { slot: 3, itemId: 'WOOD', quantity: 4500 }];
assert.strictEqual(countWood(inv), 10500);
assert.strictEqual(consumeWood(inv.slice(0, 2), BOAT_WOOD_COST).ok, false);
const r = consumeWood(inv, BOAT_WOOD_COST);
assert.ok(r.ok);
assert.deepStrictEqual(r.inventory, [{ slot: 2, itemId: 'AXE', quantity: 1 }, { slot: 3, itemId: 'WOOD', quantity: 500 }]);

// Herramienta de construcción + Carpintería mínima
assert.strictEqual(BOAT_TOOL, 'CARPENTER_SAW');
assert.strictEqual(BOAT_MIN_CARPENTRY, 10);
assert.deepStrictEqual(checkBoatRequirements(inv, 50), { ok: false, reason: 'no_tool' });
const withSaw = [...inv, { slot: 4, itemId: 'CARPENTER_SAW', quantity: 1 }];
assert.deepStrictEqual(checkBoatRequirements(withSaw, 9), { ok: false, reason: 'low_skill', have: 9, need: 10 });
assert.deepStrictEqual(checkBoatRequirements(withSaw, 10), { ok: true });
assert.strictEqual(checkBoatRequirements(withSaw, 'x').ok, false);

const mm = getInstance();
await mm.loadAllMaps();
const coast = mm.maps.get('sunny_coast');
const isle = mm.maps.get('dragon_isle');
assert.ok(isle, 'dragon_isle cargado');
assert.strictEqual(coast.adjacentMaps.south, 'dragon_isle');
assert.strictEqual(isle.adjacentMaps.north, 'sunny_coast');
// Mar al sur de la playa: bloqueado a pie, navegable con barca
const y = 38, x = 29;
assert.strictEqual(mm.validateMovement('sunny_coast', x, y - 1, x, y).valid, false);
assert.strictEqual(mm.validateMovement('sunny_coast', x, y - 1, x, y, { hasBoat: true }).valid, true);
// Ruta marítima: desde la orilla norte de la isla se llega navegando hasta la playa de desembarco
const base = isle.layers.base;
let row = 0;
while (base[row][29] === 1) row++;
assert.ok(row > 3 && mm.isWalkable('dragon_isle', 29, row), 'playa de desembarco al final de la ruta');

assert.deepStrictEqual(SPAWN_TABLE.dragon_isle, [[11, 6], [12, 1], [36, 4]]);
const lion = EXTRA_MONSTER_TYPES.find(t => t.npcTypeId === 11);
const dragon = EXTRA_MONSTER_TYPES.find(t => t.npcTypeId === 12);
assert.strictEqual(getMonsterLook(lion), 'lion');
assert.strictEqual(getMonsterLook(dragon), 'great_dragon');
assert.ok(dragon.stats.hp >= 4000 && lion.stats.hp > 870, 'monstruos más duros que el jefe de la cima');
console.log('✅ testBoat OK');

// Objeto «Barca»: se añade una sola vez en el primer hueco libre
{
  const { addBoatItem, BOAT_ITEM } = await import('../systems/Boat.js');
  const built = consumeWood([{ slot: 1, itemId: 'WOOD', quantity: 10000 }, { slot: 2, itemId: 'CARPENTER_SAW', quantity: 1 }], BOAT_WOOD_COST);
  const a = addBoatItem(built.inventory);
  assert.ok(a.added);
  assert.deepStrictEqual(a.inventory, [{ slot: 1, itemId: BOAT_ITEM, quantity: 1 }, { slot: 2, itemId: 'CARPENTER_SAW', quantity: 1 }]);
  assert.strictEqual(countWood(a.inventory), 0, 'la madera se gasta');
  assert.strictEqual(addBoatItem(a.inventory).added, false, 'no se duplica');
  const full = Array.from({ length: 30 }, (_, i) => ({ slot: i + 1, itemId: 'AXE', quantity: 1 }));
  assert.strictEqual(addBoatItem(full).added, false, 'inventario lleno');
  console.log('✅ objeto Barca en el inventario');
}

// Carabela, Nao y Barco pirata: más madera y Carpintería; el Barco pirata solo para Piratas
{
  const { VESSELS, checkVesselRequirements, addBoatItem, hasAnyVessel } = await import('../systems/Boat.js');
  assert.ok(VESSELS.CARAVEL.wood > VESSELS.BOAT.wood && VESSELS.NAO.wood > VESSELS.CARAVEL.wood && VESSELS.PIRATE_SHIP.wood > VESSELS.NAO.wood);
  const saw = [{ slot: 1, itemId: 'CARPENTER_SAW', quantity: 1 }];
  assert.deepStrictEqual(checkVesselRequirements('NAO', saw, 29, 'guerrero'), { ok: false, reason: 'low_skill', have: 29, need: 30 });
  assert.deepStrictEqual(checkVesselRequirements('NAO', saw, 30, 'guerrero'), { ok: true });
  assert.deepStrictEqual(checkVesselRequirements('PIRATE_SHIP', saw, 100, 'guerrero'), { ok: false, reason: 'not_sailor' });
  assert.deepStrictEqual(checkVesselRequirements('PIRATE_SHIP', saw, 40, 'pirata'), { ok: true });
  assert.strictEqual(checkVesselRequirements('X', saw, 100, 'pirata').reason, 'unknown');
  const r = addBoatItem(saw, 'CARAVEL');
  assert.deepStrictEqual(r.inventory[1], { slot: 2, itemId: 'CARAVEL', quantity: 1 });
  assert.ok(hasAnyVessel(r.inventory) && !hasAnyVessel(saw));
  console.log('✅ barcos: Carabela, Nao y Barco pirata');
}
