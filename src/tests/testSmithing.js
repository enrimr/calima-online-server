// node src/tests/testSmithing.js — herrería validada por el servidor (fragua, nivel, materiales y lingotes)
import assert from 'assert';
import fs from 'fs';
import { smithCraft, clampSmeltedItems, findForge, SMITH_RECIPES, FORGE_RANGE, isForgeNPC } from '../systems/Smithing.js';
import { getInstance } from '../systems/MapManager.js';

const npcs = [{ type: 'merchant', x: 20, y: 21 }, { type: 'blacksmith_ullathorpe', x: 12, y: 12 }];
const inv = [{ slot: 1, itemId: 'IRON_ORE', quantity: 10 }, { slot: 2, itemId: 'WOOD', quantity: 1 }];

// Lejos del herrero: no se gasta nada
let r = smithCraft({ result: 'IRON_INGOT', qty: 5, inventory: inv, skill: 10, pos: { x: 12 + FORGE_RANGE + 1, y: 12 }, npcs });
assert.deepStrictEqual([r.ok, r.reason], [false, 'no_forge']);
assert.strictEqual(r.inventory[0].quantity, 10);
assert.strictEqual(smithCraft({ result: 'IRON_INGOT', inventory: inv, skill: 10, pos: undefined, npcs }).reason, 'no_forge');
// A FORGE_RANGE casillas: funde lo que da el mineral
const near = { x: 12 + FORGE_RANGE, y: 12 - FORGE_RANGE };
r = smithCraft({ result: 'IRON_INGOT', qty: 99, inventory: inv, skill: 10, pos: near, npcs });
assert.ok(r.ok); assert.strictEqual(r.made, 3);
assert.deepStrictEqual(r.inventory, [{ slot: 1, itemId: 'IRON_ORE', quantity: 1 }, { slot: 2, itemId: 'WOOD', quantity: 1 }, { slot: 3, itemId: 'IRON_INGOT', quantity: 3 }]);
assert.strictEqual(inv[0].quantity, 10, 'no muta la entrada');
// Forjar una espada con los lingotes
r = smithCraft({ result: 'SWORD', inventory: r.inventory, skill: 10, pos: near, npcs });
assert.ok(r.ok);
assert.deepStrictEqual(r.inventory.map(i => [i.itemId, i.quantity]), [['IRON_ORE', 1], ['SWORD', 1]]);
// Nivel, materiales, receta desconocida y mochila llena
assert.deepStrictEqual(smithCraft({ result: 'SWORD', inventory: [{ slot: 1, itemId: 'IRON_INGOT', quantity: 3 }, { slot: 2, itemId: 'WOOD', quantity: 1 }], skill: 9, pos: near, npcs }).reason, 'low_skill');
assert.strictEqual(smithCraft({ result: 'SWORD', inventory: [], skill: 50, pos: near, npcs }).reason, 'no_materials');
assert.strictEqual(smithCraft({ result: 'GOLD', inventory: inv, skill: 100, pos: near, npcs }).reason, 'unknown');
const full = Array.from({ length: 30 }, (_, i) => ({ slot: i + 1, itemId: i === 0 ? 'IRON_INGOT' : `X${i}`, quantity: 12 }));
assert.strictEqual(smithCraft({ result: 'HELMET_FULL', inventory: full, skill: 30, pos: near, npcs }).reason, 'full');
assert.ok(isForgeNPC({ type: 'armorer_arenaria' }) && isForgeNPC({ type: 'blacksmith' }) && !isForgeNPC({ type: 'merchant' }));
assert.strictEqual(findForge(npcs, { x: 'a', y: 1 }), null);

// El cliente no puede inventarse lingotes en update_stats (sí gastarlos)
const stored = [{ slot: 1, itemId: 'IRON_INGOT', quantity: 2 }];
let c = clampSmeltedItems(stored, [{ slot: 1, itemId: 'IRON_INGOT', quantity: 2 }, { slot: 2, itemId: 'GOLD_INGOT', quantity: 5 }, { slot: 3, itemId: 'SWORD', quantity: 1 }]);
assert.deepStrictEqual(c.clamped, ['GOLD_INGOT']);
assert.deepStrictEqual(c.inventory.map(i => i.itemId), ['IRON_INGOT', 'SWORD']);
c = clampSmeltedItems(stored, [{ slot: 1, itemId: 'IRON_INGOT', quantity: 1 }, { slot: 4, itemId: 'IRON_INGOT', quantity: 9 }]);
assert.deepStrictEqual(c.inventory.map(i => i.quantity), [1, 1]);
c = clampSmeltedItems(stored, [{ slot: 1, itemId: 'IRON_INGOT', quantity: 1 }]);
assert.deepStrictEqual(c.clamped, []);

// Los herreros de los mapas del servidor cuentan como fragua
const mm = getInstance();
await mm.loadAllMaps();
for (const [map, x, y] of [['newbie_city', 12, 12], ['mountain_city', 10, 15], ['desert_city', 10, 12]]) {
  assert.ok(findForge(mm.getMapNPCs(map), { x: x + 2, y }), `${map}: herrería`);
}

// Mismas recetas que el web (si está clonado al lado)
const webSkills = new URL('../../../../repo/js/systems/Skills.js', import.meta.url);
if (fs.existsSync(webSkills)) {
  const src = fs.readFileSync(webSkills, 'utf8');
  const block = src.slice(src.indexOf('BLACKSMITH: {'), src.indexOf('CARPENTER: {'));
  const web = [...block.matchAll(/\{ result: '(\w+)', materials: \[(.*?)\], minLevel: (\d+)/g)].map(m => ({
    result: m[1],
    materials: [...m[2].matchAll(/itemType: '(\w+)', quantity: (\d+)/g)].map(x => ({ itemId: x[1], quantity: Number(x[2]) })),
    minLevel: Number(m[3])
  }));
  assert.deepStrictEqual(SMITH_RECIPES, web, 'recetas de herrería iguales en web y servidor');
}
console.log('✅ testSmithing OK');
