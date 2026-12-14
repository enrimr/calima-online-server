/**
 * Tests del daño atómico a jugadores (varios golpes a la vez no se pisan).
 * Ejecutar: node src/tests/testPlayerDamage.js
 */
import assert from 'assert';
import { applyPlayerDamage, loadCombatants, DEFENDER_FIELDS } from '../systems/PlayerDamage.js';

// Modelo falso con la semántica de Mongo que usamos: filtro por stats.hp y $inc/$set atómicos,
// y una espera asíncrona antes de cada operación para que los golpes se entrelacen.
function fakeCharacter(hp) {
  const doc = { _id: 'c1', stats: { hp }, state: { isAlive: true } };
  const tick = () => new Promise(r => setTimeout(r, Math.random() * 5));
  const matches = (f) => {
    const c = f['stats.hp'];
    if (!c) return true;
    if ('$gt' in c) return doc.stats.hp > c.$gt;
    if ('$lte' in c) return doc.stats.hp <= c.$lte;
    return true;
  };
  const apply = (u) => {
    if (u.$inc) doc.stats.hp += u.$inc['stats.hp'];
    if (u.$set) { doc.stats.hp = u.$set['stats.hp']; doc.state.isAlive = u.$set['state.isAlive']; }
  };
  return {
    doc,
    findOneAndUpdate(f, u) {
      return { lean: async () => { await tick(); if (!matches(f)) return null; apply(u); return { stats: { hp: doc.stats.hp } }; } };
    },
    async updateOne(f, u) { await tick(); if (matches(f)) apply(u); }
  };
}

// 10 golpes simultáneos de 7 a un jugador con 100 de vida: se aplican todos (100 - 70 = 30)
{
  const C = fakeCharacter(100);
  const results = await Promise.all(Array.from({ length: 10 }, () => applyPlayerDamage(C, 'c1', 7)));
  assert.strictEqual(C.doc.stats.hp, 30, 'no se pierde el daño de ningún golpe');
  assert.ok(results.every(r => r.ok && !r.died));
  assert.deepStrictEqual(results.map(r => r.hp).sort((a, b) => a - b), [30, 37, 44, 51, 58, 65, 72, 79, 86, 93],
    'cada golpe ve la vida que dejó el anterior');
}

// Golpes simultáneos que lo matan: muere una sola vez, vida 0 y el resto se rechaza
{
  const C = fakeCharacter(20);
  const results = await Promise.all(Array.from({ length: 6 }, () => applyPlayerDamage(C, 'c1', 9)));
  assert.strictEqual(C.doc.stats.hp, 0, 'la vida no queda negativa');
  assert.strictEqual(C.doc.state.isAlive, false);
  assert.strictEqual(results.filter(r => r.ok && r.died).length, 1, 'solo un golpe lo mata');
  assert.strictEqual(results.filter(r => r.ok).length, 3, '9+9 lo dejan a 2, el tercero lo mata');
  assert.strictEqual(results.filter(r => !r.ok).length, 3, 'los golpes a un muerto se rechazan');
}

// Muerto de antes: no se le hace daño
{
  const C = fakeCharacter(0);
  const r = await applyPlayerDamage(C, 'c1', 5);
  assert.deepStrictEqual(r, { ok: false, reason: 'dead' });
  assert.strictEqual(C.doc.stats.hp, 0);
}

// Daño no válido: se trata como 0
{
  const C = fakeCharacter(50);
  const r = await applyPlayerDamage(C, 'c1', 'abc');
  assert.strictEqual(r.hp, 50);
}

// Combate PvP: atacante y defensor se leen a la vez, el defensor solo con los campos necesarios
{
  const log = [];
  let inFlight = 0, maxInFlight = 0;
  const read = (id, extra) => new Promise(r => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); setTimeout(() => { inFlight--; r({ _id: id, ...extra }); }, 10); });
  const C = {
    findById(id) {
      log.push(id);
      const p = read(id, { full: true });
      p.select = (f) => ({ lean: () => read(id, { fields: f }) });
      return p;
    }
  };
  const [a, d] = await loadCombatants(C, 'att', 'def');
  assert.deepStrictEqual(log, ['att', 'def']);
  assert.strictEqual(a._id, 'att');
  assert.strictEqual(a.full, true);
  assert.strictEqual(d._id, 'def');
  assert.strictEqual(d.fields, DEFENDER_FIELDS);
  assert.ok(maxInFlight >= 2, 'las dos lecturas deben ir en paralelo');
}

console.log('✅ testPlayerDamage: OK');
