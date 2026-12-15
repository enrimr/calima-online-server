import assert from 'assert';
import { accrueRest, applyRest, restCap, MIN_OFFLINE_MS, REST_PER_HOUR } from '../systems/RestedExp.js';

const HOUR = 3600 * 1000;
const now = Date.parse('2026-12-15T12:00:00Z');

// Reconexión rápida: no acumula
let r = accrueRest({ restExp: 0, lastPlayed: new Date(now - MIN_OFFLINE_MS + 1000), now, expForNext: 1000, level: 5 });
assert.strictEqual(r.gained, 0);

// Sin fecha (personaje nuevo): nada
assert.strictEqual(accrueRest({ restExp: 0, lastPlayed: null, now, expForNext: 1000, level: 1 }).restExp, 0);

// 10 horas fuera → 10 * 2 % de 1000
r = accrueRest({ restExp: 0, lastPlayed: new Date(now - 10 * HOUR), now, expForNext: 1000, level: 5 });
assert.strictEqual(r.restExp, Math.floor(10 * REST_PER_HOUR * 1000));
assert.strictEqual(r.gained, r.restExp);

// Tope: 1,5 niveles
r = accrueRest({ restExp: 100, lastPlayed: new Date(now - 30 * 24 * HOUR), now, expForNext: 1000, level: 5 });
assert.strictEqual(r.restExp, 1500);
assert.strictEqual(r.gained, 1400);
assert.strictEqual(r.cap, restCap(1000, 5));

// Nivel máximo: sin descanso
assert.strictEqual(accrueRest({ restExp: 500, lastPlayed: new Date(now - 48 * HOUR), now, expForNext: 1000, level: 50 }).restExp, 0);

// Aplicar: duplica hasta gastar la bolsa
assert.deepStrictEqual(applyRest(40, 100), { total: 80, bonus: 40, restExp: 60 });
assert.deepStrictEqual(applyRest(40, 15), { total: 55, bonus: 15, restExp: 0 });
assert.deepStrictEqual(applyRest(40, 0), { total: 40, bonus: 0, restExp: 0 });
assert.deepStrictEqual(applyRest(40, undefined), { total: 40, bonus: 0, restExp: 0 });

console.log('✅ testRestedExp OK');
