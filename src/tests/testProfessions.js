// node src/tests/testProfessions.js — guardado de skills y Domador
import assert from 'assert';
import { mergeReportedSkills, isTameable, tameChance, isWildHorse, horseTameSkill, horseTameChance, WILD_HORSE_NPC_TYPE, canClassTameHorse, HORSE_UNTAMABLE_CLASSES } from '../systems/Professions.js';

// Solo claves conocidas, recortadas a 0..100, y nunca bajan
assert.deepStrictEqual(
  mergeReportedSkills({ carpentry: 12, tailoring: 5 }, { carpentry: 3, tailoring: 9, cooking: 140, alchemy: '7', hack: 50, trading: 'x' }),
  { tailoring: 9, cooking: 100, alchemy: 7 }
);
assert.deepStrictEqual(mergeReportedSkills({}, null), {});
assert.deepStrictEqual(mergeReportedSkills({}, [1, 2]), {});
assert.deepStrictEqual(mergeReportedSkills(undefined, { taming: 4, lockpicking: 2 }), { taming: 4, lockpicking: 2 });

// Se doman animales y bestias, no guardias ni dragones
assert.ok(isTameable({ name: 'Caballo', type: 'animal', behavior: { animal: true } }));
assert.ok(isTameable({ name: 'Lobo Sombrío', type: 'monster', behavior: { hostile: true } }));
assert.ok(!isTameable({ name: 'Gran Dragón', type: 'monster', behavior: { hostile: true } }));
assert.ok(!isTameable({ name: 'Guardia', type: 'guard', behavior: {} }));
assert.ok(!isTameable(null));

// La probabilidad sube con la skill y baja con el nivel de la criatura
assert.ok(tameChance(50, 3) > tameChance(10, 3));
assert.ok(tameChance(10, 10) < tameChance(10, 2));
assert.strictEqual(tameChance(100, 1), 0.95);
assert.strictEqual(tameChance(0, 50), 0.05);

// Caballos salvajes: se doman para el inventario; la Domar mínima depende de clase y raza
assert.ok(isWildHorse({ npcTypeId: WILD_HORSE_NPC_TYPE, name: 'Caballo' }));
assert.ok(isWildHorse({ name: 'Caballo' }));
assert.ok(!isWildHorse({ npcTypeId: 29, name: 'Vaca' }));
assert.ok(!isWildHorse(null));
assert.strictEqual(horseTameSkill('guerrero', 1), 30);
assert.strictEqual(horseTameSkill('warrior', 1), 30); // alias en inglés
assert.strictEqual(horseTameSkill('druida', 1), 15);
assert.ok(horseTameSkill('cazador', 1) < horseTameSkill('guerrero', 1));
assert.ok(horseTameSkill('ladron', 1) > horseTameSkill('guerrero', 1));
// Raza: criatura necesita menos, enano más
assert.ok(horseTameSkill('guerrero', 3) < horseTameSkill('guerrero', 1));
assert.ok(horseTameSkill('guerrero', 2) > horseTameSkill('guerrero', 1));
assert.strictEqual(horseTameSkill('guerrero', undefined), 30);
assert.strictEqual(HORSE_UNTAMABLE_CLASSES.length, 4);
for (const c of ['pirata', 'trampantojo', 'ladron', 'bandido', 'pirate', 'shapeshifter', 'THIEF']) assert.ok(!canClassTameHorse(c), c);
for (const c of ['guerrero', 'druida', 'cazador', 'mago', 'asesino', 'clerigo', 'mage', 'assassin', 'warrior']) assert.ok(canClassTameHorse(c), c);
assert.strictEqual(horseTameChance(29, 30), 0);
assert.strictEqual(horseTameChance(30, 30), 0.3);
assert.ok(horseTameChance(50, 30) > horseTameChance(40, 30));
assert.strictEqual(horseTameChance(100, 15), 0.9);

console.log('✅ testProfessions OK');
