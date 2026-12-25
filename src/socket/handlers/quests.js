// ===== MISIONES SECUNDARIAS: aceptar y cobrar junto al NPC dador. Ver systems/SideQuests.js =====
import {
  acceptSideQuest, turnInSideQuest, getSideQuest, findNearbyQuestGiver,
  grantSideQuestReward, sideQuestsSnapshot, consumeQuestItems
} from '../../systems/SideQuests.js';

export default function registerQuestHandlers(socket, { characterAction, mapManager, syncInventory, acceptReportedInventory }) {
  const fail = (questId, reason) => socket.emit('side_quest_result', { success: false, questId, reason });

  // Hay que estar junto al dador de esa misión
  const nearGiver = (player, data) => {
    const quest = getSideQuest(data.questId);
    if (!quest) { fail(data.questId, 'Esa misión no existe'); return false; }
    const pos = player.position || {};
    if (!findNearbyQuestGiver(mapManager, player.map, pos.x, pos.y, quest.giverId)) {
      fail(quest.id, 'Tienes que estar junto a quien te dio el encargo');
      return false;
    }
    return quest;
  };

  socket.on('side_quest_accept', characterAction('side_quest_accept', async ({ player, character, pre: quest }) => {
    const r = acceptSideQuest(player.sideQuests, quest.id);
    if (!r.ok) return fail(quest.id, r.reason);
    player.sideQuests = r.state;
    character.sideQuests = r.state;
    character.markModified('sideQuests');
    return () => {
      socket.emit('side_quest_result', { success: true, action: 'accepted', questId: quest.id, name: quest.name });
      socket.emit('side_quests_update', sideQuestsSnapshot(r.state, character.inventory));
    };
  }, { before: nearGiver, onError: () => fail(null, 'Error del servidor') }));

  socket.on('side_quest_turn_in', characterAction('side_quest_turn_in', async ({ player, character, data, pre: quest }) => {
    const collect = quest.objective.event === 'collect';
    // Misión de reunir objetos: se parte del inventario más reciente que reporta el cliente (como tame_npc)
    if (collect && acceptReportedInventory) acceptReportedInventory(socket, player, character, data?.inventory);
    const r = turnInSideQuest(player.sideQuests, quest.id, character.inventory, character.equipment);
    if (!r.ok) {
      if (collect) syncInventory(socket.id, character);
      return fail(quest.id, r.reason);
    }
    if (collect) {
      consumeQuestItems(character.inventory, quest.objective.itemId, quest.objective.count);
      character.markModified('inventory');
    }
    const { exp, lostItems, skillPoints } = grantSideQuestReward(character, quest.reward);
    // En memoria antes de guardar: un segundo «cobrar» seguido ya ve la misión cobrada
    player.sideQuests = r.state;
    character.sideQuests = r.state;
    character.markModified('sideQuests');
    return () => {
      if (exp.levelUps.length > 0) {
        player.level = exp.currentLevel;
        player.maxHp = character.stats.maxHp;
        if (!player.isGhost && player.isAlive !== false) player.hp = character.stats.hp;
        socket.emit('level_up', {
          skillPoints: character.skillPoints ?? 0,
          levelsGained: exp.levelUps.length,
          newLevel: exp.currentLevel,
          currentExp: exp.currentExp,
          expForNext: exp.expForNext,
          newMaxHp: character.stats.maxHp,
          newMaxMana: character.stats.maxMana,
          newMaxStamina: character.stats.maxStamina,
          currentHp: character.stats.hp,
          currentMana: character.stats.mana,
          currentStamina: character.stats.stamina,
          newStats: exp.levelUps[exp.levelUps.length - 1].newStats,
          levelUpDetails: exp.levelUps
        });
      }
      socket.emit('stats_update', {
        experience: exp.currentExp, expForNext: exp.expForNext,
        gold: character.stats.gold, level: exp.currentLevel
      });
      if (quest.reward.items?.length || collect) syncInventory(socket.id, character);
      socket.emit('side_quest_result', {
        success: true, action: 'completed', questId: quest.id, name: quest.name,
        reward: quest.reward, lostItems,
        ...(quest.reward.skillPoints ? { skillPoints } : {}),
        ...(collect ? { consumed: { itemId: quest.objective.itemId, quantity: quest.objective.count } } : {})
      });
      socket.emit('side_quests_update', sideQuestsSnapshot(r.state, character.inventory));
    };
  }, { before: nearGiver, onError: () => fail(null, 'Error del servidor') }));
}
