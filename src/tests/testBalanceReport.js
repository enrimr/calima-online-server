/**
 * Informe de equilibrio del admin (systems/BalanceReport.js, GET /api/admin/balance).
 * Ejecutar: node src/tests/testBalanceReport.js
 */
import assert from 'assert';
import fs from 'fs';
import { MONSTER_BALANCE, playerMeleeDamage } from '../config/balance.js';
import { buildBalanceReport, MONSTER_NAMES, LOADOUTS, verdict, TARGETS } from '../systems/BalanceReport.js';
import { getBalance } from '../controllers/balanceController.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`✅ ${name}`); };

const r = buildBalanceReport({ n: 40, levels: [1, 10, 30], classLevel: 10 });

test('todos los monstruos tienen nombre y aparecen en el informe', () => {
  for (const id of Object.keys(MONSTER_BALANCE)) assert(MONSTER_NAMES[id], `sin nombre: ${id}`);
  assert.strictEqual(r.monsters.length, Object.keys(MONSTER_BALANCE).length);
});

test('matriz completa: monstruo x arma/hechizo x nivel', () => {
  assert(LOADOUTS.some(l => l.kind === 'spell') && LOADOUTS.some(l => l.kind === 'ranged') && LOADOUTS.some(l => l.kind === 'melee'));
  for (const m of r.monsters) for (const lo of LOADOUTS) {
    const cells = r.matrix[m.id][lo.id];
    assert.deepStrictEqual(cells.map(c => c.level), [1, 10, 30]);
    for (const c of cells) assert(c.hits > 0 && c.win >= 0 && c.win <= 100 && c.loss >= 0, `${m.id}/${lo.id}`);
  }
  // Mejor arma -> menos golpes; más nivel -> menos golpes
  const goblin = r.matrix[1];
  assert(goblin.SWORD_IRON[0].hits <= goblin.fists[0].hits);
  assert(goblin.SWORD[2].hits <= goblin.SWORD[0].hits);
  assert.strictEqual(r.classes.length, 13);
});

test('veredictos', () => {
  assert.strictEqual(verdict({ hits: 3, hpLossPct: 20, winRate: 1 }), 'easy');
  assert.strictEqual(verdict({ hits: 6, hpLossPct: 25, winRate: 1 }), 'ok');
  assert.strictEqual(verdict({ hits: 6, hpLossPct: 25, winRate: 0.9 }), 'hard');
  assert.strictEqual(verdict({ hits: 20, hpLossPct: 25, winRate: 1 }), 'slow');
});

test('inicio de partida: ningún monstruo normal cae en menos de 4 golpes a su nivel con Espada', () => {
  for (const m of r.atDesign) {
    if (m.boss || m.hardZone) continue;
    assert(m.sword.hits >= TARGETS.minHits, `${m.name}: ${m.sword.hits} golpes`);
    assert.notStrictEqual(m.sword.verdict, 'hard', m.name);
  }
  // Daño a nivel 1 con Espada: 7-13 + 2 + 5
  assert.strictEqual(playerMeleeDamage(1, 'SWORD', () => 0), 14);
  assert.strictEqual(playerMeleeDamage(1, 'SWORD', () => 0.999), 20);
});

test('endpoint: solo admin/moderador', () => {
  const res = () => { const o = { code: 200 }; o.status = c => { o.code = c; return o; }; o.json = b => { o.body = b; return o; }; return o; };
  const denied = getBalance({ user: { role: 'player' }, query: {} }, res());
  assert.strictEqual(denied.code, 403);
  const ok = res();
  getBalance({ user: { role: 'admin' }, query: {} }, ok);
  assert.strictEqual(ok.code, 200);
  assert(ok.body.success && ok.body.report.atDesign.length > 0);
  const routes = fs.readFileSync(new URL('../routes/adminRoutes.js', import.meta.url), 'utf8');
  assert(/router\.get\('\/balance', getBalance\)/.test(routes));
});

console.log(`\n${passed} tests OK`);
