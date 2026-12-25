// node src/tests/testMonsterGroundLoot.js — el botín de los monstruos cae al suelo, se recoge y cuenta para las misiones
import assert from 'assert';
import NPCManagerModule from '../systems/NPCManager.js';
import { GroundItems, scatterLoot } from '../systems/GroundItems.js';
import { pickupSmelted } from '../systems/Smithing.js';
import { acceptSideQuest, collectPickupUpdate, turnInSideQuest } from '../systems/SideQuests.js';
import { SIDE_QUESTS } from '../data/sideQuests.js';

process.env.SEASON = 'off'; // sin pieza navideña

// scatterLoot: el primero en la casilla de la muerte; el resto alrededor (radio 1) si es pisable
{
  const items = [{ itemId: 'PELT', amount: 2 }, { itemId: 'FANG', amount: 1 }, { itemId: 'X', amount: 0 }];
  const d = scatterLoot({ items, map: 'm', x: 10, y: 10, rnd: () => 0.99 });
  assert.strictEqual(d.length, 2);
  assert.deepStrictEqual(d[0], { itemId: 'PELT', qty: 2, map: 'm', x: 10, y: 10 });
  assert.deepStrictEqual([d[1].x, d[1].y], [11, 11]);
  const blocked = scatterLoot({ items, map: 'm', x: 10, y: 10, rnd: () => 0.99, isWalkable: () => false });
  assert.deepStrictEqual([blocked[1].x, blocked[1].y], [10, 10]);
}

// dropNPCLoot: el botín va al suelo del mapa (todos lo ven), no al inventario
const emitted = [];
const Mgr = NPCManagerModule.default || NPCManagerModule;
const mgr = Object.create(Mgr.prototype);
mgr.io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
mgr.groundItems = new GroundItems();
mgr.mapManager = { isWalkable: () => true };
let looted = false;
mgr.onLoot = () => { looted = true; };
mgr.activeNPCs = new Map([['w1', { instance: { position: { x: 5, y: 7, map: 'bosque' } }, npcType: { npcTypeId: 3, name: 'Lobo Salvaje' } }]]);
const items = await mgr.dropNPCLoot('w1', 'sock-killer', () => 0);
assert.deepStrictEqual(items.map(i => i.itemId), ['PELT', 'FANG', 'GOLD'], 'con rng 0 también suelta oro extra');
assert.strictEqual(looted, false, 'ya no se acredita al inventario');
const ground = mgr.groundItems.list('bosque');
assert.strictEqual(ground.length, 3);
assert.ok(ground.every(d => Math.abs(d.x - 5) <= 1 && Math.abs(d.y - 7) <= 1));
assert.deepStrictEqual([ground[0].itemId, ground[0].x, ground[0].y], ['PELT', 5, 7]);
const added = emitted.filter(e => e.ev === 'ground_item_added');
assert.strictEqual(added.length, 3);
assert.ok(added.every(e => e.room === 'bosque'));
const notice = emitted.find(e => e.ev === 'npc_loot_dropped');
assert.strictEqual(notice.room, 'sock-killer');
assert.strictEqual(notice.data.onGround, true);
assert.strictEqual(notice.data.drops.length, 3);

// Recoger: pasa al inventario y se quita del suelo
const pelt = ground.find(d => d.itemId === 'PELT');
const far = pickupSmelted({ inventory: [], drop: mgr.groundItems.get(pelt.dropId), pos: { x: 9, y: 9 }, map: 'bosque' });
assert.strictEqual(far.reason, 'too_far');
const r = pickupSmelted({ inventory: [], drop: mgr.groundItems.get(pelt.dropId), pos: { x: 5, y: 7 }, map: 'bosque' });
assert.ok(r.ok);
const qtyPelt = pelt.qty;
assert.strictEqual(r.inventory.filter(i => i.itemId === 'PELT').reduce((n, i) => n + i.quantity, 0), qtyPelt);
assert.ok(mgr.groundItems.take(pelt.dropId));
assert.strictEqual(mgr.groundItems.get(pelt.dropId), undefined);

// Misión de coleccionar (pieles del Leñador): la recogida cuenta
const quest = SIDE_QUESTS.find(q => q.objective.event === 'collect' && q.objective.itemId === 'PELT');
assert.ok(quest, 'misión de pieles');
const need = quest.objective.count;
assert.strictEqual(collectPickupUpdate({}, 'PELT', r.inventory), null, 'sin aceptar no cuenta');
const { state } = acceptSideQuest({}, quest.id);
assert.strictEqual(collectPickupUpdate(state, 'FANG', r.inventory), null, 'otro objeto no cuenta');
const upd = collectPickupUpdate(state, 'PELT', r.inventory);
assert.deepStrictEqual(upd.progressed, [quest.id]);
assert.strictEqual(upd.quests.find(q => q.id === quest.id).progress, Math.min(need, qtyPelt));
const full = [{ itemId: 'PELT', quantity: need, slot: 0 }];
const done = collectPickupUpdate(state, 'PELT', full);
assert.deepStrictEqual(done.ready, [quest.id]);
assert.strictEqual(turnInSideQuest(state, quest.id, full).ok, true);

// Sin killer no hay botín
assert.deepStrictEqual(await mgr.dropNPCLoot('w1', null, () => 0), []);
delete process.env.SEASON;
console.log('✅ testMonsterGroundLoot OK');
