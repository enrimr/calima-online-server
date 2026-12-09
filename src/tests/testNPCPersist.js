/**
 * NPCManager.persist: los guardados del mismo NPC no se solapan (evita ParallelSaveError,
 * que dejaba NPCs muertos visibles y hacía fallar ataques) y nunca rechazan.
 */
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';

function fakeInstance() {
  let saving = false;
  const inst = {
    saves: 0,
    hp: 10,
    savedHp: null,
    async save() {
      if (saving) { const e = new Error('parallel'); e.name = 'ParallelSaveError'; throw e; }
      saving = true;
      await new Promise(r => setTimeout(r, 5));
      inst.savedHp = inst.hp;
      inst.saves++;
      saving = false;
    }
  };
  return inst;
}

const mgr = Object.create(NPCManager.prototype);
const inst = fakeInstance();
const p1 = mgr.persist(inst);      // movimiento
inst.hp = 0;                       // golpe mortal mientras se guarda
const p2 = mgr.persist(inst);
const p3 = mgr.persist(inst);
await Promise.all([p1, p2, p3]);
assert.strictEqual(inst.savedHp, 0, 'el último estado (muerto) queda guardado');
assert.strictEqual(inst.saves, 2, 'los guardados pendientes se agrupan');

const broken = { async save() { throw new Error('boom'); } };
await mgr.persist(broken); // no debe rechazar
console.log('✅ testNPCPersist OK');
