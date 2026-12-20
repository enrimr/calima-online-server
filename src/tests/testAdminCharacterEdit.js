// node src/tests/testAdminCharacterEdit.js — edición de inventario y hechizos desde el admin
import assert from 'assert';
import { sanitizeInventory, sanitizeSpells, pruneEquipment, sanitizeSkills, SKILL_KEYS, MAX_INVENTORY_SLOTS } from '../systems/AdminCharacterEdit.js';

// Inventario: respeta slots válidos, reasigna repetidos/ausentes, valida cantidades e ids
let r = sanitizeInventory([
  { slot: 3, itemId: 'SWORD', quantity: 1 },
  { slot: 3, itemId: 'POTION_RED', quantity: '5' },
  { itemId: 'WOOD', quantity: 200 }
]);
assert.ok(r.ok);
assert.deepStrictEqual(r.value, [
  { slot: 1, itemId: 'POTION_RED', quantity: 5 },
  { slot: 2, itemId: 'WOOD', quantity: 200 },
  { slot: 3, itemId: 'SWORD', quantity: 1 }
]);
assert.deepStrictEqual(sanitizeInventory([]), { ok: true, value: [] });
assert.strictEqual(sanitizeInventory('x').ok, false);
assert.strictEqual(sanitizeInventory([{ itemId: 'SWORD', quantity: 0 }]).ok, false);
assert.strictEqual(sanitizeInventory([{ itemId: '<script>', quantity: 1 }]).ok, false);
assert.strictEqual(sanitizeInventory(Array.from({ length: MAX_INVENTORY_SLOTS + 1 }, () => ({ itemId: 'WOOD' }))).ok, false);
r = sanitizeInventory(Array.from({ length: MAX_INVENTORY_SLOTS }, () => ({ itemId: 'WOOD' })));
assert.ok(r.ok);
assert.deepStrictEqual(r.value.map(i => i.slot), Array.from({ length: 30 }, (_, i) => i + 1));

// Hechizos: claves o {spellId}, sin duplicados, slots consecutivos
r = sanitizeSpells(['MAGIC_ARROW', { spellId: 'FIREBALL', slot: 7 }, 'MAGIC_ARROW']);
assert.deepStrictEqual(r, { ok: true, value: [{ spellId: 'MAGIC_ARROW', slot: 1 }, { spellId: 'FIREBALL', slot: 2 }] });
assert.deepStrictEqual(sanitizeSpells([]), { ok: true, value: [] });
assert.strictEqual(sanitizeSpells([{ spellId: '' }]).ok, false);
assert.strictEqual(sanitizeSpells(Array.from({ length: 11 }, (_, i) => 'S' + i)).ok, false);

console.log('✅ testAdminCharacterEdit OK');

// Equipamiento: lo que ya no está en el inventario se desequipa
const eq = pruneEquipment(
  { weapon: 'SWORD', shield: 'SHIELD', helmet: null, armor: 'ARMOR_LEATHER' },
  [{ slot: 1, itemId: 'SHIELD', quantity: 1 }, { slot: 2, itemId: 'WOOD', quantity: 3 }]
);
assert.deepStrictEqual(eq.value, { weapon: null, shield: 'SHIELD', helmet: null, armor: null, ring: null, amulet: null });
assert.deepStrictEqual(eq.removed, [{ slot: 'weapon', itemId: 'SWORD' }, { slot: 'armor', itemId: 'ARMOR_LEATHER' }]);
assert.deepStrictEqual(pruneEquipment({ weapon: 'SWORD' }, []).removed, [{ slot: 'weapon', itemId: 'SWORD' }]);
assert.deepStrictEqual(pruneEquipment(undefined, []).removed, []);
console.log('✅ pruneEquipment OK');

// Skills: claves conocidas, enteros 0..100, parcial
assert.deepStrictEqual(sanitizeSkills({ sword: '45', carpentry: 99.7, magic: 0 }), { ok: true, value: { sword: 45, carpentry: 99, magic: 0 } });
assert.deepStrictEqual(sanitizeSkills({}), { ok: true, value: {} });
assert.strictEqual(sanitizeSkills({ sword: 101 }).ok, false);
assert.strictEqual(sanitizeSkills({ sword: -1 }).ok, false);
assert.strictEqual(sanitizeSkills({ sword: 'abc' }).ok, false);
assert.strictEqual(sanitizeSkills({ sword: null }).ok, false);
assert.strictEqual(sanitizeSkills({ __proto__x: 5 }).ok, false);
assert.strictEqual(sanitizeSkills([1, 2]).ok, false);
assert.strictEqual(sanitizeSkills('x').ok, false);
assert.strictEqual(SKILL_KEYS.length, 32);
for (const k of ['navigation', 'tailoring', 'cooking', 'alchemy', 'trading']) assert.ok(SKILL_KEYS.includes(k), `skill ${k}`);
console.log('✅ sanitizeSkills OK');

// Versión de sprite (solo admin): valores conocidos; 'current' y vacío = actual
import { sanitizeSpriteVersion, SPRITE_VERSIONS } from '../config/spriteVersions.js';
import Character from '../models/Character.js';
assert.deepStrictEqual(sanitizeSpriteVersion('v1'), { ok: true, value: 'v1' });
assert.deepStrictEqual(sanitizeSpriteVersion('current'), { ok: true, value: '' });
assert.deepStrictEqual(sanitizeSpriteVersion(null), { ok: true, value: '' });
assert.strictEqual(sanitizeSpriteVersion('v99').ok, false);
assert.strictEqual(sanitizeSpriteVersion('<x>').ok, false);
const sch = Character.schema.path('appearance.spriteVersion');
assert.ok(sch, 'Character.appearance.spriteVersion existe');
assert.deepStrictEqual(sch.enumValues, SPRITE_VERSIONS);
const ch = new Character({ name: 'Tester', user: '507f1f77bcf86cd799439011' });
assert.strictEqual(ch.appearance.spriteVersion, '');
ch.appearance.spriteVersion = 'v2';
assert.ok(!ch.validateSync()?.errors?.['appearance.spriteVersion']);
ch.appearance.spriteVersion = 'v99';
assert.ok(ch.validateSync()?.errors?.['appearance.spriteVersion']);
console.log('✅ spriteVersion OK');
