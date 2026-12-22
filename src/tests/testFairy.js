// node src/tests/testFairy.js — hada de los novatos: solo hasta nivel 7, cura, ataca y recoge (montones del servidor)
import assert from 'assert';
import {
  FairySystem, hasFairy, fairyDamage, fairyHealAmount, chooseFairyTarget,
  FAIRY_MAX_LEVEL, FAIRY_HEAL, FAIRY_ATTACK, FAIRY_PICKUP_RANGE, FAIRY_ACTION_GAP_MS
} from '../systems/FairySystem.js';
import { pickupSmelted } from '../systems/Smithing.js';

// Desaparece al pasar de nivel 7 (también al entrar con nivel ≥ 8)
assert.strictEqual(FAIRY_MAX_LEVEL, 7);
for (let l = 1; l <= 7; l++) assert.ok(hasFairy({ level: l, hp: 10 }), `nivel ${l} tiene hada`);
for (const l of [8, 9, 30]) assert.ok(!hasFairy({ level: l, hp: 10 }), `nivel ${l} no tiene hada`);
assert.ok(!hasFairy({ level: 3, isGhost: true }), 'los fantasmas no');
assert.ok(!hasFairy(null));

// Valores moderados
for (let l = 1; l <= 7; l++) assert.ok(fairyDamage(l) >= 3 && fairyDamage(l) <= 6);
assert.strictEqual(fairyHealAmount({ hp: 90, maxHp: 100 }), 0, 'con vida alta no cura');
assert.strictEqual(fairyHealAmount({ hp: 20, maxHp: 100 }), 20);
assert.strictEqual(fairyHealAmount({ hp: 3, maxHp: 12 }), 9, 'no pasa del máximo');
assert.strictEqual(fairyHealAmount({ hp: 0, maxHp: 100 }), 0, 'muerto no');

// Mundo de prueba
const npc = (id, x, y, extra = {}) => [id, {
  npcType: { name: id, behavior: { hostile: !!extra.hostile } },
  isPet: !!extra.isPet,
  instance: { position: { x, y, map: 'field' }, state: { isAlive: true, hp: 30 }, target: extra.target || { type: 'none', id: null } }
}];
const activeNPCs = new Map([
  npc('lejos', 30, 30, { target: { type: 'player', id: 's1' } }),
  npc('mercader', 11, 10),
  npc('mascota', 10, 11, { isPet: true, hostile: true }),
  npc('lobo', 13, 10, { target: { type: 'player', id: 's1' } }),
]);
const player = { username: 'Ana', level: 3, hp: 100, maxHp: 100, map: 'field', position: { x: 10, y: 10 } };

// Objetivo: el que pelea con el jugador (cerca), no mercaderes, mascotas ni lejanos
assert.strictEqual(chooseFairyTarget('s1', player, activeNPCs), 'lobo');
activeNPCs.get('lobo').instance.target = { type: 'none' };
assert.strictEqual(chooseFairyTarget('s1', player, activeNPCs), null, 'sin combate ni hostiles cerca no ataca');
assert.strictEqual(chooseFairyTarget('s1', { ...player, lastAttackedNpc: { instanceId: 'lobo', at: Date.now() } }, activeNPCs), 'lobo',
  'ataca a lo que ataca el jugador');
activeNPCs.set(...npc('rata', 11, 11, { hostile: true }));
assert.strictEqual(chooseFairyTarget('s1', player, activeNPCs), 'rata', 'hostil pegado al jugador');
activeNPCs.delete('rata');
activeNPCs.get('lobo').instance.target = { type: 'player', id: 's1' };

// Sistema con reloj falso
let now = 100000;
const emitted = [], hits = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
const npcManager = { activeNPCs, damageNPC: async (...a) => { hits.push(a); return { success: true }; } };
const players = new Map([['s1', player]]);
const fairies = new FairySystem({ io, npcManager, connectedPlayers: players, now: () => now });

// Ataca al lobo con daño de hada, en nombre del jugador (la experiencia es suya)
await fairies.tick();
assert.strictEqual(hits.length, 1);
assert.deepStrictEqual(hits[0].slice(0, 4), ['lobo', 's1', 'Hada de Ana', fairyDamage(3)]);
assert.ok(emitted.some(e => e.room === 's1' && e.ev === 'fairy_action' && e.data.type === 'attack' && e.data.instanceId === 'lobo'));

// Enfriamiento: no vuelve a atacar enseguida
now += 1000; await fairies.tick();
assert.strictEqual(hits.length, 1);

// Cura con poca vida (prioridad sobre atacar) y una sola vez por enfriamiento
player.hp = 20;
now += FAIRY_ACTION_GAP_MS; await fairies.tick();
assert.strictEqual(player.hp, 40);
const heal = emitted.find(e => e.ev === 'fairy_action' && e.data.type === 'heal');
assert.deepStrictEqual(heal.data, { type: 'heal', amount: 20, hp: 40, maxHp: 100 });
player.hp = 10;
now += FAIRY_ATTACK.cooldownMs; await fairies.tick();
assert.strictEqual(player.hp, 10, 'la cura tiene enfriamiento');
assert.strictEqual(hits.length, 2, 'mientras tanto vuelve a atacar');
now += FAIRY_HEAL.cooldownMs; await fairies.tick();
assert.strictEqual(player.hp, 30);

// Al subir a nivel 8 el hada se va: ni cura ni ataca
player.level = 8; player.hp = 10;
const before = hits.length;
now += FAIRY_HEAL.cooldownMs; await fairies.tick();
assert.strictEqual(player.hp, 10);
assert.strictEqual(hits.length, before);
assert.ok(!fairies.state.has('s1'));

// Recoger montones del servidor: el hada llega a FAIRY_PICKUP_RANGE casillas, a mano solo 1
const drop = { itemId: 'IRON_INGOT', qty: 2, map: 'field', x: 13, y: 10 };
assert.strictEqual(pickupSmelted({ inventory: [], drop, pos: { x: 10, y: 10 }, map: 'field' }).reason, 'too_far');
const got = pickupSmelted({ inventory: [], drop, pos: { x: 10, y: 10 }, map: 'field', range: FAIRY_PICKUP_RANGE });
assert.ok(got.ok);
assert.strictEqual(got.inventory.reduce((n, i) => n + (i.itemId === 'IRON_INGOT' ? i.quantity : 0), 0), 2);

console.log('✅ testFairy: OK');
