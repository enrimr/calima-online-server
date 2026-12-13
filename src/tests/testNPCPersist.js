/**
 * Los cambios no críticos de un NPC (movimiento, objetivo de la IA) se agrupan:
 * muchos persistSoon() seguidos acaban en un único save() en el siguiente volcado.
 * Ejecutar: node src/tests/testNPCPersist.js
 */
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';

const io = { to: () => ({ emit: () => {} }) };
const mgr = new NPCManager(io);
clearInterval(mgr._flushTimer);

function doc() {
  let saves = 0;
  return { get saves() { return saves; }, async save() { saves++; } };
}

const a = doc(), b = doc();
for (let i = 0; i < 20; i++) mgr.persistSoon(a); // 20 pasos de patrulla
mgr.persistSoon(b);
assert.strictEqual(a.saves, 0, 'persistSoon no debe guardar en el momento');
await mgr.flushDirty();
assert.strictEqual(a.saves, 1, '20 pasos -> 1 guardado');
assert.strictEqual(b.saves, 1);
await mgr.flushDirty();
assert.strictEqual(a.saves, 1, 'sin cambios nuevos no se vuelve a guardar');

// Un guardado inmediato (daño) deja el NPC al día: no se repite en el volcado
mgr.persistSoon(a);
await mgr.persist(a);
await mgr.flushDirty();
assert.strictEqual(a.saves, 2);

// Un error de guardado no rompe el volcado del resto
const bad = { async save() { const e = new Error('gone'); e.name = 'DocumentNotFoundError'; throw e; } };
const c = doc();
mgr.persistSoon(bad); mgr.persistSoon(c);
await mgr.flushDirty();
assert.strictEqual(c.saves, 1);

console.log('✅ testNPCPersist OK');
process.exit(0);
