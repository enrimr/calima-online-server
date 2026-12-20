/**
 * Tests de estados alterados (parálisis y veneno) gestionados por el servidor.
 * Ejecutar: node src/tests/testStatusEffects.js
 */
import assert from 'assert';
import { StatusEffects } from '../systems/StatusEffects.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emitted = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };

const npcInstance = { state: { isAlive: true, hp: 100 }, position: { map: 'forest', x: 5, y: 5 } };
const damaged = [];
const npcManager = {
  activeNPCs: new Map([['npc1', { instance: npcInstance, npcType: { name: 'Lobo' } }]]),
  async damageNPC(id, sid, name, dmg) {
    damaged.push(dmg);
    npcInstance.state.hp -= dmg;
    return { success: true, died: false };
  }
};
const connectedPlayers = new Map([['s1', { username: 'Ana', hp: 50, map: 'forest', position: { x: 6, y: 5 } }]]);
const se = new StatusEffects({ io, npcManager, connectedPlayers });

// Intervalos cortos para el test
const POISON = { effect: 'poisoned', min: 3, max: 5, ticks: 3, interval: 20, range: 6 };

// Parálisis
let r = await se.castOnNPC('s1', 'npc1', 'PARALYZE');
assert.ok(r.success, 'paralizar funciona');
assert.ok(se.isNPCParalyzed('npc1'), 'el NPC queda paralizado');
assert.ok(emitted.some((e) => e.ev === 'npc_status_changed' && e.room === 'forest' && e.data.active), 'avisa al mapa');
npcManager.activeNPCs.get('npc1').paralyzedUntil = Date.now() - 1;
assert.ok(!se.isNPCParalyzed('npc1'), 'la parálisis caduca');

// Fuera de alcance
connectedPlayers.get('s1').position = { x: 50, y: 50 };
r = await se.castOnNPC('s1', 'npc1', 'PARALYZE');
assert.ok(!r.success, 'fuera de alcance no paraliza');
connectedPlayers.get('s1').position = { x: 6, y: 5 };

// Veneno sobre NPC: el servidor aplica el daño por ticks
se.poisonNPC('npc1', 's1', 'Ana', POISON);
await sleep(100);
assert.strictEqual(damaged.length, 3, 'el veneno hace 3 ticks de daño');
assert.ok(damaged.every((d) => d >= 3 && d <= 5), 'daño del veneno entre 3 y 5');

// Veneno sobre jugador desde un NPC con canPoison
const spider = { name: 'Araña', abilities: { canPoison: true, poisonDamage: 4 } };
assert.ok(!se.maybePoisonFromNPC('s1', { name: 'Lobo', abilities: { canPoison: false } }, 0), 'un NPC sin veneno no envenena');
assert.ok(se.maybePoisonFromNPC('s1', spider, 0), 'la araña envenena');
assert.ok(se.isPlayerPoisoned('s1'));
assert.ok(emitted.some((e) => e.room === 's1' && e.ev === 'player_status_changed' && e.data.active), 'avisa al jugador');
assert.ok(emitted.some((e) => e.room === 'forest' && e.ev === 'player_status_broadcast' && e.data.socketId === 's1' && e.data.active), 'avisa a todo el mapa del envenenamiento');
se._tickPlayer('s1');
assert.strictEqual(connectedPlayers.get('s1').hp, 46, 'el veneno resta vida en el servidor');
assert.ok(emitted.some((e) => e.ev === 'player_poison_tick' && e.data.hp === 46), 'envía el tick al jugador');

// Antídoto
assert.ok(se.curePlayer('s1', 'poisoned'), 'el antídoto cura');
assert.ok(!se.isPlayerPoisoned('s1'));
assert.ok(emitted.some((e) => e.ev === 'player_status_changed' && e.data.active === false), 'avisa de la cura');
assert.ok(emitted.some((e) => e.room === 'forest' && e.ev === 'player_status_broadcast' && e.data.socketId === 's1' && e.data.active === false), 'avisa a todo el mapa de la cura');
assert.ok(!se.curePlayer('s1'), 'curar sin veneno no hace nada');

console.log('✅ testStatusEffects: todos los tests pasan');
process.exit(0);
