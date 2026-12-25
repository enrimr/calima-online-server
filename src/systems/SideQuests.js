/**
 * Misiones secundarias de los NPC dadores (data/sideQuests.js).
 *
 * Estado por personaje (character.sideQuests, en memoria como player.sideQuests):
 *   { [questId]: { status: 'active'|'ready'|'done', progress, completions } }
 * Una misión sin entrada está «available». Flujo: available → (aceptar) active → (objetivo cumplido)
 * ready → (cobrar junto al NPC) done (o available otra vez si es repeatable).
 *
 * Misiones 'collect' (reunir objetos): se guardan como 'active' y el progreso sale del inventario
 * (collectProgress); al canjearlas se consumen los objetos (consumeQuestItems).
 *
 * El servidor lleva el progreso y da la recompensa una sola vez. Al cliente se le envía
 * `side_quests_update` con sideQuestsSnapshot() al entrar y en cada cambio.
 */
import { SIDE_QUESTS, QUEST_GIVERS } from '../data/sideQuests.js';
import { addToInventory, equippedCount } from './TradeSystem.js';
import { holdings } from './ItemLedger.js';
import { ensureSkillPoints } from './SkillTraining.js';

export const QUEST_GIVER_RANGE = 3;
const QUESTS_BY_ID = new Map(SIDE_QUESTS.map(q => [q.id, q]));
const GIVERS_BY_ID = new Map(QUEST_GIVERS.map(g => [g.id, g]));

export function getSideQuest(id) { return QUESTS_BY_ID.get(id) || null; }

/** Normaliza el estado guardado (descarta misiones que ya no existen y valores raros). */
export function normalizeSideQuests(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object') return out;
  for (const [id, s] of Object.entries(saved)) {
    const quest = QUESTS_BY_ID.get(id);
    if (!quest || !s) continue;
    const completions = Math.max(0, Number(s.completions) || 0);
    let status = ['active', 'ready', 'done'].includes(s.status) ? s.status : null;
    if (status === 'ready' && quest.objective.event === 'collect') status = 'active';
    if (status === 'done' && quest.repeatable) status = null;
    if (!status && !completions) continue;
    const progress = status && quest.objective.event !== 'collect' ? Math.max(0, Math.min(quest.objective.count, Number(s.progress) || 0)) : 0;
    out[id] = { status, progress, completions };
  }
  return out;
}

export function questStatus(state, questId) {
  return state?.[questId]?.status || 'available';
}

function reject(state, reason) { return { ok: false, state, reason }; }

/** Aceptar una misión disponible (no muta el original). */
export function acceptSideQuest(state, questId) {
  const s = normalizeSideQuests(state);
  const quest = QUESTS_BY_ID.get(questId);
  if (!quest) return reject(s, 'Esa misión no existe');
  const status = questStatus(s, questId);
  if (status === 'done') return reject(s, 'Ya completaste esta misión');
  if (status !== 'available') return reject(s, 'Ya tienes esta misión');
  const completions = s[questId]?.completions || 0;
  return { ok: true, quest, state: { ...s, [questId]: { status: 'active', progress: 0, completions } } };
}

/**
 * Suma una muerte de monstruo a las misiones activas que la piden.
 * @returns {{ state, changed: boolean, updated: object[], ready: object[] }}
 */
export function applySideQuestKill(state, npcTypeId) {
  const s = normalizeSideQuests(state);
  const updated = [];
  const ready = [];
  const typeId = Number(npcTypeId);
  for (const [id, entry] of Object.entries(s)) {
    if (entry.status !== 'active') continue;
    const { objective } = QUESTS_BY_ID.get(id);
    if (objective.event !== 'kill') continue;
    if (objective.npcTypeIds?.length && !objective.npcTypeIds.includes(typeId)) continue;
    const progress = Math.min(objective.count, entry.progress + 1);
    const status = progress >= objective.count ? 'ready' : 'active';
    s[id] = { ...entry, progress, status };
    updated.push(QUESTS_BY_ID.get(id));
    if (status === 'ready') ready.push(QUESTS_BY_ID.get(id));
  }
  return { state: s, changed: updated.length > 0, updated, ready };
}

const isCollect = (quest) => quest?.objective?.event === 'collect';

/** Unidades del objeto de una misión 'collect' que hay en el inventario (sin contar lo equipado), hasta `count` */
export function collectProgress(quest, inventory, equipment = null) {
  if (!isCollect(quest)) return 0;
  const { itemId, count } = quest.objective;
  const held = (holdings(inventory)[itemId] || 0) - equippedCount({ equipment }, itemId);
  return Math.max(0, Math.min(count, held));
}

/** Quita `count` unidades de `itemId` del inventario (muta). false si no hay bastantes. */
export function consumeQuestItems(inventory, itemId, count) {
  if ((holdings(inventory)[itemId] || 0) < count) return false;
  let left = count;
  for (const it of inventory) {
    if (left <= 0) break;
    if (!it || it.itemId !== itemId) continue;
    const take = Math.min(left, it.quantity);
    it.quantity -= take;
    left -= take;
  }
  for (let i = inventory.length - 1; i >= 0; i--) if (inventory[i]?.itemId === itemId && inventory[i].quantity <= 0) inventory.splice(i, 1);
  return true;
}

/**
 * Cobrar una misión cumplida (no muta el original). Las 'collect' se canjean si el inventario
 * (`inventory`, formato del servidor) tiene los objetos; quien llama los consume (consumeQuestItems).
 */
export function turnInSideQuest(state, questId, inventory = null, equipment = null) {
  const s = normalizeSideQuests(state);
  const quest = QUESTS_BY_ID.get(questId);
  if (!quest) return reject(s, 'Esa misión no existe');
  const status = questStatus(s, questId);
  if (status === 'done') return reject(s, 'Ya cobraste esta misión');
  if (isCollect(quest)) {
    if (status !== 'active') return reject(s, 'Aún no has aceptado este encargo');
    if (collectProgress(quest, inventory, equipment) < quest.objective.count) {
      return reject(s, `Aún no tienes lo que te pidieron (${quest.objective.label}: ${collectProgress(quest, inventory, equipment)}/${quest.objective.count})`);
    }
  } else if (status !== 'ready') return reject(s, 'Aún no has cumplido el encargo');
  const completions = (s[questId]?.completions || 0) + 1;
  const next = quest.repeatable
    ? { status: null, progress: 0, completions }
    : { status: 'done', progress: quest.objective.count, completions };
  return { ok: true, quest, state: { ...s, [questId]: next } };
}

/** Dador de misiones a `range` casillas de (x, y) en el mapa (opcionalmente uno concreto), o null */
export function findNearbyQuestGiver(mapManager, mapId, x, y, giverId = null, range = QUEST_GIVER_RANGE) {
  if (!mapManager || !mapId || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return null;
  const npcs = mapManager.getMapNPCs(mapId) || [];
  return npcs.find(n => n && n.type === 'quest_giver' && (!giverId || n.id === giverId)
    && Math.abs(Number(n.x) - Number(x)) + Math.abs(Number(n.y) - Number(y)) <= range) || null;
}

/**
 * Da la recompensa al personaje (oro, experiencia y objetos).
 * Los objetos que no caben en el inventario se pierden (se avisa en `lostItems`).
 */
export function grantSideQuestReward(character, reward = {}) {
  character.stats.gold = (character.stats.gold || 0) + (reward.gold || 0);
  const exp = character.addExperience(reward.experience || 0);
  const lostItems = [];
  for (const it of reward.items || []) {
    if (!addToInventory(character.inventory, it.itemId, it.quantity)) lostItems.push(it);
  }
  if (reward.items?.length) character.markModified?.('inventory');
  const skillPoints = Math.max(0, Math.floor(Number(reward.skillPoints) || 0));
  if (skillPoints) character.skillPoints = ensureSkillPoints(character) + skillPoints;
  character.statistics = character.statistics || {};
  character.statistics.questsCompleted = (character.statistics.questsCompleted || 0) + 1;
  return { exp, lostItems, skillPoints: character.skillPoints ?? null };
}

/**
 * Datos para el cliente (evento side_quests_update). Con `inventory`, las 'collect' en curso
 * llevan su progreso y salen como 'ready' si ya tienes todo (el cliente lo recalcula con el suyo).
 */
export function sideQuestsSnapshot(state, inventory = null) {
  const s = normalizeSideQuests(state);
  return {
    quests: SIDE_QUESTS.map(q => {
      const giver = GIVERS_BY_ID.get(q.giverId) || {};
      const entry = s[q.id];
      let status = questStatus(s, q.id);
      let progress = entry?.progress || 0;
      if (isCollect(q) && status === 'active') {
        progress = inventory ? collectProgress(q, inventory) : 0;
        if (progress >= q.objective.count) status = 'ready';
      }
      return {
        id: q.id, giverId: q.giverId, giverName: giver.name, map: giver.map,
        name: q.name, intro: q.intro, description: q.description,
        activeText: q.activeText, readyText: q.readyText, doneText: q.doneText,
        objective: q.objective.event, itemId: q.objective.itemId || null,
        label: q.objective.label, count: q.objective.count,
        status, progress,
        completions: entry?.completions || 0,
        repeatable: !!q.repeatable, reward: q.reward
      };
    })
  };
}

/**
 * Registra la muerte de un monstruo para un jugador conectado: avanza sus misiones, guarda el
 * progreso (solo el campo sideQuests) y avisa al cliente.
 * @param {object} deps - { io, Character, player, socketId }
 */
export async function recordSideQuestKill({ io, Character, player, socketId }, npcTypeId) {
  if (!player || !player.sideQuests) return null;
  const result = applySideQuestKill(player.sideQuests, npcTypeId);
  if (!result.changed) return null;
  player.sideQuests = result.state;
  io.to(socketId).emit('side_quests_update', {
    ...sideQuestsSnapshot(result.state),
    progressed: result.updated.map(q => q.id),
    ready: result.ready.map(q => q.id)
  });
  try {
    await Character.updateOne({ _id: player.characterId }, { $set: { sideQuests: result.state } });
  } catch (error) {
    console.error('❌ Error al guardar el progreso de las misiones:', error);
  }
  return result;
}

/**
 * Al recoger `itemId` del suelo: datos de side_quests_update si avanza alguna misión 'collect' en curso
 * (progreso contado con el inventario de después), o null si no afecta a ninguna.
 */
export function collectPickupUpdate(state, itemId, inventory) {
  const s = normalizeSideQuests(state);
  const hit = SIDE_QUESTS.filter(q => isCollect(q) && q.objective.itemId === itemId && questStatus(s, q.id) === 'active');
  if (!hit.length) return null;
  const snap = sideQuestsSnapshot(s, inventory);
  return {
    ...snap,
    progressed: hit.map(q => q.id),
    ready: hit.filter(q => snap.quests.find(x => x.id === q.id)?.status === 'ready').map(q => q.id)
  };
}
