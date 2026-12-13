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

// ---- Existencias de las tiendas ----
{
  const { MerchantStock, SHOP_STOCK, shopSell, gainSkillExp, skillExpRequired, RESTOCK_MS } = await import('../systems/Economy.js');
  const st = new MerchantStock();
  const t0 = 1_000_000;
  const saws = SHOP_STOCK.merchant_general.CARPENTER_SAW;
  let b = shopBuy({ itemId: 'CARPENTER_SAW', qty: saws, inventory: [], gold: 1e7, pos: { x: 10, y: 10 }, npcs: [merchant], stock: st, map: 'm', now: t0 });
  assert.ok(b.ok, 'compra todas las existencias');
  assert.strictEqual(st.get('m', merchant, t0).items.CARPENTER_SAW, 0);
  b = shopBuy({ itemId: 'CARPENTER_SAW', qty: 1, inventory: [], gold: 1e7, pos: { x: 10, y: 10 }, npcs: [merchant], stock: st, map: 'm', now: t0 + 1 });
  assert.strictEqual(b.reason, 'no_stock', 'sin existencias no se vende');
  b = shopBuy({ itemId: 'CARPENTER_SAW', qty: 1, inventory: [], gold: 1e7, pos: { x: 10, y: 10 }, npcs: [merchant], stock: st, map: 'otro', now: t0 + 1 });
  assert.ok(b.ok, 'otro mercader (otro mapa) tiene las suyas');
  assert.strictEqual(st.get('m', merchant, t0 + RESTOCK_MS).items.CARPENTER_SAW, saws, 'se repone');

  // ---- Ventas: el oro lo pone el servidor ----
  let s = shopSell({ itemId: 'POTION_RED', qty: 2, inventory: inv(['POTION_RED', 3]), gold: 5, pos: { x: 10, y: 11 }, npcs: [merchant], stock: st, map: 'm2', now: t0 });
  assert.ok(s.ok); assert.strictEqual(s.earned, 20); assert.strictEqual(s.gold, 25); assert.deepStrictEqual(ids(s.inventory), { POTION_RED: 1 });
  assert.strictEqual(st.get('m2', merchant, t0).items.POTION_RED, SHOP_STOCK.merchant_general.POTION_RED + 2, 'vuelve a sus existencias');
  s = shopSell({ itemId: 'PELT', qty: 1, inventory: inv(['PELT', 1]), gold: 0, pos: { x: 10, y: 10 }, npcs: [merchant] });
  assert.ok(s.ok); assert.strictEqual(s.earned, 12, 'botín a su sellPrice');
  s = shopSell({ itemId: 'PELT', qty: 5, inventory: inv(['PELT', 1]), gold: 0, pos: { x: 10, y: 10 }, npcs: [merchant] });
  assert.strictEqual(s.reason, 'no_items');
  s = shopSell({ itemId: 'PELT', qty: 1, inventory: inv(['PELT', 1]), gold: 0, pos: { x: 40, y: 10 }, npcs: [merchant] });
  assert.strictEqual(s.reason, 'not_bought', 'lejos del mercader');

  // ---- Niveles de las profesiones (los sube el servidor) ----
  const skills = { tailoring: 1 }, skillExp = {};
  let g = gainSkillExp({ skills, skillExp, cls: 'MAGE', skill: 'TAILORING', baseExp: skillExpRequired(1), times: 1 });
  assert.strictEqual(g.level, 2); assert.strictEqual(skills.tailoring, 2); assert.strictEqual(skillExp.tailoring, 0);
  const w = { mining: 1 }, we = {};
  g = gainSkillExp({ skills: w, skillExp: we, cls: 'WARRIOR', skill: 'MINING', baseExp: 10, times: 5 });
  assert.strictEqual(g.level, 1, 'guerrero: minería x2 más lenta (necesita 100, lleva 25)'); assert.strictEqual(we.mining, 25);
  assert.strictEqual((await import('../systems/Economy.js')).classModifier('guerrero', 'MINING'), 2, 'clase guardada en español');
}

// ---- Árboles y vetas: los decide el servidor ----
{
  const { buildResourceNodes, ResourceNodeIndex } = await import('../systems/ResourceNodes.js');
  const grass = Array.from({ length: 40 }, () => Array(60).fill(0));
  const props = Array.from({ length: 40 }, () => Array(60).fill(0)); props[5][7] = 3;
  const a = buildResourceNodes('training_fields', { layers: { base: grass, props } });
  const b2 = buildResourceNodes('training_fields', { layers: { base: grass, props } });
  assert.deepStrictEqual(a, b2, 'siempre los mismos sitios');
  assert.strictEqual(a.filter(n => n.type === 'TREE' && !n.prop).length, 12);
  assert.ok(a.some(n => n.prop && n.x === 7 && n.y === 5), 'árbol de la capa de props');
  const idx = new ResourceNodeIndex(() => ({ layers: { base: grass, props } }));
  const tree = idx.nodes('training_fields').find(n => n.type === 'TREE');
  assert.ok(idx.has('training_fields', 'TREE', tree.x, tree.y));
  assert.ok(!idx.has('training_fields', 'IRON_VEIN', tree.x, tree.y));
  const empty = [...Array(60).keys()].find(x => !idx.nodes('training_fields').some(n => n.x === x && n.y === 1));
  const st2 = { lastAt: 0, nodes: new GatherNodes() };
  const r2 = gatherAttempt({ resourceType: 'TREE', x: empty, y: 1, map: 'training_fields', pos: { x: empty, y: 1 }, weapon: 'AXE', skills: {}, inventory: [], state: st2, hasNode: (m, t, x, y) => idx.has(m, t, x, y) });
  assert.strictEqual(r2.reason, 'no_resource', 'sin árbol en esa casilla no se tala');
}
console.log('✅ existencias, ventas, niveles de profesión y árboles/vetas del servidor');
