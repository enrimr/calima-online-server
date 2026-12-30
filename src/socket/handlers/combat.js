// ===== COMBATE: PvP, NPCs, bots, hechizos de estado y resurrección =====
import { animalCrimePoints } from '../../data/onlineSpawns.js';
import { findNearbyPriest } from '../../systems/PriestCheck.js';
import { findNearbyBonfire, bonfireAction, bonfireRecord } from '../../systems/Bonfire.js';
import { isBotSocketId } from '../../systems/BotManager.js';
import { isDead } from '../../systems/HealthValidator.js';
import { STATUS_SPELLS } from '../../systems/StatusEffects.js';
import { pvpAllowed } from '../../systems/PvpEvent.js';
import { effectiveStats } from '../../config/accessories.js';
import { playerMeleeDamage, spellDamage, applyNpcDefense, weaponBonus, applyArmor, attackAttributeBonus } from '../../config/balance.js';
import { equipmentAffixes } from '../../data/itemRarity.js';
import { outOfAttackRange, xy, resolveAttackType, attackRange, ATTACK_RANGE } from '../../systems/AttackRange.js';
import { chargeSpell, refundSpell } from '../../systems/SpellRules.js';
import { isAnimalSpell, isAnimalCarer } from '../../systems/AnimalCare.js';
import { applyPlayerDamage, defenderFromMemory } from '../../systems/PlayerDamage.js';
import { useArrow } from '../../systems/Ammo.js';
import { isHidden } from '../../systems/Hiding.js';
import { positionFrom } from '../../systems/NeighborView.js';

// Cadencia mínima entre golpes PvP: el cliente espera 1,5 s; el servidor rechaza ráfagas (margen para la latencia)
const PVP_ATTACK_MIN_INTERVAL_MS = 700;
// Límite general: 10 ataques por segundo (ventana deslizante)
const RATE_LIMIT_WINDOW = 1000;
const MAX_ATTACKS_PER_WINDOW = 10;

function tooManyAttacks(attacker, now) {
  attacker.recentAttacks = (attacker.recentAttacks || []).filter(t => (now - t) < RATE_LIMIT_WINDOW);
  return attacker.recentAttacks.length >= MAX_ATTACKS_PER_WINDOW;
}

export default function registerCombatHandlers(socket, ctx) {
  const {
    io, Character, connectedPlayers, npcManager, mapManager, guardSystem, statusEffects,
    botManager, pvpEvent, characterAction, revealPlayer
  } = ctx;

  // ===== COMBAT PVP SYSTEM =====

  // Ataque entre jugadores
  socket.on('player_attack', async (data) => {
    try {
      const attacker = connectedPlayers.get(socket.id);
      if (!attacker) {
        console.error('❌ Atacante no encontrado:', socket.id);
        return;
      }

      const { targetSocketId, weaponType, position } = data;
      // 🥷 Atacar te descubre
      revealPlayer(socket.id, 'attack');
      
      console.log(`\n⚔️ ===== INTENTO DE ATAQUE PVP =====`);
      console.log(`Atacante: ${attacker.username} (${socket.id})`);
      console.log(`Objetivo: ${targetSocketId}`);
      console.log(`Tipo de arma: ${weaponType}`);
      console.log(`Posición atacante: (${attacker.position?.x}, ${attacker.position?.y})`);

      // Objetivo bot del servidor
      if (isBotSocketId(targetSocketId)) {
        attackBot(socket, attacker, data).catch(err => console.error('Error en ataque a bot:', err));
        return;
      }

      // Validar que el objetivo existe
      const defender = connectedPlayers.get(targetSocketId);
      if (!defender) {
        console.error('❌ Defensor no encontrado:', targetSocketId);
        socket.emit('player_attack_result', {
          success: false,
          reason: 'Jugador objetivo no encontrado'
        });
        return;
      }
      
      console.log(`Defensor: ${defender.username} en (${defender.position.x}, ${defender.position.y})`);

      // Mismo mapa o mapa contiguo (mundo continuo: se ve y se ataca a través del borde)
      const getMap = (id) => mapManager?.getMap(id);
      const defenderPos = positionFrom(attacker.map, defender.position, defender.map, getMap);
      if (!defenderPos) {
        console.error('❌ Jugadores en mapas diferentes');
        socket.emit('player_attack_result', {
          success: false,
          reason: 'El jugador objetivo está en otro mapa'
        });
        return;
      }

      // Validar que el atacante está vivo
      if (attacker.hp <= 0 || attacker.isGhost) {
        socket.emit('player_attack_result', {
          success: false,
          reason: 'No puedes atacar estando muerto'
        });
        return;
      }

      // Validar que el defensor está vivo (no atacar fantasmas)
      if (defender.hp <= 0 || defender.isGhost) {
        socket.emit('player_attack_result', {
          success: false,
          reason: 'No puedes atacar a un fantasma'
        });
        return;
      }

      // 🥷 A un jugador oculto no se le ve
      if (isHidden(defender)) {
        socket.emit('player_attack_result', { success: false, reason: 'No ves a ese jugador' });
        return;
      }

      // Cadencia: el cliente espera 1,5 s entre golpes; el servidor rechaza ráfagas (margen para la latencia)
      const nowMs = Date.now();
      if (attacker.lastPvpAttackAt && nowMs - attacker.lastPvpAttackAt < PVP_ATTACK_MIN_INTERVAL_MS) {
        socket.emit('player_attack_result', { success: false, reason: 'Demasiado rápido' });
        return;
      }
      attacker.lastPvpAttackAt = nowMs;

      // Ciudades = zona segura para todos, salvo evento «todos contra todos» activo
      const pvpRuleFor = (mapId) => pvpAllowed({
        mapId,
        isSafeZone: !!(mapId && mapManager?.isSafeZone(mapId)),
        event: pvpEvent
      });
      // A través del borde valen las reglas de los dos mapas (no se pega a quien está en una ciudad)
      let pvpRule = pvpRuleFor(attacker.map);
      if (pvpRule.allowed && defender.map !== attacker.map) {
        const other = pvpRuleFor(defender.map);
        if (!other.allowed) pvpRule = other;
      }
      if (!pvpRule.allowed) {
        socket.emit('player_attack_result', { success: false, reason: pvpRule.reason, safeZone: true });
        return;
      }

      // Máximo 10 ataques por segundo (ventana deslizante)
      const now = Date.now();
      if (tooManyAttacks(attacker, now)) {
        socket.emit('player_attack_result', {
          success: false,
          reason: 'Demasiados ataques, espera un momento'
        });
        return;
      }

      // Validar rango de ataque (a distancia solo con arco equipado según el servidor)
      const pvpWt = playerAttackType(attacker, data);
      if (outOfAttackRange(xy(attacker.position), xy(defenderPos), pvpWt, 0, attacker.equipment?.weapon)) {
        socket.emit('player_attack_result', {
          success: false,
          reason: 'Objetivo fuera de rango'
        });
        return;
      }

      // ✅ Todas las validaciones pasadas - procesar ataque
      console.log(`✅ Validaciones completadas - procesando ataque`);

      // Registrar este ataque en el rate limiter
      attacker.recentAttacks.push(now);

      // Calcular daño (servidor autoritario)
      // Solo el atacante va a la BD (se le cobra maná/flechas y se guarda su criminalidad);
      // el defensor se toma de memoria: sus datos ya están en connectedPlayers
      const defenderCharacter = defenderFromMemory(defender);
      const attackerCharacter = await Character.findById(attacker.characterId);

      if (!attackerCharacter) {
        console.error('❌ Error al cargar personajes para combate');
        return;
      }

      // Hechizo conocido + maná / flecha disponible (los decide el servidor)
      const pvpCost = await payAttackCost(attacker, data, pvpWt, attackerCharacter);
      if (!pvpCost.ok) {
        attacker.recentAttacks.pop();
        socket.emit('player_attack_result', { success: false, reason: pvpCost.reason, ...pvpCost.extra });
        return;
      }

      console.log(`📊 Stats del atacante: Nivel ${attackerCharacter.stats.level}, HP ${attackerCharacter.stats.hp}/${attackerCharacter.stats.maxHp}`);
      console.log(`📊 Stats del defensor: Nivel ${defenderCharacter.stats.level}, HP ${defenderCharacter.stats.hp}/${defenderCharacter.stats.maxHp}`);

      // Cálculo de daño base (10-20 + nivel*2) + atributo: Fuerza (cuerpo a cuerpo) o Agilidad (flechas)
      // + bonus de los accesorios únicos equipados (anillos, amuletos, cinturones)
      const attackerStats = effectiveStats(attackerCharacter.stats, attackerCharacter.equipment);
      let baseDamage = 10 + Math.floor(Math.random() * 11);
      baseDamage += attackerStats.level * 2;
      // Hechizos ofensivos (clientes Godot/web): daño según el hechizo (SpellTypes.js del web) + Inteligencia
      const spellHit = data.spellId ? spellDamage(data.spellId, attackerStats.level, Math.random, attackerStats) : null;
      if (spellHit !== null) baseDamage = spellHit;
      else baseDamage += attackAttributeBonus(attackerStats, pvpWt === 'ranged' ? 'ranged' : 'melee');

      // Bonus de arma equipada
      // (mismo bonus por arma que en PvE: config/balance.js WEAPON_BONUS; los hechizos no lo suman)
      if (spellHit === null && attackerCharacter.equipment && attackerCharacter.equipment.weapon) {
        baseDamage += weaponBonus(attackerCharacter.equipment.weapon);
      }
      baseDamage = Math.max(1, baseDamage);

      // Armadura y clase del defensor (igual que el daño de los NPCs: config/balance.js applyArmor)
      const finalDamage = applyArmor(baseDamage, defenderCharacter.equipment, defenderCharacter.class);
      console.log(`💥 Daño final calculado: ${finalDamage} (bruto ${baseDamage}, tras armadura)`);

      // Otro golpe pudo matarlo mientras se leía la BD: no se muere dos veces
      if (defender.isGhost || defender.hp <= 0) {
        socket.emit('player_attack_result', { success: false, reason: 'No puedes atacar a un fantasma' });
        return;
      }

      const oldHp = defender.hp;
      // Aplicar daño al defensor: resta atómica en la BD (varios golpes a la vez no se pisan)
      const hit = await applyPlayerDamage(Character, defender.characterId, finalDamage);
      if (!hit.ok) {
        socket.emit('player_attack_result', { success: false, reason: 'No puedes atacar a un fantasma' });
        return;
      }
      const targetDied = hit.died;
      console.log(`❤️ HP del defensor: → ${hit.hp} (${targetDied ? '💀 MUERTO' : 'VIVO'})`);

      // Actualizar HP en connectedPlayers (sin revivir a quien otro golpe ya mató)
      if (!defender.isGhost) {
        defender.hp = hit.hp;
        defender.isAlive = !targetDied;
        defender.isGhost = targetDied;
      }

      // Sistema de criminalidad
      let criminalityGained = 0;
      const CRIMINAL_THRESHOLD = 50;
      const CRIMINAL_POINTS_PER_ATTACK = 10;
      const CRIMINAL_POINTS_PER_KILL = 20;

      // Si el defensor no es criminal, el atacante gana puntos criminales
      // Durante el evento «todos contra todos» en la ciudad no se gana criminalidad
      const defenderCriminalStatus = defenderCharacter.criminalStatus || 0;
      if (!pvpRule.inEvent && defenderCriminalStatus < CRIMINAL_THRESHOLD) {
        criminalityGained = CRIMINAL_POINTS_PER_ATTACK;
        
        if (targetDied) {
          criminalityGained += CRIMINAL_POINTS_PER_KILL;
        }

        attackerCharacter.criminalStatus = (attackerCharacter.criminalStatus || 0) + criminalityGained;
        attacker.criminalStatus = attackerCharacter.criminalStatus;
        await attackerCharacter.save();

        console.log(`⚖️ ${attacker.username} ganó ${criminalityGained} puntos criminales (total: ${attacker.criminalStatus})`);
      }

      // Enviar resultado al atacante
      console.log(`📤 Enviando player_attack_result a atacante (${attacker.username})`);
      socket.emit('player_attack_result', {
        success: true,
        targetSocketId: targetSocketId,
        targetUsername: defender.username,
        damage: finalDamage,
        targetNewHp: defender.hp,
        targetDied: targetDied,
        criminalityGained: criminalityGained
      });

      // Enviar evento al defensor
      console.log(`📤 Enviando player_attacked a defensor (${defender.username})`);
      io.to(targetSocketId).emit('player_attacked', {
        attackerSocketId: socket.id,
        attackerUsername: attacker.username,
        damage: finalDamage,
        newHp: defender.hp,
        died: targetDied
      });

      // Broadcast a espectadores en el mismo mapa
      console.log(`📤 Broadcasting combat_action a espectadores en ${attacker.map}`);
      const combatAction = {
        attackerSocketId: socket.id,
        attackerUsername: attacker.username,
        targetSocketId: targetSocketId,
        targetUsername: defender.username,
        damage: finalDamage,
        attackType: pvpWt
      };
      socket.to(attacker.map).emit('combat_action', combatAction);
      // A través del borde: también lo ven los del mapa del defensor
      if (defender.map !== attacker.map) socket.to(defender.map).emit('combat_action', combatAction);

      console.log(`✅ ⚔️ PvP COMPLETADO: ${attacker.username} atacó a ${defender.username} (${finalDamage} daño, HP: ${oldHp}→${defender.hp})`);
      console.log(`===================================\n`);

      // Si el defensor murió, notificar a todos los jugadores en el mapa
      if (targetDied) {
        console.log(`💀 ${defender.username} fue matado por ${attacker.username}`);
        
        // IMPORTANTE: Limpiar al jugador muerto como objetivo de todos los NPCs
        await npcManager.clearPlayerAsTarget(targetSocketId);
        
        // Broadcast cambio de estado a todos en el mapa (incluyendo al defensor)
        io.to(defender.map).emit('player_state_changed', {
          socketId: targetSocketId,
          username: defender.username,
          isGhost: true,
          isAlive: false,
          hp: 0,
          reason: 'death',
          killedBy: attacker.username
        });
        
        console.log(`📤 Broadcasting player_state_changed (muerte) a jugadores en ${defender.map}`);
      }

    } catch (error) {
      console.error('Error en player_attack:', error);
      socket.emit('player_attack_result', {
        success: false,
        reason: 'Error del servidor al procesar ataque'
      });
    }
  });

  socket.on('attack_npc', async (data) => {
    try {
      const attacker = connectedPlayers.get(socket.id);
      if (!attacker) {
        console.error('❌ Atacante no encontrado:', socket.id);
        return;
      }

      const { instanceId, weaponType, position } = data;
      revealPlayer(socket.id, 'attack');
      if (npcManager.activeNPCs.get(instanceId)?.isPet) {
        socket.emit('attack_npc_result', { success: false, instanceId, isPet: true, reason: 'No puedes atacar a la mascota de un jugador' });
        return;
      }
      // La mascota del Domador ataca lo mismo que su dueño
      attacker.lastAttackedNpc = { instanceId, at: Date.now() };
      const isGuard = guardSystem.isGuard(instanceId);
      
      console.log(`\n⚔️ ===== ATAQUE A NPC =====`);
      console.log(`Atacante: ${attacker.username} (${socket.id})`);
      console.log(`NPC: ${instanceId}`);
      console.log(`Tipo de arma: ${weaponType}`);

      // Rango desde la posición del servidor (los guardias lo validan en GuardSystem)
      // (en un mapa contiguo: su posición pasada a las coordenadas del mapa del atacante)
      const rawNpcPos = npcManager.activeNPCs.get(instanceId)?.instance?.position;
      const npcPos = rawNpcPos && (positionFrom(attacker.map, rawNpcPos, rawNpcPos.map, (id) => mapManager?.getMap(id)) || rawNpcPos);
      const npcWt = playerAttackType(attacker, data);
      if (!isGuard && npcPos && outOfAttackRange({ ...attacker.position, map: attacker.map }, npcPos, npcWt, 1, attacker.equipment?.weapon)) {
        socket.emit('attack_npc_result', { success: false, instanceId, outOfRange: true, reason: 'Objetivo fuera de rango', message: 'Objetivo fuera de rango' });
        return;
      }

      // Validar que el atacante está vivo
      if (attacker.hp <= 0 || attacker.isGhost) {
        socket.emit('attack_npc_result', {
          success: false,
          reason: 'No puedes atacar estando muerto'
        });
        return;
      }

      // Máximo 10 ataques por segundo (ventana deslizante)
      const now = Date.now();
      if (tooManyAttacks(attacker, now)) {
        socket.emit('attack_npc_result', {
          success: false,
          reason: 'Demasiados ataques, espera un momento'
        });
        return;
      }
      
      // Registrar este ataque
      attacker.recentAttacks.push(now);

      // Cargar stats del atacante para calcular daño
      const attackerCharacter = await Character.findById(attacker.characterId);
      if (!attackerCharacter) {
        console.error('❌ Error al cargar personaje atacante');
        return;
      }

      // Hechizo conocido + maná / flecha disponible (los decide el servidor)
      const npcCost = await payAttackCost(attacker, data, npcWt, attackerCharacter);
      if (!npcCost.ok) {
        socket.emit('attack_npc_result', { success: false, instanceId, reason: npcCost.reason, message: npcCost.reason, ...npcCost.extra });
        return;
      }

      // Calcular daño (config/balance.js): 10-20 + 2/nivel + bonus del arma
      const weaponId = attackerCharacter.equipment && attackerCharacter.equipment.weapon;
      // + Fuerza (cuerpo a cuerpo) o Agilidad (flechas) del personaje
      const npcAttackerStats = effectiveStats(attackerCharacter.stats, attackerCharacter.equipment); // + accesorios únicos
      let baseDamage = playerMeleeDamage(attackerCharacter.stats.level, weaponId, Math.random, npcAttackerStats, { ranged: npcWt === 'ranged' });
      // Fuerza de los objetos con rareza (data/itemRarity.js)
      baseDamage += equipmentAffixes(attackerCharacter.equipment).str;
      // Hechizos ofensivos (clientes Godot/web): daño según el hechizo (SpellTypes.js del web)
      const spellHit = data.spellId ? spellDamage(data.spellId, attackerCharacter.stats.level, Math.random, npcAttackerStats) : null;
      if (spellHit !== null) baseDamage = spellHit;

      // Defensa y esquiva del monstruo (los guardias tienen sus propias reglas en GuardSystem)
      const targetStats = isGuard ? null : npcManager.activeNPCs.get(instanceId)?.npcType?.stats;
      const defended = targetStats
        ? applyNpcDefense(baseDamage, targetStats, { level: attackerCharacter.stats.level, magic: spellHit !== null })
        : { damage: baseDamage, missed: false };
      const finalDamage = defended.damage;
      const missed = defended.missed;
      console.log(`💥 Daño calculado: ${finalDamage} (bruto ${baseDamage}${missed ? ', esquivado' : ''})`);

      // Guardias de ciudad (los gestiona GuardSystem, no NPCManager)
      if (isGuard) {
        const r = guardSystem.damageGuard(instanceId, socket.id, finalDamage, npcWt,
          npcWt === 'ranged' ? attackRange('ranged', weaponId) - ATTACK_RANGE.ranged : 0);
        socket.emit('attack_npc_result', r.success
          ? { success: true, instanceId, isGuard: true, damage: finalDamage, npcHp: r.hp, npcMaxHp: r.maxHp, npcDied: r.died }
          : { success: false, instanceId, isGuard: true, reason: r.reason, message: r.reason });
        return;
      }

      // Delegar al NPCManager para aplicar el daño
      const targetType = npcManager.activeNPCs.get(instanceId)?.npcType;
      const result = await npcManager.damageNPC(
        instanceId,
        socket.id,
        attacker.username,
        finalDamage,
        missed ? { missed: true } : {}
      );

      if (!result.success) {
        socket.emit('attack_npc_result', {
          success: false,
          instanceId,
          // El cliente quita el NPC si ya no existe/está muerto (evita "cadáveres" visibles)
          npcGone: true,
          reason: result.reason
        });
        return;
      }

      // Pegar a un animal dentro de una ciudad sube la criminalidad
      let criminalityGained = 0;
      const npcType = targetType;
      const inCity = !!(attacker.map && mapManager.isSafeZone(attacker.map));
      criminalityGained = animalCrimePoints(npcType, inCity, result.died);
      if (criminalityGained > 0) {
        attackerCharacter.criminalStatus = (attackerCharacter.criminalStatus || 0) + criminalityGained;
        attacker.criminalStatus = attackerCharacter.criminalStatus;
        await Character.updateOne({ _id: attackerCharacter._id }, { $set: { criminalStatus: attacker.criminalStatus } });
        console.log(`⚖️ ${attacker.username} ganó ${criminalityGained} puntos criminales por atacar un animal en la ciudad`);
      }

      // Enviar resultado al atacante
      socket.emit('attack_npc_result', {
        success: true,
        instanceId,
        damage: finalDamage,
        missed,
        npcHp: result.newHp,
        npcMaxHp: result.maxHp,
        npcDied: result.died,
        criminalityGained,
        criminalStatus: attacker.criminalStatus || 0
      });

      console.log(`✅ ⚔️ Ataque a NPC completado: ${attacker.username} atacó (${finalDamage} daño)`);
      console.log(`===================================\n`);

    } catch (error) {
      console.error('Error en attack_npc:', error);
      socket.emit('attack_npc_result', {
        success: false,
        reason: 'Error del servidor'
      });
    }
  });

  // Hechizos de estado sobre NPCs (Paralizar / Envenenar): el servidor aplica el efecto
  socket.on('cast_status_spell', async (data) => {
    try {
      const id = String(data && data.instanceId);
      const spellId = data && data.spellId;
      const caster = connectedPlayers.get(socket.id);
      // 🐑 Hechizos del Pastor sobre animales (systems/AnimalCare.js): no revelan ni son ataques
      if (caster && isAnimalSpell(spellId)) {
        if (!isAnimalCarer(caster)) {
          socket.emit('animal_care_result', { success: false, instanceId: id, spellId, message: 'Solo un Pastor sabe hacer eso' });
          return;
        }
        const charge = await chargeSpell(Character, caster, spellId);
        if (!charge.ok) {
          socket.emit('animal_care_result', { success: false, instanceId: id, spellId, message: charge.reason, spellRejected: spellId,
            ...(charge.mana !== undefined ? { mana: charge.mana } : {}) });
          return;
        }
        const result = await npcManager.tendAnimal(id, caster, spellId);
        if (!result.success) await refundSpell(Character, caster, spellId);
        socket.emit('animal_care_result', { ...result, instanceId: id, spellId, message: result.reason,
          ...(result.success ? { mana: charge.mana } : {}) });
        return;
      }
      if (caster) revealPlayer(socket.id, 'attack');
      if (!caster || !STATUS_SPELLS[spellId]) {
        socket.emit('attack_npc_result', { success: false, instanceId: id, message: 'Hechizo desconocido' });
        return;
      }
      // Conocido, sin enfriamiento y con maná (se devuelve si no llega a aplicarse)
      const charge = await chargeSpell(Character, caster, spellId);
      if (!charge.ok) {
        socket.emit('attack_npc_result', { success: false, instanceId: id, message: charge.reason, spellRejected: spellId,
          ...(charge.mana !== undefined ? { mana: charge.mana } : {}) });
        return;
      }
      const result = guardSystem.isGuard(id)
        ? guardSystem.castStatus(id, socket.id, STATUS_SPELLS[data && data.spellId])
        : await statusEffects.castOnNPC(socket.id, id, data && data.spellId);
      if (!result.success) {
        await refundSpell(Character, caster, spellId);
        socket.emit('attack_npc_result', {
          success: false, instanceId: id, message: result.reason,
          npcGone: result.reason === 'NPC no encontrado'
        });
      }
    } catch (error) {
      console.error('Error en cast_status_spell:', error);
    }
  });

  // Curar estados del jugador (Antídoto / Poción Verde)
  socket.on('cure_status', (data) => {
    statusEffects.curePlayer(socket.id, (data && data.effect) || 'poisoned');
  });

  // Resucitar junto a un sacerdote (NPC): vida al máximo y vuelve a estar vivo
  socket.on('player_resurrect', characterAction('player_resurrect', async ({ player, character }) => {
    console.log(`\n⛪ ===== SOLICITUD DE RESURRECCIÓN =====`);
    console.log(`Jugador: ${player.username} (${socket.id})`);
    console.log(`Estado actual: isGhost=${player.isGhost}, hp=${player.hp}/${player.maxHp}`);

    // Muerto si lo dice la BD o la memoria (el daño del servidor puede no haberse guardado aún)
    if (character.stats.hp > 0 && character.state.isAlive && !isDead(player)) {
      console.log('❌ Jugador ya está vivo, rechazando resurrección');
      return socket.emit('resurrect_result', { success: false, reason: 'Ya estás vivo' });
    }

    // Solo se resucita junto a un sacerdote (no desde cualquier sitio con un cliente trucado)
    const pos = player.position || {};
    const priest = findNearbyPriest(mapManager, player.map, pos.x, pos.y);
    if (!priest) {
      console.log(`❌ ${player.username} pidió resucitar lejos de un sacerdote (${player.map} ${pos.x},${pos.y})`);
      return socket.emit('resurrect_result', { success: false, reason: 'Debes estar junto a un sacerdote para resucitar' });
    }

    // Muerte que el servidor aún no había procesado (el cliente no llegó a reportar vida 0)
    if (!player.isGhost) {
      player.isAlive = false;
      player.isGhost = true;
      await npcManager.clearPlayerAsTarget(socket.id);
      if (guardSystem.onPlayerDied(socket.id) > 0) character.criminalStatus = player.criminalStatus;
    }

    // Resucitar: restaurar HP y estado
    character.stats.hp = character.stats.maxHp;
    character.state.isAlive = true;

    return () => {
      player.hp = character.stats.hp;
      player.isAlive = true;
      player.isGhost = false;
      player.deathHandled = false;
      console.log(`⛪ ${player.username} resucitado: HP=${player.hp}/${player.maxHp}`);

      socket.emit('resurrect_result', { success: true, hp: player.hp, maxHp: player.maxHp });

      // Cambio de estado a todos en el mapa y también al propio jugador
      const stateChangeData = {
        socketId: socket.id,
        username: player.username,
        isGhost: false,
        isAlive: true,
        hp: player.hp,
        maxHp: player.maxHp,
        reason: 'resurrection'
      };
      socket.to(player.map).emit('player_state_changed', stateChangeData);
      socket.emit('player_state_changed', stateChangeData);
      console.log(`✅ ⛪ RESURRECCIÓN COMPLETADA`);
    };
  }, {
    onError: () => socket.emit('resurrect_result', { success: false, reason: 'Error del servidor' })
  }));

  // Hoguera: descansar (vivo) o reavivar en tu hoguera (fantasma). Ver systems/Bonfire.js
  socket.on('bonfire_use', characterAction('bonfire_use', async ({ player, character }) => {
    const pos = player.position || {};
    const bonfire = findNearbyBonfire(mapManager, player.map, pos.x, pos.y);
    const ghost = !!player.isGhost || character.state.isAlive === false || isDead(player);
    const r = bonfireAction({ bonfire, isGhost: ghost, attunedId: character.bonfire?.id });
    if (!r.ok) return socket.emit('bonfire_result', { success: false, reason: r.reason });

    if (r.action === 'rekindle' && !player.isGhost) {
      // Muerte que el servidor aún no había procesado
      player.isAlive = false;
      player.isGhost = true;
      await npcManager.clearPlayerAsTarget(socket.id);
      if (guardSystem.onPlayerDied(socket.id) > 0) character.criminalStatus = player.criminalStatus;
    }
    character.bonfire = bonfireRecord(bonfire, player.map);
    character.stats.hp = character.stats.maxHp;
    character.stats.mana = character.stats.maxMana;
    character.state.isAlive = true;
    character.markModified('bonfire');

    return () => {
      player.hp = character.stats.hp;
      player.mana = character.stats.mana;
      player.isAlive = true;
      player.isGhost = false;
      player.deathHandled = false;
      if (r.action === 'rest') {
        statusEffects.curePlayer(socket.id, 'poisoned');
        // 🔥 Se sienta junto al fuego (pose «rest»): los demás lo ven hasta que se mueva
        player.pose = 'rest';
        socket.to(player.map).emit('player_pose', { socketId: socket.id, pose: 'rest' });
      }
      socket.emit('bonfire_result', {
        success: true, action: r.action, bonfire: character.bonfire.toObject?.() || character.bonfire,
        hp: player.hp, maxHp: player.maxHp, mana: character.stats.mana, maxMana: character.stats.maxMana
      });
      if (r.action === 'rekindle') {
        const stateChangeData = {
          socketId: socket.id, username: player.username, isGhost: false, isAlive: true,
          hp: player.hp, maxHp: player.maxHp, reason: 'bonfire'
        };
        socket.to(player.map).emit('player_state_changed', stateChangeData);
        socket.emit('player_state_changed', stateChangeData);
      }
    };
  }, {
    onError: () => socket.emit('bonfire_result', { success: false, reason: 'Error del servidor' })
  }));

  // Ataque de un jugador a un bot del servidor (sin criminalidad: los bots son de práctica)
  async function attackBot(socket, attacker, data) {
    const { targetSocketId, weaponType, position } = data;
    const bot = botManager.get(targetSocketId);
    const fail = (reason) => socket.emit('player_attack_result', { success: false, reason });
    if (!bot || !bot.active) return fail('Jugador objetivo no encontrado');
    if (bot.map !== attacker.map) return fail('El jugador objetivo está en otro mapa');
    if (attacker.hp <= 0 || attacker.isGhost) return fail('No puedes atacar estando muerto');
    if (!bot.isAlive) return fail('No puedes atacar a un fantasma');
    if ((bot.map && bot.map !== attacker.map) ||
        outOfAttackRange(xy(attacker.position), { x: bot.x, y: bot.y }, playerAttackType(attacker, data), 1, attacker.equipment?.weapon)) return fail('Objetivo fuera de rango');
    const attackerCharacter = await Character.findById(attacker.characterId);
    if (!attackerCharacter) return fail('Personaje no encontrado');
    const cost = await payAttackCost(attacker, data, playerAttackType(attacker, data), attackerCharacter);
    if (!cost.ok) return socket.emit('player_attack_result', { success: false, reason: cost.reason, ...cost.extra });
    const st = effectiveStats(attackerCharacter.stats, attackerCharacter.equipment); // + accesorios únicos
    const botWt = playerAttackType(attacker, data);
    let damage = 10 + Math.floor(Math.random() * 11) + (attacker.level || 1) * 2
      + attackAttributeBonus(st, botWt === 'ranged' ? 'ranged' : 'melee');
    const spellHit = data.spellId ? spellDamage(data.spellId, attacker.level || 1, Math.random, st) : null;
    if (spellHit !== null) damage = spellHit;
    // Misma armadura que en PvP (los bots no tienen clase)
    damage = applyArmor(Math.max(1, damage), bot.equipment, null);
    const r = botManager.applyDamage(bot.id, damage, socket.id); // el bot recuerda quién le pegó (se defiende)
    if (!r) return fail('Jugador objetivo no encontrado');
    socket.emit('player_attack_result', {
      success: true, targetSocketId, targetUsername: bot.name, damage,
      targetNewHp: bot.hp, targetDied: r.died, criminalityGained: 0
    });
    socket.to(attacker.map).emit('combat_action', {
      attackerSocketId: socket.id, attackerUsername: attacker.username,
      targetSocketId, targetUsername: bot.name, damage, attackType: playerAttackType(attacker, data)
    });
  }

  // Coste de un ataque: hechizo de daño (conocido, sin enfriamiento y con maná, que se descuenta en
  // la BD) o disparo con arco (exige una flecha; ver systems/Ammo.js). {ok} | {ok:false, reason, extra}
  async function payAttackCost(player, data, attackType, character) {
    if (attackType === 'magic') {
      const r = await chargeSpell(Character, player, data.spellId);
      if (!r.ok) return { ok: false, reason: r.reason, extra: { spellRejected: data.spellId, ...(r.mana !== undefined ? { mana: r.mana } : {}) } };
    } else if (attackType === 'ranged') {
      if (!useArrow(player, character.inventory)) return { ok: false, reason: 'No te quedan flechas', extra: { noArrows: true } };
    }
    return { ok: true };
  }

  // Tipo de ataque real de un jugador: el cliente pide 'ranged', pero solo vale con un arco
  // equipado (equipo en memoria, validado contra el inventario); 'magic' solo con un hechizo de daño.
  function playerAttackType(player, data) {
    return resolveAttackType({
      claimed: data && data.weaponType,
      weaponId: player.equipment && player.equipment.weapon,
      isDamageSpell: !!(data && data.spellId) && spellDamage(data.spellId, 1) !== null
    });
  }
}
