// Estado "trabajando" que se reenvía a otros jugadores
// Ejecutar: node src/tests/testWorkState.js
import assert from 'assert';
import { sanitizeWorkState } from '../systems/WorkState.js';

assert.deepStrictEqual(sanitizeWorkState({ active: true, tool: 'AXE', resource: 'tree', dirX: -1, dirY: 0 }),
  { tool: 'AXE', resource: 'tree', dirX: -1, dirY: 0 });
assert.strictEqual(sanitizeWorkState({ active: false, tool: 'AXE' }), null);
assert.strictEqual(sanitizeWorkState(null), null);
assert.strictEqual(sanitizeWorkState({ tool: 'SWORD' }), null, 'solo herramientas de profesión');
const w = sanitizeWorkState({ tool: 'FISHING_ROD', resource: '<script>', dirX: 50, dirY: -9 });
assert.deepStrictEqual(w, { tool: 'FISHING_ROD', resource: null, dirX: 1, dirY: -1 });
assert.strictEqual(sanitizeWorkState({ tool: 'CARPENTER_SAW', dirX: 0 }).dirX, 1);
console.log('✅ testWorkState OK');
