/**
 * Compras, fabricación y recolección hechas por el servidor (Economy.js).
 * Ejecutar: node src/tests/testEconomy.js
 */
import assert from 'assert';
import fs from 'fs';
import { shopBuy, shopOf, craftItem, gatherAttempt, GatherNodes, workTime, CRAFT_RECIPES, SHOPS } from '../systems/Economy.js';

const inv = (...pairs) => pairs.map(([itemId, quantity], i) => ({ slot: i + 1, itemId, quantity }));
const ids = list => Object.fromEntries(list.map(i => [i.itemId, i.quantity]));
const merchant = { type: 'merchant', x: 10, y: 10 };

// ---- Tiendas ----
assert.strictEqual(shopOf('merchant'), SHOPS.merchant_general);
let r = shopBuy({ itemId: 'POTION_RED', qty: 3, inventory: [], gold: 100, pos: { x: 11, y: 10 }, npcs: [merchant] });
assert.ok(r.ok); assert.strictEqual(r.gold, 40); assert.deepStrictEqual(ids(r.inventory), { POTION_RED: 3 });
r = shopBuy({ itemId: 'POTION_RED', qty: 3, inventory: [], gold: 50, pos: { x: 11, y: 10 }, npcs: [merchant] });
assert.strictEqual(r.reason, 'no_gold'); assert.strictEqual(r.gold, 50);
r = shopBuy({ itemId: 'POTION_RED', qty: 1, inventory: [], gold: 100, pos: { x: 30, y: 10 }, npcs: [merchant] });
assert.strictEqual(r.reason, 'not_sold', 'lejos del mercader');
r = shopBuy({ itemId: 'ARMOR_PLATE_GOLD', qty: 1, inventory: [], gold: 1e6, pos: { x: 10, y: 10 }, npcs: [merchant] });
assert.strictEqual(r.reason, 'not_sold', 'este mercader no lo vende');
r = shopBuy({ itemId: 'POTION_RED', qty: -5, inventory: [], gold: 100, pos: { x: 10, y: 10 }, npcs: [merchant] });
assert.strictEqual(r.reason, 'bad_qty');

// ---- Fabricación ----
r = craftItem({ profession: 'TAILOR', recipe: 'x', result: 'ARMOR_LEATHER', qty: 2, inventory: inv(['PELT', 13], ['WOOL', 4]), skills: { tailoring: 20 } });
assert.ok(r.ok); assert.strictEqual(r.made, 2); assert.deepStrictEqual(ids(r.inventory), { PELT: 1, ARMOR_LEATHER: 2 });
r = craftItem({ profession: 'TAILOR', result: 'ARMOR_LEATHER', inventory: inv(['PELT', 6], ['WOOL', 2]), skills: { tailoring: 3 } });
assert.strictEqual(r.reason, 'low_skill');
r = craftItem({ profession: 'COOK', result: 'FISH_COOKED', inventory: inv(['FISH', 1]), skills: {} });
assert.strictEqual(r.reason, 'no_materials');
r = craftItem({ profession: 'CARPENTRY_MENU', result: 'ARROW', qty: 2, inventory: inv(['WOOD', 10]), skills: {} });
assert.strictEqual(r.reason, 'no_tool', 'sin serrucho');
r = craftItem({ profession: 'CARPENTRY_MENU', result: 'ARROW', qty: 2, inventory: inv(['CARPENTER_SAW', 1], ['WOOD', 10]), skills: {} });
assert.deepStrictEqual(ids(r.inventory), { CARPENTER_SAW: 1, ARROW: 10 }, '5 de madera -> 5 flechas');
r = craftItem({ profession: 'TAILOR', result: 'SWORD_IRON', inventory: [], skills: {} });
assert.strictEqual(r.reason, 'unknown');

// ---- Recolección ----
const base = { resourceType: 'TREE', x: 5, y: 6, map: 'm', pos: { x: 5, y: 5 }, weapon: 'AXE', skills: { woodcutting: 1 }, inventory: [] };
const state = { lastAt: 0, nodes: new GatherNodes() };
let t = 1_000_000;
r = gatherAttempt({ ...base, weapon: 'SWORD', state, now: t });
assert.strictEqual(r.reason, 'no_tool');
r = gatherAttempt({ ...base, pos: { x: 9, y: 9 }, state, now: t });
assert.strictEqual(r.reason, 'too_far');
r = gatherAttempt({ ...base, state, now: t, rng: () => 0 });
assert.ok(r.ok && r.succeeded); assert.ok(ids(r.inventory).WOOD > 0);
r = gatherAttempt({ ...base, state, now: t + 100, rng: () => 0 });
assert.strictEqual(r.reason, 'too_fast');
// Agotar el árbol
let n = 0;
while ((r = gatherAttempt({ ...base, state, now: (t += workTime(2500, 1)), rng: () => 0 })).ok && n++ < 500);
assert.strictEqual(r.reason, 'depleted');
r = gatherAttempt({ ...base, resourceType: 'FISHING_SPOT', weapon: 'FISHING_ROD', state: { lastAt: 0, nodes: new GatherNodes() }, isWater: () => false });
assert.strictEqual(r.reason, 'no_water');
// Fallo de tirada: nada nuevo
r = gatherAttempt({ ...base, state: { lastAt: 0, nodes: new GatherNodes() }, rng: () => 0.99 });
assert.ok(r.ok && !r.succeeded); assert.deepStrictEqual(r.inventory, []);

// ---- Mismos datos que la web (si está clonada al lado) ----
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
    assert.ok(Object.values(SHOPS).some(s => s[m[1]] === Number(m[2])), `precio de tienda de ${m[1]}`);
  }
}

console.log('✅ Economy OK');
