// node src/tests/testGroundItems.js — objetos en el suelo compartidos por todo el mapa
import assert from 'assert';
import { GroundItems, publicDrop } from '../systems/GroundItems.js';
import { dropSmelted, pickupSmelted } from '../systems/Smithing.js';
import { readServerSource } from './serverSource.js';

let t = 1000;
const g = new GroundItems({ now: () => t, ttlMs: 500, maxPerMap: 3, maxPerOwner: 2 });

// A tira, B (otro jugador) lo ve en la lista del mapa y lo recoge
const inv = [{ slot: 1, itemId: 'HEALTH_POTION', quantity: 3 }];
const d = dropSmelted({ inventory: inv, itemId: 'HEALTH_POTION', qty: 2, pos: { x: 10, y: 10 }, map: 'm1' });
assert.ok(d.ok);
const { drop } = g.add(d.drop, 'charA');
assert.deepStrictEqual(g.list('m1').map(x => x.dropId), [drop.dropId]);
assert.deepStrictEqual(g.list('m2'), []);
assert.strictEqual(publicDrop(drop).owner, undefined);
const got = g.get(drop.dropId);
const p = pickupSmelted({ inventory: [], drop: got, pos: { x: 11, y: 10 }, map: 'm1' });
assert.ok(p.ok);
assert.deepStrictEqual(p.inventory.map(i => [i.itemId, i.quantity]), [['HEALTH_POTION', 2]]);
assert.strictEqual(g.take(drop.dropId).dropId, drop.dropId);
// Ya no está para nadie (tampoco para quien lo tiró)
assert.strictEqual(g.take(drop.dropId), undefined);
assert.deepStrictEqual(g.list('m1'), []);
// Si no se pudo guardar, vuelve al suelo
g.restore(got);
assert.strictEqual(g.list('m1').length, 1);
g.take(got.dropId);

// Límite por jugador
g.add({ itemId: 'WOOD', qty: 1, map: 'm1', x: 1, y: 1 }, 'charA');
g.add({ itemId: 'WOOD', qty: 1, map: 'm1', x: 1, y: 1 }, 'charA');
assert.strictEqual(g.canDrop('charA'), false);
assert.strictEqual(g.canDrop('charB'), true);
// Mapa lleno: sale el más antiguo
t += 1;
const r = g.add({ itemId: 'WOOD', qty: 1, map: 'm1', x: 1, y: 1 }, 'charB');
t += 1;
const r2 = g.add({ itemId: 'WOOD', qty: 1, map: 'm1', x: 1, y: 1 }, 'charB');
assert.strictEqual(r.evicted.length, 0);
assert.strictEqual(r2.evicted.length, 1);
assert.strictEqual(g.list('m1').length, 3);
// Caducan
t += 1000;
assert.strictEqual(g.get(r2.drop.dropId), undefined);
assert.deepStrictEqual(g.list('m1'), []);
assert.strictEqual(g.sweep().length, 3);

// El servidor comparte: lista al entrar/cambiar de mapa y avisa al resto al tirar/recoger
const eco = readServerSource();
assert.ok(eco.includes("socket.to(drop.map).emit('ground_item_added'"));
assert.ok(eco.includes("socket.to(drop.map).emit('ground_item_removed'"));
assert.ok(!eco.includes('player.groundDrops'));
assert.ok(eco.includes('sendGroundState(socket, playerData.map)'));
assert.ok(eco.includes('sendGroundState(socket, map)'));

console.log('✅ testGroundItems OK');
