/**
 * Tests de la validación de la vida reportada por los clientes.
 * Ejecutar: node src/tests/testHealth.js
 */
import assert from 'assert';
import { validateReportedHp, validateReportedMaxHp } from '../systems/HealthValidator.js';

let now = 0;
const p = { hp: 100 };
assert.strictEqual(validateReportedHp(p, 80, 100, now), 80, 'bajar la vida se acepta');
p.hp = 80;
assert.strictEqual(validateReportedHp(p, 500, 100, now), 100, 'nunca por encima de maxHp');
p.hp = 100;
assert.strictEqual(validateReportedHp(p, -5, 100, now), 0, 'nunca negativa');
assert.strictEqual(validateReportedHp(p, 'abc', 100, now), 100, 'valor no numérico: se queda la del servidor');

// El servidor hizo daño (guardia): el cliente intenta ignorarlo
const q = { hp: 10 };
assert.strictEqual(validateReportedHp(q, 100, 100, now), 100, 'curación completa permitida (presupuesto lleno)');
q.hp = 10;
assert.strictEqual(validateReportedHp(q, 100, 100, now), 20, 'solo le queda el presupuesto sobrante (10)');
q.hp = 10;
assert.strictEqual(validateReportedHp(q, 100, 100, now), 10, 'sin presupuesto no puede curarse otra vez');
now += 2000;
assert.strictEqual(validateReportedHp(q, 100, 100, now), 30, 'el presupuesto se recarga (10%/s)');
q.hp = 30; now += 20000;
assert.strictEqual(validateReportedHp(q, 100, 100, now), 100, 'tras recargar, curación completa');

// maxHp
assert.strictEqual(validateReportedMaxHp(100, 1, 9999, 1), 100, 'no sube sin subir de nivel');
assert.strictEqual(validateReportedMaxHp(100, 1, 120, 2), 120, 'sube al subir de nivel');
assert.strictEqual(validateReportedMaxHp(100, 1, 9999, 2), 150, 'con un límite por nivel');
assert.strictEqual(validateReportedMaxHp(100, 1, 90, 1), 90, 'bajar se acepta');
console.log('✅ testHealth: OK');
