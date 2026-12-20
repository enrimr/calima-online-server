// Trampantojo: clase frágil que se transforma en lobo, árbol o piedra
// Ejecutar: node src/tests/testShapeshift.js
import assert from 'assert';
import { sanitizeShapeshiftState, shapeshiftAfterMove, canShapeshift } from '../systems/ShapeshiftState.js';
import { CLASS_START_STATS, CLASS_LEVEL_MODS, resolveClass, classMaxStats, classDamageTaken } from '../config/classes.js';
import { applyArmor } from '../config/balance.js';
import { startingKit } from '../config/startingKits.js';

// La clase existe y se resuelve desde el alias del cliente
assert.strictEqual(resolveClass('trampantojo'), 'trampantojo');
assert.strictEqual(resolveClass('shapeshifter'), 'trampantojo');
assert.ok(CLASS_LEVEL_MODS.trampantojo);
assert.ok(startingKit('trampantojo').equipment.weapon);

// Debilidad: la menos vida de todas las clases, al nivel 1 y al 30, y más daño recibido
for (const [cls, s] of Object.entries(CLASS_START_STATS)) {
  if (cls === 'trampantojo') continue;
  assert.ok(CLASS_START_STATS.trampantojo.maxHp < s.maxHp, `menos vida que ${cls}`);
  assert.ok(CLASS_START_STATS.trampantojo.constitution < s.constitution, `menos constitución que ${cls}`);
  assert.ok(classMaxStats('trampantojo', 30).maxHp < classMaxStats(cls, 30).maxHp, `menos vida a nivel 30 que ${cls}`);
  assert.strictEqual(classDamageTaken(cls), 1);
}
assert.strictEqual(classDamageTaken('shapeshifter'), 1.25);
assert.strictEqual(applyArmor(20, {}, 'trampantojo'), 25);
assert.strictEqual(applyArmor(20, {}, 'guerrero'), 20);
assert.strictEqual(applyArmor(20, {}), 20, 'sin clase, como antes');

// Transformación
const tramp = { class: 'trampantojo', isAlive: true };
for (const form of ['wolf', 'tree', 'rock']) {
  assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form }, tramp), { form });
}
assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'shapeshifter' }), { form: 'tree' });
assert.strictEqual(sanitizeShapeshiftState({ active: false }, tramp), null, 'vuelve a su forma');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'dragon' }, tramp), null, 'forma no válida');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'guerrero' }), null, 'solo Trampantojos');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'unknown' }), null);
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { ...tramp, isGhost: true }), null, 'fantasma no');
assert.ok(canShapeshift('trampantojo') && !canShapeshift('mago') && !canShapeshift(''));
assert.strictEqual(shapeshiftAfterMove({ form: 'tree' }), null, 'árbol: al moverse vuelve');
assert.strictEqual(shapeshiftAfterMove({ form: 'rock' }), null);
assert.deepStrictEqual(shapeshiftAfterMove({ form: 'wolf' }), { form: 'wolf' }, 'el lobo anda');
assert.strictEqual(shapeshiftAfterMove(null), null);
console.log('✅ testShapeshift OK');
