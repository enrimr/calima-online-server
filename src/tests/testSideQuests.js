// node src/tests/testSideQuests.js — misiones secundarias: aceptar, progresar, cobrar una sola vez
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  acceptSideQuest, applySideQuestKill, turnInSideQuest, normalizeSideQuests, questStatus,
  findNearbyQuestGiver, grantSideQuestReward, sideQuestsSnapshot, recordSideQuestKill,
  collectProgress, consumeQuestItems, getSideQuest
} from '../systems/SideQuests.js';
import { SIDE_QUESTS, QUEST_GIVERS } from '../data/sideQuests.js';
import { WALKABLE } from '../scripts/buildWorld.js';
import { MONSTER_LOOT } from '../data/monsterLoot.js';

const MAPS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/maps');

// Cada dador está en su mapa, una vez, en suelo pisable y con sus misiones
for (const g of QUEST_GIVERS) {
  const map = JSON.parse(fs.readFileSync(path.join(MAPS, `${g.map}.json`), 'utf8'));
  const found = map.npcs.filter(n => n.type === 'quest_giver' && n.id === g.id);
  assert.strictEqual(found.length, 1, `${g.map} debe tener a ${g.id}`);
  assert.ok(WALKABLE.has(map.layers.base[found[0].y][found[0].x]), `${g.id} sobre suelo pisable`);
  assert.deepStrictEqual(found[0].quests, SIDE_QUESTS.filter(q => q.giverId === g.id).map(q => q.id));
}
for (const q of SIDE_QUESTS) {
  assert.ok(QUEST_GIVERS.some(g => g.id === q.giverId), `${q.id}: dador inexistente`);
  assert.ok(q.objective.count > 0 && q.reward.gold > 0);
  if (q.objective.event === 'collect') {
    assert.ok(Object.values(MONSTER_LOOT).some(m => m.loot.some(l => l.item === q.objective.itemId)), `${q.id}: ${q.objective.itemId} se consigue`);
    continue;
  }
  for (const id of q.objective.npcTypeIds) assert.ok(id === 14 || MONSTER_LOOT[id], `${q.id}: monstruo ${id}`);
}

// Flujo completo: babosas (npcTypeId 14), hacen falta 5
const Q = 'sq_brook_slimes';
let s = {};
assert.strictEqual(questStatus(s, Q), 'available');
assert.strictEqual(turnInSideQuest(s, Q).ok, false, 'no se cobra sin aceptar');
assert.strictEqual(applySideQuestKill(s, 14).changed, false, 'sin aceptar no cuenta');
let r = acceptSideQuest(s, Q);
assert.ok(r.ok); s = r.state;
assert.strictEqual(acceptSideQuest(s, Q).ok, false, 'no se acepta dos veces');
assert.strictEqual(applySideQuestKill(s, 3).changed, false, 'un lobo no cuenta para las babosas');
for (let i = 0; i < 4; i++) s = applySideQuestKill(s, 14).state;
assert.strictEqual(questStatus(s, Q), 'active');
assert.strictEqual(s[Q].progress, 4);
assert.strictEqual(turnInSideQuest(s, Q).ok, false, 'a medias no se cobra');
r = applySideQuestKill(s, 14);
assert.deepStrictEqual(r.ready.map(q => q.id), [Q]); s = r.state;
assert.strictEqual(questStatus(s, Q), 'ready');
s = applySideQuestKill(s, 14).state;
assert.strictEqual(s[Q].progress, 5, 'el progreso no pasa del objetivo');
r = turnInSideQuest(s, Q);
assert.ok(r.ok); s = r.state;
assert.strictEqual(questStatus(s, Q), 'done');
assert.strictEqual(turnInSideQuest(s, Q).ok, false, 'no se cobra dos veces');
assert.strictEqual(acceptSideQuest(s, Q).ok, false, 'no se repite');
assert.strictEqual(questStatus(normalizeSideQuests(JSON.parse(JSON.stringify(s))), Q), 'done', 'sobrevive al guardado');
assert.deepStrictEqual(normalizeSideQuests({ nope: { status: 'active' }, [Q]: { status: 'hack', progress: 99 } }), {});

// Snapshot para el cliente
const snap = sideQuestsSnapshot(s).quests.find(q => q.id === Q);
assert.strictEqual(snap.status, 'done');
assert.strictEqual(snap.giverName, 'Pastor Benito');
assert.strictEqual(snap.map, 'fields_brook');

// Junto al dador
const mm = { getMapNPCs: () => [{ type: 'quest_giver', id: 'g1', x: 10, y: 10 }] };
assert.strictEqual(findNearbyQuestGiver(mm, 'm', 12, 11, 'g1').id, 'g1');
assert.strictEqual(findNearbyQuestGiver(mm, 'm', 12, 11, 'g2'), null);
assert.strictEqual(findNearbyQuestGiver(mm, 'm', 14, 10, 'g1'), null);

// Recompensa: oro, experiencia y objetos al inventario
const ch = { stats: { gold: 5 }, inventory: [{ slot: 1, itemId: 'POTION_BLUE', quantity: 1 }], addExperience: (n) => ({ gained: n, levelUps: [] }) };
const g = grantSideQuestReward(ch, { gold: 60, experience: 40, items: [{ itemId: 'POTION_BLUE', quantity: 2 }, { itemId: 'POTION_RED', quantity: 1 }] });
assert.strictEqual(ch.stats.gold, 65);
assert.strictEqual(g.exp.gained, 40);
assert.strictEqual(ch.inventory.find(i => i.itemId === 'POTION_BLUE').quantity, 3);
assert.strictEqual(ch.inventory.find(i => i.itemId === 'POTION_RED').quantity, 1);
assert.strictEqual(ch.statistics.questsCompleted, 1);

// Muerte de monstruo con jugador conectado: avisa y guarda solo sideQuests
const emitted = []; const saved = [];
const io = { to: () => ({ emit: (ev, d) => emitted.push([ev, d]) }) };
const Character = { updateOne: async (q, u) => saved.push(u) };
const player = { characterId: 'c1', sideQuests: acceptSideQuest({}, 'sq_outskirts_wolves').state };
await recordSideQuestKill({ io, Character, player, socketId: 's1' }, 3);
assert.strictEqual(player.sideQuests.sq_outskirts_wolves.progress, 1);
assert.strictEqual(emitted[0][0], 'side_quests_update');
assert.deepStrictEqual(emitted[0][1].progressed, ['sq_outskirts_wolves']);
assert.ok(saved[0].$set.sideQuests);

// Misión de coleccionar (sq_wolf_pelts): 5 pieles, se canjean por puntos de habilidad
const C = 'sq_wolf_pelts';
const cq = getSideQuest(C);
assert.strictEqual(cq.objective.event, 'collect');
assert.ok(cq.reward.skillPoints > 0);
const inv = (n) => (n ? [{ slot: 1, itemId: 'POTION_RED', quantity: 1 }, { slot: 2, itemId: 'PELT', quantity: n }] : []);
let cs = {};
assert.strictEqual(turnInSideQuest(cs, C, inv(9)).ok, false, 'no se canjea sin aceptar');
cs = acceptSideQuest(cs, C).state;
assert.strictEqual(questStatus(cs, C), 'active');
assert.strictEqual(applySideQuestKill(cs, 3).state[C].progress, 0, 'matar no cuenta para coleccionar');
assert.strictEqual(collectProgress(cq, inv(3)), 3, 'el progreso son las pieles del inventario');
assert.strictEqual(collectProgress(cq, inv(12)), 5, 'sin pasar del objetivo');
let snapC = sideQuestsSnapshot(cs, inv(3)).quests.find(q => q.id === C);
assert.deepStrictEqual([snapC.status, snapC.progress, snapC.objective, snapC.itemId], ['active', 3, 'collect', 'PELT']);
snapC = sideQuestsSnapshot(cs, inv(5)).quests.find(q => q.id === C);
assert.deepStrictEqual([snapC.status, snapC.progress], ['ready', 5], 'con todo reunido sale lista para canjear');
r = turnInSideQuest(cs, C, inv(4));
assert.strictEqual(r.ok, false, 'no se canjea sin la cantidad');
assert.ok(r.reason.includes('4/5'));
assert.strictEqual(turnInSideQuest(cs, C, null).ok, false);
assert.strictEqual(questStatus(normalizeSideQuests({ [C]: { status: 'ready', progress: 5 } }), C), 'active', 'ready no se guarda en las de coleccionar');
const held = inv(7);
r = turnInSideQuest(cs, C, held);
assert.ok(r.ok); cs = r.state;
assert.ok(consumeQuestItems(held, 'PELT', 5));
assert.strictEqual(held.find(i => i.itemId === 'PELT').quantity, 2, 'se consumen solo las pedidas');
const exact = inv(5);
assert.ok(consumeQuestItems(exact, 'PELT', 5));
assert.ok(!exact.some(i => i.itemId === 'PELT'), 'la pila vacía desaparece');
assert.strictEqual(consumeQuestItems(inv(2), 'PELT', 5), false);
assert.strictEqual(questStatus(cs, C), 'done');
assert.strictEqual(turnInSideQuest(cs, C, inv(9)).ok, false, 'no se canjea dos veces');
assert.strictEqual(acceptSideQuest(cs, C).ok, false, 'no se repite');
// Puntos de habilidad: se suman a los que ya tenía (o a los iniciales si nunca se calcularon)
const sp = { stats: { gold: 0, level: 1 }, skillPoints: 2, inventory: [], addExperience: () => ({ gained: 0, levelUps: [] }) };
assert.strictEqual(grantSideQuestReward(sp, cq.reward).skillPoints, 2 + cq.reward.skillPoints);
assert.strictEqual(sp.skillPoints, 2 + cq.reward.skillPoints);
assert.strictEqual(sp.stats.gold, cq.reward.gold);
const sp0 = { stats: { gold: 0, level: 1 }, skillPoints: null, skills: {}, inventory: [], addExperience: () => ({ gained: 0, levelUps: [] }) };
grantSideQuestReward(sp0, cq.reward);
assert.strictEqual(sp0.skillPoints, cq.reward.skillPoints);
assert.strictEqual(grantSideQuestReward({ ...sp, skillPoints: 4 }, { gold: 1 }).skillPoints, 4, 'sin skillPoints no cambia');

// Handler: canjear consume las pieles, da los puntos y avisa
const handlers = {}; const out = [];
const sock = { id: 's9', on: (ev, fn) => { handlers[ev] = fn; }, emit: (ev, d) => out.push([ev, d]) };
const guayre = { type: 'quest_giver', id: 'quest_giver_guayre', x: 5, y: 5 };
const hPlayer = { map: 'forest_outskirts_1', position: { x: 5, y: 6 }, sideQuests: acceptSideQuest({}, C).state };
const hChar = { stats: { gold: 0, level: 1 }, skillPoints: 1, inventory: inv(3), equipment: {}, sideQuests: {},
  markModified() {}, addExperience: () => ({ gained: 0, levelUps: [], currentLevel: 1, currentExp: 0, expForNext: 100 }) };
const synced = [];
const { default: registerQuestHandlers } = await import('../socket/handlers/quests.js');
registerQuestHandlers(sock, {
  mapManager: { getMapNPCs: () => [guayre] },
  syncInventory: (sid, c) => synced.push(c.inventory.map(i => ({ ...i }))),
  acceptReportedInventory: (s2, p, c, reported) => { if (Array.isArray(reported)) c.inventory = reported.map(i => ({ ...i })); },
  characterAction: (name, fn, { before }) => async (data) => {
    const pre = before(hPlayer, data);
    if (!pre) return;
    const after = await fn({ player: hPlayer, character: hChar, data, pre });
    if (typeof after === 'function') after();
  }
});
await handlers.side_quest_turn_in({ questId: C });
assert.strictEqual(out.at(-1)[1].success, false, 'con 3 pieles no se canjea');
assert.strictEqual(hChar.skillPoints, 1);
assert.strictEqual(questStatus(hPlayer.sideQuests, C), 'active');
await handlers.side_quest_turn_in({ questId: C, inventory: inv(6) });
const res = out.find(([ev, d]) => ev === 'side_quest_result' && d.success);
assert.ok(res, 'canjeada con el inventario que reporta el cliente');
assert.strictEqual(res[1].skillPoints, 1 + cq.reward.skillPoints);
assert.deepStrictEqual(res[1].consumed, { itemId: 'PELT', quantity: 5 });
assert.strictEqual(hChar.skillPoints, 1 + cq.reward.skillPoints);
assert.strictEqual(hChar.inventory.find(i => i.itemId === 'PELT').quantity, 1);
assert.strictEqual(synced.at(-1).find(i => i.itemId === 'PELT').quantity, 1, 'se manda el inventario nuevo');
assert.strictEqual(questStatus(hPlayer.sideQuests, C), 'done');
assert.strictEqual(out.at(-1)[0], 'side_quests_update');
out.length = 0;
await handlers.side_quest_turn_in({ questId: C, inventory: inv(9) });
assert.strictEqual(out.at(-1)[1].success, false, 'no se canjea dos veces');
assert.strictEqual(hChar.skillPoints, 1 + cq.reward.skillPoints);

console.log('✅ testSideQuests OK');
