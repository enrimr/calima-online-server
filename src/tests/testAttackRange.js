// node src/tests/testAttackRange.js — el rango de ataque se mide desde la posición del servidor
import assert from 'assert';
import { readFileSync } from 'fs';
import { outOfAttackRange, ATTACK_RANGE } from '../systems/AttackRange.js';
import { readServerSource } from './serverSource.js';

const a = { x: 10, y: 10, map: 'm1' };
assert.equal(outOfAttackRange(a, { x: 11, y: 11 }, 'melee'), false, 'diagonal a melé');
assert.equal(outOfAttackRange(a, { x: 12, y: 10 }, 'melee'), true, 'dos casillas a melé: fuera');
assert.equal(outOfAttackRange(a, { x: 12, y: 10 }, 'melee', 1), false, 'con margen de una casilla');
assert.equal(outOfAttackRange(a, { x: 18, y: 10 }, 'ranged'), false);
assert.equal(outOfAttackRange(a, { x: 19, y: 10 }, 'ranged'), true);
assert.equal(outOfAttackRange(a, { x: 15, y: 10 }, 'magic'), false);
assert.equal(outOfAttackRange(a, { x: 10, y: 11, map: 'm2' }, 'melee'), true, 'otro mapa');
assert.equal(outOfAttackRange(a, { x: 10, y: 11 }, 'lo-que-sea'), false, 'tipo desconocido = melé');
assert.equal(outOfAttackRange(a, { x: 13, y: 10 }, 'lo-que-sea'), true);
assert.equal(outOfAttackRange(null, { x: 1, y: 1 }, 'melee'), true, 'sin posición: fuera');
assert.equal(ATTACK_RANGE.melee, 1.5);

// Los handlers no usan la posición que manda el cliente para medir el rango
const src = readServerSource();
assert.ok(!/position\.x - defender\.position\.x/.test(src), 'PvP no mide desde data.position');
assert.ok(!/const from = position \|\| attacker\.position/.test(src), 'bots no miden desde data.position');
assert.ok((src.match(/outOfAttackRange\(/g) || []).length >= 3, 'PvP, bots y NPCs validan el rango');
console.log('✅ testAttackRange OK');
