// node src/tests/testGoldDrops.js — tirar oro al suelo, que lo recoja otro jugador, y oro extra de los monstruos
import assert from 'assert';
import registerEconomyHandlers from '../socket/handlers/economy.js';
import { GroundItems } from '../systems/GroundItems.js';
import { dropGold, pickupGold, rollBonusGold, bonusGoldTable, monsterDifficulty, GOLD_ITEM } from '../systems/GoldDrops.js';
import NPCManagerModule from '../systems/NPCManager.js';

process.env.SEASON = 'off';

// ---- Funciones puras ----
{
  const pos = { x: 4, y: 6 };
  const ok = dropGold({ gold: 100, amount: 30, pos, map: 'm' });
  assert.ok(ok.ok);
  assert.strictEqual(ok.gold, 70);
  assert.deepStrictEqual(ok.drop, { itemId: GOLD_ITEM, qty: 30, map: 'm', x: 4, y: 6 });
  assert.strictEqual(dropGold({ gold: 100, amount: 100, pos, map: 'm' }).gold, 0, 'todo el oro vale');
  for (const bad of [0, -5, 1.5, 'abc', null, undefined, NaN, Infinity]) {
    const r = dropGold({ gold: 100, amount: bad, pos, map: 'm' });
    assert.strictEqual(r.ok, false, `cantidad ${bad}`);
    assert.strictEqual(r.reason, 'bad_qty');
    assert.strictEqual(r.gold, 100);
  }
  const tooMuch = dropGold({ gold: 100, amount: 101, pos, map: 'm' });
  assert.deepStrictEqual([tooMuch.ok, tooMuch.reason, tooMuch.gold], [false, 'no_gold', 100]);
  assert.strictEqual(dropGold({ gold: 10, amount: 5, pos: null, map: 'm' }).reason, 'no_position');

  const drop = { itemId: GOLD_ITEM, qty: 30, map: 'm', x: 4, y: 6 };
  assert.strictEqual(pickupGold({ gold: 5, drop, pos: { x: 5, y: 7 }, map: 'm' }).gold, 35);
  assert.strictEqual(pickupGold({ gold: 5, drop, pos: { x: 7, y: 6 }, map: 'm' }).reason, 'too_far');
  assert.strictEqual(pickupGold({ gold: 5, drop, pos, map: 'otro' }).reason, 'too_far');
  assert.strictEqual(pickupGold({ gold: 5, drop: { ...drop, itemId: 'PELT' }, pos, map: 'm' }).reason, 'unknown');
}

// ---- Socket: A tira oro, B lo recoge ----
{
  const groundItems = new GroundItems();
  const emitted = [];
  const makeSocket = (id) => {
    const handlers = {};
    return {
      id, handlers,
      on: (ev, fn) => { handlers[ev] = fn; },
      emit: (ev, data) => emitted.push({ to: id, ev, data }),
      to: (room) => ({ emit: (ev, data) => emitted.push({ to: `room:${room}`, from: id, ev, data }) })
    };
  };
  const chars = {
    A: { stats: { gold: 100 }, inventory: [], markModified() {}, saved: 0 },
    B: { stats: { gold: 7 }, inventory: [], markModified() {}, saved: 0 }
  };
  const players = new Map([
    ['A', { characterId: 'A', username: 'Ana', map: 'plaza', position: { x: 10, y: 10 } }],
    ['B', { characterId: 'B', username: 'Beto', map: 'plaza', position: { x: 11, y: 10 } }]
  ]);
  const register = (socket) => {
    const characterAction = (name, run, { before, onError } = {}) => async (data) => {
      const player = players.get(socket.id);
      if (before && before(player, data ?? {}) === false) return;
      const character = chars[player.characterId];
      try {
        const r = await run({ player, character, data: data ?? {} });
        if (typeof r === 'function') { character.saved++; await r(); }
      } catch (e) { if (onError) onError(e, player); throw e; }
    };
    registerEconomyHandlers(socket, {
      connectedPlayers: players, mapManager: { getMapNPCs: () => [] }, merchantStock: {}, resourceNodes: {},
      stockOf: () => [], trainSkill: () => null, acceptReportedInventory: () => {}, lockInventory: (p) => { p.locked = true; },
      characterAction, groundItems,
      io: { to: (room) => ({ emit: (ev, data) => emitted.push({ to: `room:${room}`, ev, data }) }) }
    });
    return socket;
  };
  const sA = register(makeSocket('A'));
  const sB = register(makeSocket('B'));

  // Inválidas: no cambia nada y no hay montón
  for (const qty of [0, -3, 101, 2.5]) {
    await sA.handlers.ground_drop({ itemId: 'GOLD', qty });
    const fail = emitted.pop();
    assert.strictEqual(fail.ev, 'ground_drop_failed', `qty ${qty}`);
    assert.strictEqual(fail.data.gold, 100);
  }
  assert.strictEqual(chars.A.stats.gold, 100);
  assert.strictEqual(chars.A.saved, 0);
  assert.strictEqual(groundItems.list('plaza').length, 0);

  // Válida: baja el oro y aparece en su casilla, visible para el mapa
  await sA.handlers.ground_drop({ itemId: 'GOLD', qty: 40 });
  assert.strictEqual(chars.A.stats.gold, 60);
  assert.strictEqual(chars.A.saved, 1);
  assert.ok(players.get('A').locked, 'bloquea el update_stats con el oro de antes');
  const dropped = emitted.find(e => e.ev === 'ground_dropped');
  assert.deepStrictEqual([dropped.to, dropped.data.itemId, dropped.data.qty, dropped.data.gold, dropped.data.x, dropped.data.y], ['A', 'GOLD', 40, 60, 10, 10]);
  const added = emitted.find(e => e.ev === 'ground_item_added');
  assert.strictEqual(added.to, 'room:plaza');
  const ground = groundItems.list('plaza');
  assert.strictEqual(ground.length, 1);
  assert.deepStrictEqual([ground[0].itemId, ground[0].qty, ground[0].x, ground[0].y], ['GOLD', 40, 10, 10]);

  // B (a una casilla) lo recoge: su oro sube 40 y desaparece del suelo para todos
  emitted.length = 0;
  await sB.handlers.ground_pickup({ dropId: ground[0].dropId });
  assert.strictEqual(chars.B.stats.gold, 47);
  assert.strictEqual(chars.B.inventory.length, 0, 'el oro no ocupa inventario');
  const picked = emitted.find(e => e.ev === 'ground_picked');
  assert.deepStrictEqual([picked.to, picked.data.gold, picked.data.qty], ['B', 47, 40]);
  assert.ok(emitted.some(e => e.ev === 'ground_item_removed' && e.to === 'room:plaza'));
  assert.strictEqual(groundItems.list('plaza').length, 0);

  // Ya no está: A no puede cogerlo otra vez
  await sA.handlers.ground_pickup({ dropId: ground[0].dropId });
  assert.strictEqual(emitted.pop().data.reason, 'unknown');
  assert.strictEqual(chars.A.stats.gold, 60);

  // El propio jugador también puede recoger el suyo; desde lejos no
  await sA.handlers.ground_drop({ itemId: 'GOLD', qty: 60 });
  assert.strictEqual(chars.A.stats.gold, 0);
  const mine = groundItems.list('plaza')[0];
  players.get('B').position = { x: 20, y: 20 };
  await sB.handlers.ground_pickup({ dropId: mine.dropId });
  assert.strictEqual(emitted.pop().data.reason, 'too_far');
  await sA.handlers.ground_pickup({ dropId: mine.dropId });
  assert.strictEqual(chars.A.stats.gold, 60);

  // Fantasma no tira oro
  players.get('A').isGhost = true;
  await sA.handlers.ground_drop({ itemId: 'GOLD', qty: 1 });
  assert.strictEqual(emitted.pop().data.reason, 'ghost');
  assert.strictEqual(chars.A.stats.gold, 60);
}

// ---- Oro extra de los monstruos: más difícil, más oro y más probable ----
{
  const easy = monsterDifficulty({ npcTypeId: 1 });   // Goblin
  const hard = monsterDifficulty({ npcTypeId: 10 });  // Señor de la Guerra Orco
  const boss = monsterDifficulty({ npcTypeId: 12 });  // Gran Dragón Ancestral
  assert.ok(hard.level > easy.level);
  assert.strictEqual(boss.boss, true);
  const tE = bonusGoldTable(easy.level), tH = bonusGoldTable(hard.level), tB = bonusGoldTable(boss.level, { boss: true });
  assert.ok(tH.chance > tE.chance && tH.min > tE.max, 'difícil > fácil');
  assert.strictEqual(tB.chance, 1);
  assert.ok(tB.min > tH.min);

  // Media con un generador determinista
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const avg = (type) => { let s = 0; for (let i = 0; i < 4000; i++) s += rollBonusGold(type, rng); return s / 4000; };
  const aE = avg({ npcTypeId: 1 }), aH = avg({ npcTypeId: 10 }), aB = avg({ npcTypeId: 12 });
  assert.ok(aE > 0 && aH > aE * 5 && aB > aH, `medias ${aE} < ${aH} < ${aB}`);
  assert.strictEqual(rollBonusGold({ npcTypeId: 1 }, () => 0.99), 0, 'a veces no suelta');

  // Al morir: el oro cae al suelo con el resto del botín
  const emitted = [];
  const Mgr = NPCManagerModule.default || NPCManagerModule;
  const mgr = Object.create(Mgr.prototype);
  mgr.io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
  mgr.groundItems = new GroundItems();
  mgr.mapManager = { isWalkable: () => true };
  mgr.activeNPCs = new Map([['d1', { instance: { position: { x: 3, y: 3, map: 'cueva' } }, npcType: { npcTypeId: 12, name: 'Gran Dragón Ancestral' } }]]);
  const items = await mgr.dropNPCLoot('d1', 'killer', () => 0);
  const gold = items.find(i => i.itemId === GOLD_ITEM);
  assert.ok(gold && gold.amount >= tB.min, 'el jefe suelta oro');
  const goldPile = mgr.groundItems.list('cueva').find(d => d.itemId === GOLD_ITEM);
  assert.strictEqual(goldPile.qty, gold.amount);
  assert.ok(Math.abs(goldPile.x - 3) <= 1 && Math.abs(goldPile.y - 3) <= 1);
  assert.ok(emitted.some(e => e.ev === 'ground_item_added' && e.data.itemId === GOLD_ITEM));
  // Un NPC sin tabla de botín (no monstruo) no suelta oro
  mgr.activeNPCs.set('n1', { instance: { position: { x: 1, y: 1, map: 'pueblo' } }, npcType: { npcTypeId: 9999, name: 'Aldeano' } });
  assert.deepStrictEqual(await mgr.dropNPCLoot('n1', 'killer', () => 0), []);
}

delete process.env.SEASON;
console.log('✅ testGoldDrops OK');
