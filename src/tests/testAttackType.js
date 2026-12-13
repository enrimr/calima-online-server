import assert from 'node:assert/strict';
import { resolveAttackType, isRangedWeapon, outOfAttackRange } from '../systems/AttackRange.js';

// Sin arco, pedir distancia no sirve: cuenta como cuerpo a cuerpo
assert.equal(resolveAttackType({ claimed: 'ranged', weaponId: 'SWORD' }), 'melee');
assert.equal(resolveAttackType({ claimed: 'ranged', weaponId: null }), 'melee');
assert.equal(resolveAttackType({ claimed: 'ranged' }), 'melee');
// Con arco (también con rareza) sí
assert.equal(resolveAttackType({ claimed: 'ranged', weaponId: 'BOW' }), 'ranged');
assert.equal(resolveAttackType({ claimed: 'ranged', weaponId: 'BOW_LONG_ELVEN~rare~str2' }), 'ranged');
assert.ok(isRangedWeapon('BOW_ELVEN') && !isRangedWeapon('AXE') && !isRangedWeapon(''));
// Con arco pero pidiendo cuerpo a cuerpo: cuerpo a cuerpo
assert.equal(resolveAttackType({ claimed: 'melee', weaponId: 'BOW' }), 'melee');
// 'magic' no lo puede pedir el cliente: solo con un hechizo de daño válido
assert.equal(resolveAttackType({ claimed: 'magic', weaponId: 'SWORD' }), 'melee');
assert.equal(resolveAttackType({ claimed: 'melee', weaponId: 'SWORD', isDamageSpell: true }), 'magic');

// Espadachín a 8 casillas: fuera de rango
const a = { x: 10, y: 10 }, far = { x: 18, y: 10 };
assert.equal(outOfAttackRange(a, far, resolveAttackType({ claimed: 'ranged', weaponId: 'SWORD' })), true);
assert.equal(outOfAttackRange(a, far, resolveAttackType({ claimed: 'ranged', weaponId: 'BOW' })), false);

console.log('✅ testAttackType OK');
