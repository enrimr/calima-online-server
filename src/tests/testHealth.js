/**
 * Tests de la validación de los stats reportados por los clientes (vida, maná, oro, nivel, muerte).
 * Ejecutar: node src/tests/testHealth.js
 */
import assert from 'assert';
import {
  validateReportedHp, validateReportedMana, validateReportedGold, validateReportedStats, isDead, BUDGETS
} from '../systems/HealthValidator.js';

// ---- Vida ----
let now = 0;
const p = { hp: 100 };
assert.strictEqual(validateReportedHp(p, 80, 100, now), 80, 'bajar la vida se acepta');
p.hp = 80;
assert.strictEqual(validateReportedHp(p, 500, 100, now), 100, 'nunca por encima de maxHp');
p.hp = 100;
assert.strictEqual(validateReportedHp(p, -5, 100, now), 0, 'nunca negativa');
assert.strictEqual(validateReportedHp(p, 'abc', 100, now), 100, 'valor no numérico: se queda la del servidor');

// Presupuesto de curación con maxHp 1000: capacidad 1000, recarga 100/s
const q = { hp: 10 };
assert.strictEqual(validateReportedHp(q, 1000, 1000, now), 1000, 'curación completa permitida (presupuesto lleno)');
q.hp = 10;
assert.strictEqual(validateReportedHp(q, 1000, 1000, now), 20, 'solo le queda el presupuesto sobrante (10)');
q.hp = 20;
assert.strictEqual(validateReportedHp(q, 1000, 1000, now), 20, 'sin presupuesto no puede curarse otra vez');
now += 2000;
assert.strictEqual(validateReportedHp(q, 1000, 1000, now), 220, 'el presupuesto se recarga (10%/s)');

// Pociones rojas seguidas (50 de vida) con poca vida máxima: no se recortan
const r = { hp: 10 };
now = 0;
for (let i = 0; i < 4; i++) {
  const v = validateReportedHp(r, r.hp + 50, 250, now);
  assert.strictEqual(v, r.hp + 50, `ráfaga de pociones: la poción ${i + 1} se acepta`);
  r.hp = v;
}
for (let i = 0; i < 10; i++) {
  r.hp = 10; now += 500; // le pegan y bebe otra cada medio segundo
  assert.strictEqual(validateReportedHp(r, 60, 250, now), 60, `una poción cada 0,5 s se acepta (${i + 1})`);
}
r.hp = 10;
assert.ok(validateReportedHp(r, 250, 250, now) < 250, 'pero no curación infinita instantánea');

// ---- Muerte ----
const ghost = { hp: 0, isGhost: true, isAlive: false };
assert.strictEqual(validateReportedHp(ghost, 100, 100, now), 0, 'un fantasma no revive declarando vida');
const killed = { hp: 0 }; // el servidor (guardia/NPC/veneno) le bajó la vida a 0
assert.ok(isDead(killed));
assert.strictEqual(validateReportedHp(killed, 50, 100, now), 0, 'si el servidor lo mató, no puede curarse');

// ---- Maná ----
const m = {};
assert.strictEqual(validateReportedMana(m, 50, 10, 50, 0), 10, 'gastar maná se acepta');
assert.strictEqual(validateReportedMana(m, 10, 999, 50, 0), 50, 'nunca por encima de maxMana');
const m2 = { budgets: { mana: { amount: 0, at: 0 } } };
assert.strictEqual(validateReportedMana(m2, 0, 500, 500, 0), 0, 'sin presupuesto no se recupera maná');
assert.strictEqual(validateReportedMana(m2, 0, 500, 500, 1000), 60, 'recarga max(10%, 60)/s');

// ---- Oro ----
const g = {};
assert.strictEqual(validateReportedGold(g, 100, 40, 0), 40, 'gastar oro se acepta');
assert.strictEqual(validateReportedGold(g, 40, 1e9, 0), 40 + BUDGETS.gold.capFlat, 'ganar oro tiene tope');
assert.strictEqual(validateReportedGold(g, 5040, 1e9, 0), 5040, 'presupuesto agotado');
assert.strictEqual(validateReportedGold(g, 5040, 1e9, 10000), 5040 + 10 * BUDGETS.gold.refillFlat, 'se recarga con el tiempo');

// ---- Bloque completo (nivel, experiencia y máximos los decide el servidor) ----
const db = { hp: 100, maxHp: 100, mana: 50, maxMana: 50, maxStamina: 100, gold: 100, level: 3, experience: 20 };
const pl = { hp: 100 };
const res = validateReportedStats(pl, db, { hp: 100, maxHp: 9999, level: 50, experience: 1e6, mana: 50, gold: 100, strength: 99 }, 0);
assert.deepStrictEqual(Object.keys(res.stats).sort(), ['gold', 'hp', 'mana'], 'solo vida, maná y oro');
assert.strictEqual(res.corrected, true, 'nivel/maxHp trucados → corrección');
const ok = validateReportedStats({ hp: 100 }, db, { hp: 90, maxHp: 100, level: 3, experience: 20, mana: 40, gold: 90 }, 0);
assert.strictEqual(ok.corrected, false, 'un cliente honrado no recibe correcciones');
assert.deepStrictEqual(ok.stats, { hp: 90, mana: 40, gold: 90 });

console.log('✅ testHealth: OK');
