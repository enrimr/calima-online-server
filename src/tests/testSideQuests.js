// node src/tests/testSideQuests.js — misiones secundarias: aceptar, progresar, cobrar una sola vez
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  acceptSideQuest, applySideQuestKill, turnInSideQuest, normalizeSideQuests, questStatus,
  findNearbyQuestGiver, grantSideQuestReward, sideQuestsSnapshot, recordSideQuestKill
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

console.log('✅ testSideQuests OK');
