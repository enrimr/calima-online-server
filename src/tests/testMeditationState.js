// Estado "meditando" que se reenvía a otros jugadores
// Ejecutar: node src/tests/testMeditationState.js
import assert from 'assert';
import { sanitizeMeditationState } from '../systems/MeditationState.js';

assert.deepStrictEqual(sanitizeMeditationState({ active: true, level: 42 }), { level: 42 });
assert.strictEqual(sanitizeMeditationState({ active: false, level: 42 }), null);
assert.strictEqual(sanitizeMeditationState(null), null);
assert.strictEqual(sanitizeMeditationState({ active: 'yes' }), null, 'active solo si es true');
assert.deepStrictEqual(sanitizeMeditationState({ active: true, level: 500 }), { level: 100 });
assert.deepStrictEqual(sanitizeMeditationState({ active: true, level: -3 }), { level: 0 });
assert.deepStrictEqual(sanitizeMeditationState({ active: true, level: 'abc' }), { level: 0 });
assert.deepStrictEqual(sanitizeMeditationState({ active: true }), { level: 0 });
console.log('✅ testMeditationState OK');
