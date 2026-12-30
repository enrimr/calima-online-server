// ===== PERSONAJE: estado que reporta el cliente, puntos de habilidad, mascota y facción =====
import { validateReportedStats, isDead } from '../../systems/HealthValidator.js';
import { mergeReportedSpells } from '../../systems/SpellRules.js';
import { filterEquipmentForClass } from '../../config/classes.js';
import { filterAccessorySlots } from '../../config/accessories.js';
import { settleArrows } from '../../systems/Ammo.js';
import { spendSkillPoint, tameAttemptExp } from '../../systems/SkillTraining.js';
import { isTameable, tameChance, TAME_RANGE, isWildHorse, horseTameSkill, horseTameChance, canClassTame, isWildSeahorse, isTritonRace, seahorseTameSkill } from '../../systems/Professions.js';
import { hasHorse, HORSE_ITEM, hasSeahorse, SEAHORSE_ITEM } from '../../systems/PoseState.js';
import { addToInventory } from '../../systems/TradeSystem.js';
import { checkFactionChange } from '../../systems/FactionRules.js';
import { GAME_CONFIG } from '../../config/gameConfig.js';
import { canTryHide, attemptHide, isHidden } from '../../systems/Hiding.js';

export default function registerCharacterHandlers(socket, ctx) {
  const {
    Character, connectedPlayers, adminLockedSockets, npcManager, guardSystem, petSystem,
    trainSkill, acceptReportedInventory, lockInventory, characterAction, io, revealPlayer
  } = ctx;

  // Guardado periódico del cliente: vida/maná/oro (con límites), estado, inventario, equipo y hechizos
  socket.on('update_stats', characterAction('update_stats', async ({ player, character, data }) => {
    // Actualizar stats (HP, Mana, Stamina, Level, Experience, Gold, etc.)
    if (data.stats) {
      // El cliente solo puede reportar vida, maná, aguante y oro, y con límites (ver HealthValidator).
      // Nivel, experiencia, máximos y atributos los decide el servidor.
      const reported = { ...data.stats };
      if (Date.now() < (player.inventoryLockUntil || 0)) delete reported.gold;
      const { stats, corrected } = validateReportedStats(player, character.stats, reported);
      Object.assign(character.stats, stats);
      player.maxHp = character.stats.maxHp;
      if (corrected) {
        console.warn(`⚠️ [${player.username}] stats reportados corregidos: hp ${reported.hp}→${stats.hp}, mana ${reported.mana}→${stats.mana}, oro ${reported.gold}→${stats.gold}, nivel ${reported.level}→${character.stats.level}`);
        const c = character.stats;
        const authoritative = {
          hp: c.hp, maxHp: c.maxHp, mana: c.mana, maxMana: c.maxMana, gold: c.gold,
          level: c.level, experience: c.experience, expForNext: character.getExpForNextLevel()
        };
        if ('hp' in stats) socket.emit('hp_corrected', { hp: c.hp, maxHp: c.maxHp });
        socket.emit('stats_update', authoritative);
      }
    }

    // Actualizar estado (isAlive, isMeditating, etc.)
    // (isAlive no: solo se muere por vida 0 y solo se revive con player_resurrect)
    if (data.state) {
      const { isAlive, ...state } = data.state;
      Object.assign(character.state, state);
    }
    if (isDead(player)) {
      character.stats.hp = 0;
    }

    // IMPORTANTE: Asegurar consistencia entre HP y estado isAlive
    // (player.hp puede ser ya 0 si el daño lo aplicó el servidor; lo que cuenta es el estado)
    const wasAliveBeforeUpdate = player.isAlive !== false && !player.isGhost;
    
    if (character.stats.hp <= 0) {
      character.stats.hp = 0;
      character.state.isAlive = false;
      
      // Si el jugador acaba de morir (transición de vivo a muerto)
      if (wasAliveBeforeUpdate) {
        console.log(`💀💀💀 ${player.username} ACABA DE MORIR - Limpiando NPCs...`);
        console.log(`  Estado anterior: hp=${player.hp}, isAlive=${player.isAlive}, isGhost=${player.isGhost}`);
        
        // Actualizar estado en memoria ANTES de limpiar
        player.hp = 0;
        player.isAlive = false;
        player.isGhost = true;
        player.meditation = null;
        player.shapeshift = null;
        
        console.log(`  Estado nuevo: hp=${player.hp}, isAlive=${player.isAlive}, isGhost=${player.isGhost}`);
        
        // Limpiar NPCs
        await npcManager.clearPlayerAsTarget(socket.id);

        // Justicia si le ha matado un guardia (reduce la criminalidad)
        const reduction = guardSystem.onPlayerDied(socket.id);
        if (reduction > 0) character.criminalStatus = player.criminalStatus;

        // Los demás del mapa lo ven morir (como en PvP); el propio cliente ya ha entrado en modo fantasma
        socket.to(player.map).emit('player_state_changed', {
          socketId: socket.id,
          username: player.username,
          isGhost: true,
          isAlive: false,
          hp: 0,
          reason: 'death'
        });

        console.log(`✅ Limpieza de NPCs completada para ${player.username}`);
      }
    }
    // (Un fantasma no revive por declarar vida: solo con player_resurrect)
    // Vida en memoria (la usan los guardias para elegir objetivo)
    if (character.stats.hp > 0 && player.isAlive !== false && !player.isGhost) {
      player.hp = character.stats.hp;
    }

    // Actualizar inventario completo
    // (objetos nuevos solo con origen válido; lo equipado tiene que estar en el inventario)
    const inventoryBefore = (character.inventory || []).map(i => ({ itemId: i.itemId, quantity: i.quantity }));
    const { equipment } = acceptReportedInventory(socket, player, character, data.inventory,
      data.equipment && typeof data.equipment === 'object' ? { ...data.equipment } : null);
    // Flechas disparadas que el cliente no ha descontado: se quitan aquí (systems/Ammo.js)
    if (Array.isArray(data.inventory)) {
      const ammo = settleArrows(player, inventoryBefore, character.inventory);
      if (ammo.forced) {
        console.warn(`⚠️ [${player.username}] ${ammo.forced} flechas disparadas sin descontar: se quitan`);
        character.inventory = ammo.inventory;
        character.markModified('inventory');
        socket.emit('inventory_sync', { inventory: ammo.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })) });
      }
    }

    // Actualizar equipamiento
    // (armadura pesada solo para las clases que pueden llevarla: config/classes.js canUseHeavyArmor)
    if (equipment) {
      const allowed = filterEquipmentForClass(character.class, equipment);
      if (allowed.removed.length) {
        console.warn(`⚠️ [${player.username}] su clase no puede equipar: ${allowed.removed.join(', ')}`);
        Object.assign(equipment, allowed.equipment);
        socket.emit('equipment_rejected', { items: allowed.removed, reason: 'Tu clase no puede llevar armadura pesada' });
      }
      // Anillo / amuleto / cinturón: solo accesorios únicos y cada uno en su hueco (config/accessories.js)
      const slots = filterAccessorySlots(equipment);
      if (slots.removed.length) {
        Object.assign(equipment, slots.equipment);
        socket.emit('equipment_rejected', { items: slots.removed, reason: 'Ese objeto no va en ese hueco' });
      }
      Object.assign(character.equipment, equipment);
      // El daño de los NPCs usa la armadura del jugador en memoria
      player.equipment = { ...(player.equipment || {}), ...equipment };
    }

    // Hechizos: el cliente no decide la lista. Solo se añade uno nuevo si en este mismo reporte
    // se ha gastado su libro (SPELLBOOK_X): no hay hechizos gratis (SpellRules.js)
    if (Array.isArray(data.spells)) {
      const merged = mergeReportedSpells({
        stored: character.spells, reported: data.spells,
        inventoryBefore, inventoryAfter: character.inventory, cls: character.class
      });
      if (merged.changed) { character.spells = merged.spells; character.markModified('spells'); }
      if (merged.learned.length) console.log(`📖 [${player.username}] aprende: ${merged.learned.join(', ')}`);
      if (merged.rejected.length) {
        console.warn(`⚠️ [${player.username}] hechizos sin libro descartados: ${merged.rejected.join(', ')}`);
        socket.emit('spells_sync', { spells: merged.spells });
      }
    }

    // Criminalidad: el cliente solo puede reducirla (decay con el tiempo); los aumentos los decide el servidor
    if (typeof data.criminalStatus === 'number' && data.criminalStatus < (character.criminalStatus || 0)) {
      character.criminalStatus = Math.max(0, Math.floor(data.criminalStatus));
      player.criminalStatus = character.criminalStatus;
    }

    // Actualizar skills
    // Solo skills conocidas, 0..100 y sin bajar lo ya entrenado (web y Godot envían las suyas)
    // Las skills que reporta el cliente (data.skills) se ignoran: todas las sube el servidor.
    // Profesiones: smith_craft, shop_buy/sell, craft_item y gather_attempt; el resto: SkillTraining.js
    // (puntos de habilidad con spend_skill_point, Navegación en player_move, Domar en tame_npc y con la mascota)

    // La posición la valida y guarda player_move; aquí se ignora la del cliente
    // (antes se aceptaba tal cual y servía para teletransportarse a cualquier mapa)
    if (data.position && player.position && player.map) {
      character.position = { x: player.position.x, y: player.position.y, map: player.map };
    }

    return () => {
      console.log(`💾 Estado guardado para ${player.username}: HP=${character.stats.hp}/${character.stats.maxHp}, Mana=${character.stats.mana}/${character.stats.maxMana}`);
      // Confirmar actualización
      socket.emit('stats_updated', { success: true });
    };
  }, {
    before: () => !adminLockedSockets.has(socket.id), // no pisar los cambios del admin
    onError: () => socket.emit('error', { message: 'Error al actualizar stats' })
  }));

  // Gastar un punto de habilidad (10 por nivel): +1 nivel a la skill. Lo decide el servidor con SUS puntos.
  socket.on('spend_skill_point', characterAction('spend_skill_point', ({ character, data }) => {
    const wanted = String(data?.['skill'] ?? '');
    const r = spendSkillPoint(character, wanted);
    const reply = () => socket.emit('skill_point_result', { success: r.ok, reason: r.reason, skill: wanted, level: r.level, skillPoints: r.skillPoints });
    if (!r.ok) return reply();
    character.markModified('skills');
    return reply;
  }));

  // 🐺 Domador: amansar un animal o bestia cercana. Si sale bien deja de atacarte;
  // si falla, el animal se revuelve. Domar lo sube el servidor con cada intento (training en tame_result).
  socket.on('tame_npc', characterAction('tame_npc', async ({ player, character, data, pre }) => {
    const instanceId = data.instanceId;
    const { npcData, npcType, name } = pre;
    const { instance } = npcData;
    const reply = (extra) => socket.emit('tame_result', { instanceId, ...extra });
    // Cada intento entrena Domar (menos si falla); se guarda antes de contestar
    const train = async (outcome) => {
      const exp = tameAttemptExp(outcome);
      if (!exp) return null;
      const t = trainSkill(character, 'TAMING', exp);
      await character.save();
      return t;
    };
    // Pirata, trampantojo, ladrón y bandido no doman nada (ni caballos ni otros animales)
    if (!canClassTame(character.class)) return reply({ success: false, horse: isWildHorse(npcType), reason: 'class_cannot', name });
    // 🐴 Caballo salvaje: no es mascota, pasa al inventario como «Caballo» (para cabalgar).
    // La Domar mínima depende de la clase y la raza (horseTameSkill).
    // 🌊 Caballito de mar: igual que el caballo, pero solo lo doma (y monta) un tritón
    const seahorse = isWildSeahorse(npcType);
    if (seahorse && !isTritonRace(character.appearance?.race)) return reply({ success: false, horse: true, mount: SEAHORSE_ITEM, reason: 'not_triton', name });
    if (isWildHorse(npcType) || seahorse) {
      const MOUNT = seahorse ? SEAHORSE_ITEM : HORSE_ITEM;
      const replyMount = (extra) => reply({ horse: true, mount: MOUNT, ...extra });
      // El caballo va al inventario: se parte del más reciente que reporta el cliente (como boat_build)
      acceptReportedInventory(socket, player, character, data.inventory);
      const level = npcType.stats?.level || 1;
      const taming = Math.max(0, Number(character.skills?.taming) || 0);
      const required = seahorse ? seahorseTameSkill(character.class) : horseTameSkill(character.class, character.appearance?.race);
      if ((seahorse ? hasSeahorse : hasHorse)(character.inventory)) return replyMount({ success: false, reason: 'has_horse', name });
      if (taming < required) return replyMount({ success: false, reason: 'low_skill', name, required, taming });
      const chance = horseTameChance(taming, required);
      if (Math.random() < chance) {
        if (!addToInventory(character.inventory, MOUNT, 1)) {
          return replyMount({ success: false, reason: 'inventory_full', name });
        }
        character.markModified('inventory');
        const training = await train({ success: true, level });
        await npcManager.removeForTaming(instanceId);
        // Que un update_stats que ya iba de camino no pise el caballo nuevo
        lockInventory?.(player);
        return replyMount({ success: true, itemId: MOUNT, name, level, required, chance, inventory: character.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })), training });
      }
      // Falla: el caballo cocea
      if (npcType.behavior?.retaliates || npcType.behavior?.hostile) {
        instance.target.type = 'player';
        instance.target.id = socket.id;
        instance.state.isInCombat = true;
      }
      return replyMount({ success: false, reason: 'failed', name, level, required, chance, training: await train({ reason: 'failed', level }) });
    }
    // Una mascota a la vez: hay que liberar la actual antes
    if (character.pet?.npcTypeId != null) {
      return reply({ success: false, reason: 'has_pet', name, pet: character.pet.name, training: await train({ reason: 'has_pet' }) });
    }
    // Solo cuenta el nivel guardado (el que mande el cliente se ignora)
    const taming = Math.max(0, Number(character.skills?.taming) || 0);
    const level = npcType.stats?.level || 1;
    if (Math.random() < tameChance(taming, level)) {
      const training = await train({ success: true, level });
      // El animal se une al jugador: el salvaje desaparece (y reaparecerá salvaje) y nace su mascota
      const at = { x: instance.position.x, y: instance.position.y, map: instance.position.map };
      const saved = { npcTypeId: npcType.npcTypeId, name, hp: npcType.stats?.maxHp || 30, faintedUntil: null };
      await Character.updateOne({ _id: player.characterId }, { $set: { pet: saved } });
      character.pet = saved;
      await npcManager.removeForTaming(instanceId);
      await petSystem.summon(socket.id, player, saved, at);
      reply({ success: true, name, level, pet: petSystem.describe(player.characterId, saved), training });
      petSystem.sendUpdate(socket.id, player.characterId, saved, { event: 'tamed' });
      return;
    }
    // Falla: el animal se revuelve contra ti
    if (npcType.behavior?.retaliates || npcType.behavior?.hostile) {
      instance.target.type = 'player';
      instance.target.id = socket.id;
      instance.state.isInCombat = true;
    }
    reply({ success: false, reason: 'failed', name, level, training: await train({ reason: 'failed', level }) });
  }, {
    // Comprobaciones sin BD: NPC vivo, domable, cerca y sin dueño
    before: (player, data) => {
      const instanceId = data.instanceId;
      const npcData = npcManager.activeNPCs.get(instanceId);
      const fail = (extra) => (socket.emit('tame_result', { instanceId, success: false, ...extra }), false);
      if (!npcData || npcData.instance.state?.isAlive === false || npcData.instance.state?.hp <= 0) return fail({ reason: 'not_found' });
      if (player.hp <= 0 || player.isGhost) return fail({ reason: 'dead' });
      const { instance, npcType } = npcData;
      const name = npcType.name;
      if (!isTameable(npcType)) return fail({ reason: 'not_tameable', name });
      const pos = player.position || {};
      if (pos.map != null && instance.position.map != null && String(pos.map) !== String(instance.position.map)) return fail({ reason: 'too_far', name });
      const dist = Math.max(Math.abs((pos.x ?? 1e9) - instance.position.x), Math.abs((pos.y ?? 1e9) - instance.position.y));
      if (dist > TAME_RANGE) return fail({ reason: 'too_far', name });
      if (npcData.isPet) return fail({ reason: 'is_pet', name, owner: npcData.ownerName });
      return { npcData, npcType, name };
    }
  }));

  // 🥷 Ocultarse: {} → 'hide_result' {success, hidden, reason?, durationMs?, until?, chance?}.
  // Si ya estás oculto, vuelves a ser visible. Ocultarse (stealth) sube con puntos de habilidad.
  socket.on('hide', characterAction('hide', ({ player, character }) => {
    const skill = Math.max(0, Number(character.skills?.stealth) || 0);
    const r = attemptHide(player, skill);
    if (r.success) io.to(player.map).emit('player_hidden', { socketId: socket.id, hidden: true });
    socket.emit('hide_result', {
      success: r.success, hidden: r.success, chance: r.chance,
      ...(r.success ? { durationMs: r.durationMs, until: r.until } : { reason: 'failed' })
    });
  }, {
    before: (player) => {
      if (isHidden(player)) {
        revealPlayer(socket.id, 'manual');
        socket.emit('hide_result', { success: true, hidden: false, reason: 'manual' });
        return false;
      }
      const check = canTryHide(player);
      if (!check.ok) { socket.emit('hide_result', { success: false, hidden: false, reason: check.reason }); return false; }
      return true;
    }
  }));

  // Liberar la mascota: se va para siempre y puedes domar otra
  socket.on('release_pet', async () => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      await petSystem.release(player.characterId);
      socket.emit('pet_update', { pet: null, event: 'released' });
    } catch (err) {
      console.error('Error en release_pet:', err);
    }
  });

  // Cambiar de facción: {faction} ∈ GAME_CONFIG.factions.allowed. Las reglas (nivel, oro,
  // criminalidad, abandonar antes) están en systems/FactionRules.js y se cobra el oro aquí.
  // Responde 'faction_changed' {success, faction, gold, cost, message} y avisa al mapa con
  // 'player_faction_changed'.
  socket.on('set_faction', characterAction('set_faction', ({ player, character, data }) => {
    const faction = String(data.faction || '').toLowerCase();
    const check = checkFactionChange({
      faction: character.faction || player.faction,
      level: character.stats.level,
      gold: character.stats.gold,
      criminalStatus: Math.max(player.criminalStatus || 0, character.criminalStatus || 0)
    }, faction, GAME_CONFIG.factions);
    if (!check.ok) {
      return socket.emit('faction_changed', {
        success: false, faction: character.faction || player.faction,
        gold: character.stats.gold, message: check.message
      });
    }
    character.faction = faction;
    character.stats.gold = Math.max(0, (character.stats.gold || 0) - check.cost);
    return () => {
      player.faction = faction;
      socket.emit('faction_changed', {
        success: true, faction, gold: character.stats.gold, cost: check.cost, message: check.message
      });
      socket.to(player.map).emit('player_faction_changed', { socketId: socket.id, faction });
    };
  }, {
    onError: (error, player) => socket.emit('faction_changed', { success: false, faction: player.faction, message: 'Error guardando la facción' })
  }));
}
