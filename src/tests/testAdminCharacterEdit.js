// node src/tests/testAdminCharacterEdit.js — edición de inventario y hechizos desde el admin
import assert from 'assert';
import { sanitizeInventory, sanitizeSpells, MAX_INVENTORY_SLOTS } from '../systems/AdminCharacterEdit.js';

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
assert.deepStrictEqual(r.value.map(i => i.slot), Array.from({ length: 20 }, (_, i) => i + 1));

// Hechizos: claves o {spellId}, sin duplicados, slots consecutivos
r = sanitizeSpells(['MAGIC_ARROW', { spellId: 'FIREBALL', slot: 7 }, 'MAGIC_ARROW']);
assert.deepStrictEqual(r, { ok: true, value: [{ spellId: 'MAGIC_ARROW', slot: 1 }, { spellId: 'FIREBALL', slot: 2 }] });
assert.deepStrictEqual(sanitizeSpells([]), { ok: true, value: [] });
assert.strictEqual(sanitizeSpells([{ spellId: '' }]).ok, false);
assert.strictEqual(sanitizeSpells(Array.from({ length: 11 }, (_, i) => 'S' + i)).ok, false);

console.log('✅ testAdminCharacterEdit OK');
