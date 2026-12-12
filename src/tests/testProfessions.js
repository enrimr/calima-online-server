// node src/tests/testProfessions.js — guardado de skills y Domador
import assert from 'assert';
import { mergeReportedSkills, isTameable, tameChance } from '../systems/Professions.js';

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

console.log('✅ testProfessions OK');
