/**
 * El cliente no puede añadirse objetos sin origen (ItemLedger).
 * Ejecutar: node src/tests/testItemLedger.js
 */
import assert from 'assert';
import { reconcileInventory, newLedger, grantCredits } from '../systems/ItemLedger.js';

const T0 = 1_000_000;
const inv = (...pairs) => pairs.map(([itemId, quantity], i) => ({ slot: i + 1, itemId, quantity }));
const run = (stored, reported, ledger, extra = {}) => reconcileInventory({ stored, reported, ledger, now: T0, ...extra });
const ids = r => Object.fromEntries(r.inventory.map(i => [i.itemId, i.quantity]));

// Objeto de la nada: se descarta
let L = newLedger(T0);
let r = run(inv(['POTION_RED', 2]), inv(['POTION_RED', 2], ['SWORD_IRON', 1], ['DRAGON_SCALE', 50]), L);
assert.deepStrictEqual(r.rejected, { SWORD_IRON: 1, DRAGON_SCALE: 50 });
assert.deepStrictEqual(ids(r), { POTION_RED: 2 });

// Gastar y vender siempre se acepta
r = run(inv(['POTION_RED', 5], ['SWORD', 1]), inv(['POTION_RED', 1]), L);
assert.deepStrictEqual(r.rejected, {});

// Lingotes: ya no se pueden inventar (antes clampSmeltedItems)
r = run(inv(['IRON_INGOT', 2]), inv(['IRON_INGOT', 7]), L);
assert.deepStrictEqual(r.rejected, { IRON_INGOT: 5 });

// Botín del servidor: exactamente lo que soltó el monstruo, una sola vez
L = newLedger(T0);
grantCredits(L, [{ itemId: 'PELT', amount: 2 }, { itemId: 'SWORD_IRON', amount: 1 }]);
r = run([], inv(['PELT', 2], ['SWORD_IRON', 1]), L);
assert.deepStrictEqual(r.rejected, {});
r = run(inv(['PELT', 2], ['SWORD_IRON', 1]), inv(['PELT', 2], ['SWORD_IRON', 2]), L);
assert.deepStrictEqual(r.rejected, { SWORD_IRON: 1 });

// Fabricar, recolectar o comprar en el navegador ya no vale: lo hace el servidor (Economy.js)
L = newLedger(T0);
r = run(inv(['PELT', 6], ['WOOL', 2]), inv(['ARMOR_LEATHER', 1]), L);
assert.deepStrictEqual(r.rejected, { ARMOR_LEATHER: 1 }, 'fabricar');
r = run([], inv(['WOOD', 5]), L);
assert.deepStrictEqual(r.rejected, { WOOD: 5 }, 'recolectar');
r = run([], inv(['SWORD', 1]), L);
assert.deepStrictEqual(r.rejected, { SWORD: 1 }, 'comprar');

// Equipo: solo lo que está en el inventario
L = newLedger(T0);
r = run(inv(['SWORD', 1]), inv(['SWORD', 1]), L, { reportedEquipment: { weapon: 'SWORD', armor: 'ARMOR_PLATE_GOLD', helmet: null } });
assert.deepStrictEqual(r.equipment, { weapon: 'SWORD', armor: null, helmet: null });

console.log('✅ ItemLedger OK');
