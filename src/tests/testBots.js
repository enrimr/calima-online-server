/**
 * Bots del multijugador en el servidor: alta, edición (vida, nivel, equipo), resucitar,
 * cargar en un mapa, retirar, daño y movimiento; y eventos emitidos a los clientes.
 * Ejecutar: node src/tests/testBots.js
 */
import assert from 'assert';
import { BotManager, isBotSocketId, sanitizeBotPatch } from '../systems/BotManager.js';

const events = [];
const io = { to: (room) => ({ emit: (ev, data) => events.push({ room, ev, data }) }) };
const db = new Map(); let seq = 0;
const store = {
  find: async () => [...db.values()],
  create: async (d) => { const doc = { ...d, _id: `id${++seq}` }; db.set(doc._id, doc); return doc; },
  update: async (id, d) => db.set(id, { ...d, _id: id }),
  remove: async (id) => db.delete(id)
};
const walk = (map, x, y) => x >= 0 && y >= 0 && x < 20 && y < 20 && !(x === 5 && y === 5);
const mapManager = {
  maps: new Map([['newbie_city', {}], ['forest', {}]]),
  isWalkable: walk,
  findRandomWalkablePosition: () => ({ x: 3, y: 3 })
};
const bm = new BotManager({ io, store, mapManager, rng: () => 0.9 });

// Alta
let r = await bm.create({ name: 'Rodrigo', level: 7, maxHp: 120, map: 'newbie_city', x: 10, y: 10, equipment: { weapon: 'espada' } });
assert.ok(r.bot, r.error);
const id = r.bot.id;
assert.strictEqual(r.bot.hp, 120);
assert.ok(isBotSocketId(r.bot.socketId));
assert.strictEqual(events.at(-1).ev, 'player_joined');
assert.strictEqual(events.at(-1).data.isBot, true);
assert.strictEqual(db.size, 1);
assert.deepStrictEqual(bm.playersInMap('newbie_city').map(p => p.username), ['Rodrigo']);
assert.strictEqual(bm.playersInMap('forest').length, 0);
assert.ok((await bm.create({ name: 'X', map: 'nope' })).error, 'mapa desconocido');
// Posición bloqueada → busca una caminable
assert.deepStrictEqual([(await bm.create({ name: 'Y', x: 5, y: 5 })).bot.x, bm.list().at(-1).y], [3, 3]);
await bm.remove(bm.list().at(-1).id);

// Validación
assert.ok(sanitizeBotPatch({ name: '  ' }).error);
assert.ok(sanitizeBotPatch({ race: 'elfo' }).error);
assert.strictEqual(sanitizeBotPatch({ hp: 999 }, { maxHp: 50 }).patch.hp, 50);
assert.strictEqual(sanitizeBotPatch({ level: 500 }).patch.level, 100);

// Edición: vida, nivel y equipo
r = await bm.update(id, { hp: 30, level: 9, equipment: { shield: 'escudo', weapon: '' } });
assert.deepStrictEqual([r.bot.hp, r.bot.level, r.bot.equipment.shield, r.bot.equipment.weapon], [30, 9, 'escudo', null]);
assert.strictEqual(db.get(id).level, 9, 'persistido');
assert.strictEqual(events.at(-1).ev, 'player_joined', 'refresca la entidad en los clientes');
assert.strictEqual((await bm.update('nada', { hp: 1 })).status, 404);

// Daño y muerte
let hit = bm.applyDamage('bot:' + id, 10);
assert.deepStrictEqual([hit.bot.hp, hit.died], [20, false]);
hit = bm.applyDamage(id, 50);
assert.strictEqual(hit.died, true);
assert.strictEqual(events.at(-1).ev, 'player_state_changed');
assert.strictEqual(events.at(-1).data.isGhost, true);
assert.strictEqual(bm.applyDamage(id, 5), null, 'no se ataca a un fantasma');

// Resucitar
r = await bm.resurrect(id);
assert.deepStrictEqual([r.bot.hp, r.bot.isAlive], [120, true]);
assert.strictEqual(events.at(-1).data.reason, 'resurrect');

// Cargar en otro mapa
events.length = 0;
r = await bm.teleport(id, 'forest', 8, 9);
assert.deepStrictEqual([r.bot.map, r.bot.x, r.bot.y], ['forest', 8, 9]);
assert.deepStrictEqual(events.map(e => `${e.room}:${e.ev}`), ['newbie_city:player_left', 'forest:player_joined']);
assert.ok((await bm.teleport(id, 'nope')).error);

// Retirar del mapa (inactivo) y volver a meterlo
events.length = 0;
await bm.update(id, { active: false });
assert.strictEqual(bm.playersInMap('forest').length, 0);
assert.strictEqual(events.at(-1).ev, 'player_left');
assert.strictEqual(bm.tick(), 0, 'inactivo no se mueve');
await bm.update(id, { active: true });
assert.strictEqual(bm.playersInMap('forest').length, 1);

// Movimiento
events.length = 0;
assert.strictEqual(bm.tick(), 1);
assert.strictEqual(events[0].ev, 'player_moved');
await bm.update(id, { behavior: 'idle' });
assert.strictEqual(bm.tick(), 0);

// Recarga desde la BD
const bm2 = new BotManager({ store, mapManager });
assert.strictEqual(await bm2.load(), 1);
assert.strictEqual(bm2.get(id).map, 'forest');

// Borrado
await bm.remove(id);
assert.strictEqual(db.size, 0);
assert.strictEqual(bm.list().length, 0);

console.log('✅ testBots OK');
