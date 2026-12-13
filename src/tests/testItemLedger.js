/**
 * El cliente no puede añadirse objetos sin origen (ItemLedger).
 * Ejecutar: node src/tests/testItemLedger.js
 */
import assert from 'assert';
import fs from 'fs';
import { reconcileInventory, newLedger, grantCredits, addShopBudget, SHOP_PRICES, CRAFT_RECIPES, GATHER_CAPACITY } from '../systems/ItemLedger.js';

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

// Fabricar: el producto aparece si desaparecen sus materiales
L = newLedger(T0);
r = run(inv(['PELT', 6], ['WOOL', 2]), inv(['ARMOR_LEATHER', 1]), L);
assert.deepStrictEqual(r.rejected, {});
r = run(inv(['PELT', 5], ['WOOL', 2]), inv(['PELT', 2], ['ARMOR_LEATHER', 1]), L);
assert.deepStrictEqual(r.rejected, { ARMOR_LEATHER: 1 }, 'faltan pieles');
// Carpintería: 5 de madera -> 5 flechas
r = run(inv(['WOOD', 10]), inv(['ARROW', 10]), L);
assert.deepStrictEqual(r.rejected, {});

// Recolectar: materias primas a ritmo limitado
L = newLedger(T0);
r = run([], inv(['WOOD', GATHER_CAPACITY + 50]), L);
assert.deepStrictEqual(r.rejected, { WOOD: 50 });
r = run([], inv(['IRON_ORE', 10]), L, { now: T0 + 2000 });
assert.deepStrictEqual(r.rejected, { IRON_ORE: 4 }, '3 por segundo');
r = run([], inv(['FISH', 30]), L, { now: T0 + 12000 });
assert.deepStrictEqual(r.rejected, {});

// Tiendas: solo con oro gastado
L = newLedger(T0);
r = run([], inv(['SWORD', 1]), L);
assert.deepStrictEqual(r.rejected, { SWORD: 1 });
addShopBudget(L, SHOP_PRICES.SCROLL_POISON * 3);
r = run([], inv(['SCROLL_POISON', 4]), L);
assert.deepStrictEqual(r.rejected, { SCROLL_POISON: 1 });
assert.strictEqual(L.shopBudget, 0);

// Equipo: solo lo que está en el inventario
L = newLedger(T0);
r = run(inv(['SWORD', 1]), inv(['SWORD', 1]), L, { reportedEquipment: { weapon: 'SWORD', armor: 'ARMOR_PLATE_GOLD', helmet: null } });
assert.deepStrictEqual(r.equipment, { weapon: 'SWORD', armor: null, helmet: null });

// Mismas recetas y precios que la web (si está clonada al lado)
const web = p => new URL(`../../../../repo/js/${p}`, import.meta.url);
if (fs.existsSync(web('systems/Skills.js'))) {
  const skills = fs.readFileSync(web('systems/Skills.js'), 'utf8');
  const block = skills.slice(skills.indexOf('CARPENTER: {'));
  for (const m of block.matchAll(/\{ result: '(\w+)', materials: \[(.*?)\]/g)) {
    const mats = Object.fromEntries([...m[2].matchAll(/itemType: '(\w+)', quantity: (\d+)/g)].map(x => [x[1], Number(x[2])]));
    assert.ok(CRAFT_RECIPES.some(rc => rc.result === m[1] && JSON.stringify(rc.materials) === JSON.stringify(mats)), `receta ${m[1]} en el servidor`);
  }
  const npcs = fs.readFileSync(web('entities/NPCTypes.js'), 'utf8');
  for (const m of npcs.matchAll(/itemType: '(\w+)', quantity: \d+, price: (\d+)/g)) {
    assert.ok(SHOP_PRICES[m[1]] <= Number(m[2]), `precio de tienda de ${m[1]}`);
  }
}

console.log('✅ ItemLedger OK');
