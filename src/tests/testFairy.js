// node src/tests/testFairy.js — hada de los novatos: solo hasta nivel 7, según su rol cura, ataca o protege; todas recogen (montones del servidor)
import assert from 'assert';
import {
  FairySystem, hasFairy, fairyDamage, fairyHealAmount, chooseFairyTarget,
  fairyShield, FAIRY_DEFENSE,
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

// Sistema con reloj falso: s1 tiene hada de ataque y s2 (junto a él) de curación
let now = 100000;
const emitted = [], hits = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
const npcManager = { activeNPCs, damageNPC: async (...a) => { hits.push(a); return { success: true }; } };
player.fairyRole = 'attack';
const healer = { username: 'Bea', level: 2, hp: 100, maxHp: 100, map: 'field', position: { x: 12, y: 10 }, fairyRole: 'heal' };
const players = new Map([['s1', player], ['s2', healer]]);
const fairies = new FairySystem({ io, npcManager, connectedPlayers: players, now: () => now });
activeNPCs.get('mercader').instance.target = { type: 'player', id: 's2' }; // el mercader no es hostil, pero «pelea» con s2
activeNPCs.set(...npc('jabali', 12, 11, { target: { type: 'player', id: 's2' } }));

// Ataque: pica al lobo con daño de hada, en nombre del jugador (la experiencia es suya); la de curación no ataca
await fairies.tick();
assert.strictEqual(hits.length, 1, 'solo ataca el hada de ataque');
assert.deepStrictEqual(hits[0].slice(0, 4), ['lobo', 's1', 'Hada de Ana', fairyDamage(3)]);
assert.ok(emitted.some(e => e.room === 's1' && e.ev === 'fairy_action' && e.data.type === 'attack' && e.data.instanceId === 'lobo'));
assert.ok(!emitted.some(e => e.room === 's2'), 'el hada de curación no hace nada con vida llena');
activeNPCs.delete('jabali');

// Enfriamiento: no vuelve a atacar enseguida
now += 1000; await fairies.tick();
assert.strictEqual(hits.length, 1);

// El hada de ataque no cura aunque tenga poca vida
player.hp = 20;
now += FAIRY_ATTACK.cooldownMs; await fairies.tick();
assert.strictEqual(player.hp, 20, 'el hada de ataque no cura');
assert.strictEqual(hits.length, 2, 'sigue atacando');

// Curación: con poca vida cura, una sola vez por enfriamiento
healer.hp = 20;
now += FAIRY_ACTION_GAP_MS; await fairies.tick();
assert.strictEqual(healer.hp, 40);
const heal = emitted.find(e => e.room === 's2' && e.ev === 'fairy_action' && e.data.type === 'heal');
assert.deepStrictEqual(heal.data, { type: 'heal', amount: 20, hp: 40, maxHp: 100 });
healer.hp = 10;
now += FAIRY_ATTACK.cooldownMs; await fairies.tick();
assert.strictEqual(healer.hp, 10, 'la cura tiene enfriamiento');
now += FAIRY_HEAL.cooldownMs; await fairies.tick();
assert.strictEqual(healer.hp, 30);
assert.ok(!emitted.some(e => e.room === 's2' && e.data.type === 'attack'), 'el hada de curación nunca ataca');

// Al subir a nivel 8 el hada se va: ni cura ni ataca
player.level = 8; player.hp = 10;
const before = hits.length;
now += FAIRY_HEAL.cooldownMs; await fairies.tick();
assert.strictEqual(player.hp, 10);
assert.strictEqual(hits.length, before);
assert.ok(!fairies.state.has('s1'));

// Defensa: quita un 30% de cada golpe de monstruo (mínimo 1), solo con hada de defensa y nivel ≤ 7
const guard = { level: 4, hp: 50, fairyRole: 'defense' };
assert.strictEqual(fairyShield(guard, 10), 7);
assert.strictEqual(fairyShield(guard, 1), 0);
assert.strictEqual(fairyShield(guard, 0), 0);
assert.strictEqual(fairyShield({ ...guard, fairyRole: 'attack' }, 10), 10, 'las otras hadas no protegen');
assert.strictEqual(fairyShield({ ...guard, fairyRole: 'heal' }, 10), 10);
assert.strictEqual(fairyShield({ ...guard, level: 8 }, 10), 10, 'sin hada (nivel 8) no protege');
assert.strictEqual(FAIRY_DEFENSE.ratio, 0.3);
// El hada de defensa ni cura ni ataca
const def = { username: 'Cris', level: 3, hp: 10, maxHp: 100, map: 'field', position: { x: 10, y: 10 }, fairyRole: 'defense' };
const fairies2 = new FairySystem({ io, npcManager, connectedPlayers: new Map([['s3', def]]), now: () => now });
activeNPCs.get('lobo').instance.target = { type: 'player', id: 's3' };
const hitsBefore = hits.length;
now += FAIRY_HEAL.cooldownMs; await fairies2.tick();
assert.strictEqual(def.hp, 10);
assert.strictEqual(hits.length, hitsBefore);
activeNPCs.get('lobo').instance.target = { type: 'player', id: 's1' };

// Recoger montones del servidor: el hada llega a FAIRY_PICKUP_RANGE casillas, a mano solo 1
const drop = { itemId: 'IRON_INGOT', qty: 2, map: 'field', x: 13, y: 10 };
assert.strictEqual(pickupSmelted({ inventory: [], drop, pos: { x: 10, y: 10 }, map: 'field' }).reason, 'too_far');
const got = pickupSmelted({ inventory: [], drop, pos: { x: 10, y: 10 }, map: 'field', range: FAIRY_PICKUP_RANGE });
assert.ok(got.ok);
assert.strictEqual(got.inventory.reduce((n, i) => n + (i.itemId === 'IRON_INGOT' ? i.quantity : 0), 0), 2);

console.log('✅ testFairy: OK');
