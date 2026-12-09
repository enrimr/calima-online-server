/**
 * Daño a NPCs con guardados concurrentes (bug: NPC muerto que seguía visible).
 * Mongoose lanza ParallelSaveError si se llama a save() sobre el mismo documento
 * mientras otro save() está en marcha; antes eso cortaba damageNPC sin avisar
 * a los clientes ni programar el respawn.
 * Ejecutar: node src/tests/testNPCDamage.js
 */
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';

const emitted = [];
const io = { to: () => ({ emit: (ev, data) => emitted.push({ ev, data }) }) };

function fakeInstance() {
  let saving = false;
  let saves = 0;
  return {
    instanceId: 'wolf_1',
    position: { map: 'field', x: 5, y: 5 },
    state: { hp: 30, maxHp: 100, isAlive: true, isInCombat: false },
    target: { type: 'none', id: null },
    damageDealt: [],
    get saves() { return saves; },
    async save() {
      if (saving) {
        const err = new Error("Can't save() the same doc multiple times in parallel");
        err.name = 'ParallelSaveError';
        throw err;
      }
      saving = true;
      await new Promise(r => setTimeout(r, 20));
      saving = false;
      saves++;
    },
    calculateRewards: () => ({ distribution: [] })
  };
}

const mgr = new NPCManager(io);
mgr.getPlayer = () => null;
const instance = fakeInstance();
const npcType = {
  name: 'Lobo',
  behavior: { hostile: true },
  rewards: { experience: 10, gold: 5, items: [] },
  spawnConfig: { respawnTime: 1000 }
};
mgr.activeNPCs.set('wolf_1', { instance, npcType });

// Guardado del movimiento/IA en marcha (fire-and-forget) justo antes del golpe final
const aiSave = mgr.persist(instance);
const res = await mgr.damageNPC('wolf_1', 'sock1', 'Ana', 50);
await aiSave;

assert.strictEqual(res.success, true, 'el golpe final no falla por el guardado en paralelo');
assert.strictEqual(res.died, true);
assert.strictEqual(instance.state.isAlive, false);
assert.strictEqual(instance.respawnScheduled, true, 'programa el respawn');
assert.strictEqual(instance.saves, 2, 'ambos guardados se completan, uno detrás de otro');
assert(emitted.some(e => e.ev === 'npc_hp_changed' && e.data.hp === 0), 'avisa del HP 0');
assert(emitted.some(e => e.ev === 'npc_died' && e.data.instanceId === 'wolf_1'), 'avisa de la muerte');

// Si repartir recompensas falla, el NPC desaparece igualmente
emitted.length = 0;
const inst2 = fakeInstance();
inst2.instanceId = 'wolf_2';
inst2.calculateRewards = () => { throw new Error('boom'); };
mgr.activeNPCs.set('wolf_2', { instance: inst2, npcType });
const res2 = await mgr.damageNPC('wolf_2', 'sock1', 'Ana', 999);
assert.strictEqual(res2.died, true);
assert(emitted.some(e => e.ev === 'npc_died' && e.data.instanceId === 'wolf_2'), 'npc_died aunque fallen las recompensas');

console.log('✅ testNPCDamage OK');
process.exit(0);
