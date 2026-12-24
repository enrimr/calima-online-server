// Trampantojo: clase frágil que se transforma en un animal al azar, árbol o piedra
// Ejecutar: node src/tests/testShapeshift.js
import assert from 'assert';
import { sanitizeShapeshiftState, shapeshiftAfterMove, canShapeshift, pickShapeshiftAnimal, SHAPESHIFT_ANIMALS, mapShapeshiftAnimals } from '../systems/ShapeshiftState.js';
import { MONSTER_LOOKS } from '../data/onlineSpawns.js';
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
for (const form of ['tree', 'rock']) {
  assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form }, tramp), { form });
}
// Forma animal: el servidor elige al azar entre los animales del juego (con generador inyectado)
assert.ok(SHAPESHIFT_ANIMALS.length >= 6);
for (const a of ['horse', 'chicken', 'bird', 'worm', 'cow', 'sheep', 'wolf', 'bear']) assert.ok(SHAPESHIFT_ANIMALS.includes(a), a);
const looks = new Set(Object.values(MONSTER_LOOKS));
assert.ok(SHAPESHIFT_ANIMALS.every(a => looks.has(a)), 'solo animales que existen en el juego');
assert.ok(!SHAPESHIFT_ANIMALS.some(a => ['dragon', 'goblin', 'orc', 'skeleton', 'priest'].includes(a)), 'nada de monstruos ni personas');
assert.strictEqual(pickShapeshiftAnimal(() => 0), SHAPESHIFT_ANIMALS[0]);
assert.strictEqual(pickShapeshiftAnimal(() => 0.9999), SHAPESHIFT_ANIMALS.at(-1));
assert.strictEqual(pickShapeshiftAnimal(() => NaN), SHAPESHIFT_ANIMALS[0], 'generador raro: no rompe');
assert.notStrictEqual(pickShapeshiftAnimal(() => 0, SHAPESHIFT_ANIMALS[0]), SHAPESHIFT_ANIMALS[0], 'no repite el anterior');
const seq = [0.05, 0.3, 0.55, 0.8, 0.95];
const got = seq.map(r => sanitizeShapeshiftState({ active: true, form: 'animal' }, tramp, () => r));
assert.ok(got.every(g => g.form === 'animal' && SHAPESHIFT_ANIMALS.includes(g.animal)));
assert.ok(new Set(got.map(g => g.animal)).size >= 4, 'salen animales distintos, no siempre lobo');
// Con Math.random también varía
const many = new Set(Array.from({ length: 200 }, () => pickShapeshiftAnimal()));
assert.ok(many.size > 3 && [...many].every(a => SHAPESHIFT_ANIMALS.includes(a)));
// 'wolf' de clientes antiguos = forma animal; si ya es animal se queda con el suyo
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'wolf' }, tramp, () => 0).form, 'animal');
const asCow = { ...tramp, shapeshift: { form: 'animal', animal: 'cow' } };
assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form: 'animal' }, asCow, () => 0), { form: 'animal', animal: 'cow' });
assert.notStrictEqual(sanitizeShapeshiftState({ active: true, form: 'animal' }, { ...tramp, lastShapeshiftAnimal: 'horse' }, () => 0).animal, 'horse');
assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'shapeshifter' }), { form: 'tree' });
assert.strictEqual(sanitizeShapeshiftState({ active: false }, tramp), null, 'vuelve a su forma');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'dragon' }, tramp), null, 'forma no válida');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'guerrero' }), null, 'solo Trampantojos');
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { class: 'unknown' }), null);
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'tree' }, { ...tramp, isGhost: true }), null, 'fantasma no');
assert.ok(canShapeshift('trampantojo') && !canShapeshift('mago') && !canShapeshift(''));
assert.strictEqual(shapeshiftAfterMove({ form: 'tree' }), null, 'árbol: al moverse vuelve');
assert.strictEqual(shapeshiftAfterMove({ form: 'rock' }), null);
assert.deepStrictEqual(shapeshiftAfterMove({ form: 'animal', animal: 'cow' }), { form: 'animal', animal: 'cow' }, 'el animal anda');
assert.strictEqual(shapeshiftAfterMove(null), null);
// 🗺️ El animal sale de los que viven en el mapa del jugador (para no levantar sospechas)
assert.deepStrictEqual(mapShapeshiftAnimals('fields_west'), ['bird', 'cow', 'sheep'], 'fields_west: vacas, ovejas, pájaros (los slimes/goblins no cuentan)');
assert.deepStrictEqual(mapShapeshiftAnimals('dragon_isle'), ['lion']);
assert.deepStrictEqual(mapShapeshiftAnimals('no_existe'), []);
const inField = { ...tramp, map: 'fields_west' };
for (let i = 0; i < 20; i++) {
  const r = sanitizeShapeshiftState({ active: true, form: 'animal' }, inField, () => i / 20);
  assert.ok(['bird', 'cow', 'sheep'].includes(r.animal), `animal del mapa (${r.animal})`);
}
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'animal' }, { ...tramp, map: 'dragon_isle', lastShapeshiftAnimal: 'lion' }, () => 0.5).animal, 'lion', 'un solo animal en el mapa: repite');
assert.ok(SHAPESHIFT_ANIMALS.includes(sanitizeShapeshiftState({ active: true, form: 'animal' }, { ...tramp, map: 'no_existe' }, () => 0.5).animal), 'mapa sin animales: cualquiera');
// Si cambia de mapa siendo un animal que allí no vive, se le asigna uno del mapa nuevo
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'animal' }, { ...tramp, map: 'dragon_isle', shapeshift: { form: 'animal', animal: 'cow' } }, () => 0).animal, 'lion');
// 🪶 Alas: cualquier clase se convierte en pardela si lleva el objeto; sin él, nada
const knight = { class: 'guerrero', map: 'fields_west' };
assert.deepStrictEqual(sanitizeShapeshiftState({ active: true, form: 'animal', item: 'ALAS' }, knight, () => 0, { hasItem: true }), { form: 'animal', animal: 'pardela', item: 'ALAS' });
assert.strictEqual(sanitizeShapeshiftState({ active: true, form: 'animal', item: 'ALAS' }, knight, () => 0, { hasItem: false }), null, 'sin alas en el inventario');
assert.strictEqual(sanitizeShapeshiftState({ active: true, item: 'ALAS' }, { ...knight, isGhost: true }, () => 0, { hasItem: true }), null, 'fantasma');
assert.ok(!SHAPESHIFT_ANIMALS.includes('pardela'), 'la pardela no sale al azar a los Trampantojos');
console.log('✅ testShapeshift OK');
