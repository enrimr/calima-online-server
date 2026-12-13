/**
 * Movimiento e IA de todos los NPCs comparten un único temporizador (_tick):
 * cada NPC solo guarda cuándo le toca, no un setInterval propio.
 * Ejecutar: node src/tests/testNPCTicker.js
 */
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';

const io = { to: () => ({ emit: () => {} }) };
const mgr = new NPCManager(io);
clearInterval(mgr._flushTimer);

const calls = { move: [], ai: [] };
mgr.moveNPC = async id => { calls.move.push(id); };
mgr.updateNPCAI = async id => { calls.ai.push(id); };
const flush = () => new Promise(r => setImmediate(r));

const t0 = Date.now(); // antes de agendar: nextAt >= t0 + intervalo
for (let i = 0; i < 50; i++) {
  mgr.activeNPCs.set(`npc${i}`, { npcType: { behavior: { movementSpeed: i % 2 ? 3000 : 0 } } });
  mgr.startNPCMovement(`npc${i}`);
}
mgr.startNPCAI('npc0');

const tick = mgr._tickTimer;
assert.ok(tick, 'hay un temporizador común');
mgr.startNPCAI('npc1');
assert.strictEqual(mgr._tickTimer, tick, 'no se crea un temporizador por NPC');
clearInterval(tick); // en el test lo movemos a mano

mgr._tick(t0 + 999); await flush();
assert.strictEqual(calls.move.length, 0);
assert.strictEqual(calls.ai.length, 0, 'la IA aún no toca');
mgr._tick(t0 + 1500); await flush();
assert.deepStrictEqual(calls.ai.sort(), ['npc0', 'npc1']);
mgr._tick(t0 + 2500); await flush();
assert.strictEqual(calls.move.length, 25, 'los de 2000 ms (movementSpeed 0 => 2000) se mueven');
mgr._tick(t0 + 3500); await flush();
assert.strictEqual(calls.move.length, 50, 'los de 3000 ms se mueven después');

// Una tarea lenta no se solapa consigo misma
let release; let running = 0;
mgr.updateNPCAI = () => { running++; return new Promise(r => { release = r; }); };
mgr._tick(t0 + 6000); mgr._tick(t0 + 9000); await flush();
assert.strictEqual(running, 2, 'una vez por NPC (npc0 y npc1), sin solapar');
release();

// Parar un NPC lo saca de la agenda; NPCs que ya no existen se descartan solos
mgr.stopNPCTimers('npc0');
assert.ok(!mgr.movementTimers.has('npc0') && !mgr.combatTimers.has('npc0'));
mgr.activeNPCs.delete('npc2');
mgr._tick(t0 + 20000); await flush();
assert.ok(!mgr.movementTimers.has('npc2'));

// Un error en un NPC no frena al resto
mgr.moveNPC = async id => { if (id === 'npc3') throw new Error('boom'); calls.move.push(id); };
const before = calls.move.length;
const err = console.error; console.error = () => {};
mgr._tick(t0 + 40000); await flush();
console.error = err;
assert.strictEqual(calls.move.length - before, 47);

// Sin NPCs agendados el temporizador común se apaga
mgr._tickTimer = setInterval(() => {}, 1000);
mgr.movementTimers.clear(); mgr.combatTimers.clear();
mgr._tick();
assert.strictEqual(mgr._tickTimer, null);

console.log('✅ testNPCTicker OK');
process.exit(0);
