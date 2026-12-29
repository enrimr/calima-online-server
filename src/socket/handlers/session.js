// ===== SESIÓN: entrar al juego, moverse, puertas, trabajo visible, misión de bienvenida y desconexión =====
import { migrateLegacySpells } from '../../systems/SpellRules.js';
import { hooks } from '../../mods/hooks.js';
import { GAME_CONFIG } from '../../config/gameConfig.js';
import { clientBalanceConfig } from '../../config/balanceConfig.js';
import { normalizeSideQuests, sideQuestsSnapshot } from '../../systems/SideQuests.js';
import { TUTORIAL_QUEST, normalizeTutorialState, tutorialSnapshot, CLIENT_TUTORIAL_ACTIONS } from '../../systems/Tutorial.js';
import { ensureFairyRole } from '../../systems/FairySystem.js';
import { ensureSkillPoints, SAIL_SKILL_EXP } from '../../systems/SkillTraining.js';
import { addBoatItem, hasAnyVessel } from '../../systems/Boat.js';
import { sanitizeWorkState } from '../../systems/WorkState.js';
import { sanitizeMeditationState } from '../../systems/MeditationState.js';
import { sanitizePoseState, poseAfterMove, sanitizeSwing, POSE_ITEMS, POSE_MISSING, poseItemsFor } from '../../systems/PoseState.js';
import { sanitizeShapeshiftState, shapeshiftAfterMove, shapeshiftItem } from '../../systems/ShapeshiftState.js';
import { resolveOverlap } from '../../systems/SpawnPlacement.js';
import { evictStaleSessions, isCurrentSession } from '../../systems/SessionTakeover.js';
import { takePendingArrows, removeArrows } from '../../systems/Ammo.js';
import { accrueRest } from '../../systems/RestedExp.js';
import { createMoveBroadcaster } from '../../systems/MoveBroadcast.js';

export default function registerSessionHandlers(socket, ctx) {
  const {
    io, Character, connectedPlayers, characterSockets, adminLockedSockets,
    mapManager, npcManager, guardSystem, petSystem, partySystem, tradeSystem, statusEffects, pvpEvent,
    getPlayersInMap, sendDoorsState, sendGroundState, accrueSkill, flushSkillAccrual, tutorialEvent, serial, revealPlayer
  } = ctx;
  // Un solo emisor por servidor (lo crea server.js): cada paso va a los cercanos
  const moves = ctx.moveBroadcaster || createMoveBroadcaster({ io, connectedPlayers });

  // Unirse al juego con un personaje
  socket.on('join_game', async (data) => {
    console.log(`📥 [${socket.id}] Recibido join_game`);
    try {
      const { characterId } = data;
      console.log(`🔍 [${socket.id}] Buscando personaje ${characterId} para usuario ${socket.userId}`);

      // Verificar que el personaje existe y pertenece al usuario
      const character = await Character.findOne({
        _id: characterId,
        userId: socket.userId
      });

      if (!character) {
        console.error(`❌ [${socket.id}] Personaje ${characterId} no encontrado`);
        socket.emit('error', { message: 'Personaje no encontrado' });
        return;
      }
      
      console.log(`✅ [${socket.id}] Personaje encontrado: ${character.name}`);

      // Recarga / segunda pestaña: la sesión anterior de este personaje sale ya (si no, sigue en el
      // mundo, la matan los bichos y su muerte o su desconexión tardía se guardan sobre la nueva)
      for (const [oldSid, old] of evictStaleSessions(connectedPlayers, character._id, socket.id,
        (oldSid) => partySystem.disconnect(oldSid))) { // con la sesión aún en la lista: guarda su hueco del grupo
        console.log(`♻️ ${old.username}: nueva sesión ${socket.id}, se cierra la anterior ${oldSid}`);
        flushSkillAccrual(oldSid, old);
        adminLockedSockets.delete(oldSid);
        tradeSystem.cancel(oldSid, 'El otro jugador se ha desconectado');
        statusEffects.clearPlayer(oldSid);
        guardSystem.clearPlayer(oldSid);
        await npcManager.clearPlayerAsTarget(oldSid);
        io.to(old.map).emit('player_left', { socketId: oldSid });
        moves.forget(old);
        // Su posición más reciente es la de memoria: que la nueva sesión entre ahí
        if (old.position && old.map) {
          character.position = { x: old.position.x, y: old.position.y, map: old.map };
        }
        io.sockets?.sockets?.get(oldSid)?.disconnect(true);
      }

      // Barca construida antes de que fuera un objeto: el objeto «Barca» va al inventario (y se ve en el admin)
      if (character.hasBoat && !hasAnyVessel(character.inventory)) {
        const fix = addBoatItem(character.inventory);
        if (fix.added) { character.inventory = fix.inventory; character.markModified('inventory'); }
      }

      // Puntos de habilidad (personajes antiguos: se calculan con su nivel)
      ensureSkillPoints(character);
      // Hada de los novatos: los personajes anteriores al sorteo reciben ahora su rol (y se guarda)
      ensureFairyRole(character);
      // Experiencia de descanso: lo acumulado desde la última vez que jugó
      const rest = accrueRest({
        restExp: character.restExp, lastPlayed: character.lastPlayed,
        expForNext: character.getExpForNextLevel(), level: character.stats.level
      });
      character.restExp = rest.restExp;
      // Personajes antiguos (antes de que los hechizos solo se compraran): se les guardan los que
      // antes se regalaban para que no pierdan ninguno. Los nuevos empiezan sin hechizos.
      if (migrateLegacySpells(character)) character.markModified('spells');
      // Marcar personaje como online
      character.state.isOnline = true;
      await character.save();

      // IMPORTANTE: Usar la posición guardada en la BD
      const savedPosition = {
        x: character.position.x || 50,
        y: character.position.y || 50,
        map: character.position.map || 'newbie_city'
      };

      // Si otro jugador conectado ocupa esa casilla, aparece en la libre más cercana (no se pisan los nombres)
      const freeTile = resolveOverlap({
        pos: savedPosition,
        radius: GAME_CONFIG.spawn.zoneRadius || 3,
        isWalkable: (x, y) => !mapManager.getMap(savedPosition.map) || mapManager.isWalkable(savedPosition.map, x, y),
        isOccupied: (x, y) => [...connectedPlayers.entries()].some(([sid, p]) =>
          sid !== socket.id && String(p.characterId) !== String(character._id) &&
          p.map === savedPosition.map && p.position?.x === x && p.position?.y === y)
      });
      savedPosition.x = freeTile.x;
      savedPosition.y = freeTile.y;

      // Mapear race de número a string para el cliente
      const raceMap = { 1: 'human', 2: 'dwarf', 3: 'creature', 4: 'triton', 5: 'gallotia', 6: 'elf', 7: 'orc', 8: 'drago' };
      const raceString = character.appearance?.race ? raceMap[character.appearance.race] : 'human';

      // Guardar información del jugador conectado con apariencia, equipamiento, stats y estado
      const playerData = {
        userId: socket.userId,
        characterId: character._id.toString(),
        username: character.name,
        position: savedPosition,
        map: savedPosition.map,
        hasBoat: !!character.hasBoat,
        class: character.class,
        level: character.stats.level,
        fairyRole: character.fairyRole,
        appearance: character.appearance,
        equipment: character.equipment,
        race: raceString,
        // Stats para mostrar vida
        hp: character.stats.hp || 0,
        maxHp: character.stats.maxHp || 100,
        // Estado (vivo/muerto/fantasma)
        isAlive: character.state.isAlive !== false,
        isGhost: character.stats.hp === 0 || character.state.isAlive === false,
        // Facción
        faction: character.faction || 'ciudadano',
        criminalStatus: character.criminalStatus || 0
      };

      playerData.tutorial = normalizeTutorialState(character.tutorial);
      playerData.sideQuests = normalizeSideQuests(character.sideQuests);
      // Personajes veteranos (anteriores a la misión) no la empiezan
      if (playerData.tutorial.step === 0 && playerData.tutorial.progress === 0 && (character.stats.level || 1) >= 5) {
        playerData.tutorial = { step: TUTORIAL_QUEST.steps.length, progress: 0, done: true };
      }
      // Cola del socket (serial): lo que guarda el personaje va en orden con update_stats
      playerData.enqueue = fn => serial(fn)();
      // Ya entra muerto: su muerte (y la caída de objetos) ya se procesó
      playerData.deathHandled = playerData.isGhost;
      connectedPlayers.set(socket.id, playerData);
      // Si se desconectó estando en un grupo y su hueco sigue guardado, vuelve a él
      partySystem.reconnect(socket.id, playerData.username);
      
      // Registrar mapeo characterId -> socketId para desconexión forzada
      characterSockets.set(character._id.toString(), socket.id);

      // Unirse a la sala del mapa
      socket.join(playerData.map);

      console.log(`✅ ${playerData.username} se unió al mapa ${playerData.map} en posición (${savedPosition.x}, ${savedPosition.y})`);

      // Obtener lista de jugadores en el mapa (excepto el que se está uniendo)
      const playersInMap = getPlayersInMap(playerData.map, socket.id);
      console.log(`📋 [${socket.id}] Jugadores en el mapa ${playerData.map}: ${playersInMap.length}`);
      playersInMap.forEach(p => {
        console.log(`  - ${p.username} (${p.socketId}) en (${p.position.x}, ${p.position.y})`);
      });

      // Obtener lista de NPCs en el mapa
      const npcsInMap = await npcManager.getNPCsInMap(playerData.map);
      console.log(`📋 [${socket.id}] NPCs en el mapa ${playerData.map}: ${npcsInMap.length}`);

      // Preparar datos para game_joined
      const gameJoinedData = {
        characterData: character,
        onlinePlayers: playersInMap,
        npcs: npcsInMap,
        startPosition: savedPosition,
        // Versión de los mapas del servidor: si no coincide con la del cliente, debe resincronizar
        mapsVersion: mapManager.mapsVersion,
        // Balanceo vigente (BD): restricciones de equipo/hechizos por clase, razas, daño
        balanceConfig: clientBalanceConfig()
      };

      console.log(`📤 [${socket.id}] Enviando game_joined a ${playerData.username}...`);
      console.log(`  - characterData.name: ${character.name}`);
      console.log(`  - onlinePlayers.length: ${playersInMap.length}`);
      console.log(`  - startPosition:`, savedPosition);

      // Notificar al jugador que se unió exitosamente
      socket.emit('game_joined', gameJoinedData);
      socket.emit('quest_update', tutorialSnapshot(playerData.tutorial));
      socket.emit('side_quests_update', sideQuestsSnapshot(playerData.sideQuests, character.inventory));
      socket.emit('rest_update', { restExp: rest.restExp, restCap: rest.cap, gained: rest.gained });
      if (pvpEvent.isActive()) socket.emit('pvp_event', pvpEvent.status());
      // Skills guardadas: las sube solo el servidor, la web copia estas
      socket.emit('skills_sync', { skills: character.toObject().skills || {}, skillExp: character.skillExp || {}, skillPoints: character.skillPoints ?? 0 });
      guardSystem.sendState(socket.id, playerData.map);
      sendDoorsState(socket, playerData.map);
      sendGroundState(socket, playerData.map);
      // Mascota del Domador guardada: vuelve con su dueño
      petSystem.restore(socket.id, playerData, character.toObject().pet || null)
        .catch(err => console.error('Error restaurando mascota:', err.message));
      
      console.log(`✅ [${socket.id}] game_joined enviado a ${playerData.username}`);

      // Notificar a otros jugadores en el mismo mapa con información completa
      console.log(`📣 [${socket.id}] Enviando player_joined a otros jugadores en ${playerData.map}...`);
      socket.to(playerData.map).emit('player_joined', {
        socketId: socket.id,
        username: playerData.username,
        position: savedPosition,
        class: playerData.class,
        level: playerData.level,
        appearance: playerData.appearance,
        equipment: playerData.equipment,
        race: playerData.race,
        hp: playerData.hp,
        maxHp: playerData.maxHp,
        isAlive: playerData.isAlive,
        isGhost: playerData.isGhost,
        faction: playerData.faction
      });
    } catch (error) {
      console.error('Error en join_game:', error);
      socket.emit('error', { message: 'Error al unirse al juego' });
    }
  });

  // Movimiento del jugador
  socket.on('player_move', async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;

      const { x, y, map } = data;
      let changedMap = false;

      // Reenvío de la posición que ya tenemos (al entrar al juego o justo tras cambiar de mapa):
      // no es un movimiento, así que no se rechaza ni se guarda otra vez
      if ((!map || map === player.map) && x === player.position?.x && y === player.position?.y) return;

      // Validar movimiento con MapManager (solo si no es cambio de mapa)
      if (!map || map === player.map) {
        const currentMap = map || player.map;
        const validation = mapManager.validateMovement(
          currentMap,
          player.position.x,
          player.position.y,
          x,
          y,
          // 🌊 El tritón nada: entra al agua sin barca
          { hasBoat: !!player.hasBoat || player.race === 'triton' }
        );

        if (!validation.valid) {
          console.log(`🚫 Movimiento rechazado para ${player.username}: ${validation.reason}`);
          // Enviar posición actual de vuelta al cliente para corregir
          socket.emit('movement_rejected', {
            reason: validation.reason,
            correctPosition: player.position
          });
          return;
        }

        // Si hay un portal en la posición de destino, manejarlo
        if (validation.portal) {
          console.log(`🚪 ${player.username} usó portal: ${validation.portal.name} -> ${validation.portal.targetMap}`);
          // El cliente manejará el cambio de mapa con la información del portal
        }
      }

      // Si cambió de mapa: solo por un borde conectado o un portal cercano (nada de teletransportes)
      if (map && map !== player.map) {
        const change = mapManager.validateMapChange(
          player.map, player.position?.x, player.position?.y, map, x, y
        );
        if (!change.valid) {
          console.log(`🚫 Cambio de mapa rechazado para ${player.username}: ${change.reason} (${x}, ${y})`);
          socket.emit('movement_rejected', {
            reason: change.reason,
            mapChangeRejected: true,
            correctPosition: { ...player.position, map: player.map }
          });
          return;
        }
        const oldMap = player.map;
        changedMap = true;
        
        socket.leave(oldMap);
        socket.join(map);
        
        // Notificar salida del mapa anterior
        socket.to(oldMap).emit('player_left', { socketId: socket.id });
        
        player.map = map;
        
        // Notificar entrada al nuevo mapa con información completa
        socket.to(map).emit('player_joined', {
          socketId: socket.id,
          username: player.username,
          position: { x, y, map },
          class: player.class,
          level: player.level,
          appearance: player.appearance,
          equipment: player.equipment,
          race: player.race,
          hp: player.hp,
          maxHp: player.maxHp,
          isAlive: player.isAlive,
          isGhost: player.isGhost,
          faction: player.faction
        });

        // IMPORTANTE: Enviar lista de jugadores y NPCs en el nuevo mapa al jugador que cambió
        const npcsInNewMap = await npcManager.getNPCsInMap(map);
        
        const playersInMap = getPlayersInMap(map, socket.id);
        socket.emit('map_changed', {
          newMap: map,
          playersInMap,
          npcs: npcsInNewMap
        });
        guardSystem.sendState(socket.id, map);
        sendDoorsState(socket, map);
        sendGroundState(socket, map);
        
        console.log(`🗺️ ${player.username} cambió de ${oldMap} a ${map}, enviando lista de ${playersInMap.length} jugadores y ${npcsInNewMap.length} NPCs`);
        hooks.emit('onEnterMap', { socketId: socket.id, player, map, previousMap: oldMap });
      }

      // Actualizar posición (al moverse deja de trabajar)
      const sameMap = !map || map === player.map;
      player.position = { x, y, map: map || player.map };
      player.work = null;
      player.meditation = null;
      player.pose = poseAfterMove(player.pose); // al moverse deja de dormir o tocar (a caballo sigue)
      // 🎭 Árbol y piedra no andan: al moverse el Trampantojo vuelve a su forma (el animal sí anda)
      player.shapeshift = shapeshiftAfterMove(player.shapeshift);
      // 🥷 Al moverse deja de estar oculto
      revealPlayer(socket.id, 'move');
      // ⛵ Cada casilla de agua recorrida en barca entrena Navegación (sin barca no se puede pisar el agua)
      if (sameMap && player.hasBoat && mapManager.isWater(player.map, x, y)) accrueSkill(socket.id, 'NAVIGATION', SAIL_SKILL_EXP);

      // La posición se guarda en el autoguardado periódico y al desconectar, no en cada paso;
      // un cambio de mapa sí se guarda ya
      player.positionDirty = true;
      if (changedMap) {
        player.positionDirty = false;
        Character.findByIdAndUpdate(player.characterId, {
          'position.x': x,
          'position.y': y,
          'position.map': player.map
        }).catch(err => console.error('Error al actualizar posición:', err));
      }

      // A los jugadores cercanos en cada paso; a los lejanos del mapa, cada pocos segundos
      moves.broadcast(socket.id, player, { force: changedMap });
      tutorialEvent(socket.id, 'move');
    } catch (error) {
      console.error('Error en player_move:', error);
    }
  });

  // Abrir/cerrar una puerta: el servidor decide y avisa a todos los del mapa
  socket.on('toggle_door', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !data) return;
    const x = Number(data.x), y = Number(data.y);
    const result = mapManager.toggleDoor(player.map, x, y, {
      fromX: player.position?.x,
      fromY: player.position?.y,
      open: typeof data.open === 'boolean' ? data.open : undefined,
      occupied: (dx, dy) => [...connectedPlayers.values()].some(p =>
        p.map === player.map && p.position?.x === dx && p.position?.y === dy)
    });
    if (!result.ok) {
      socket.emit('door_rejected', { x, y, reason: result.reason, open: mapManager.isDoorOpen(player.map, x, y) });
      return;
    }
    // Una entrada por hoja que cambia (las puertas dobles cambian las dos)
    for (const d of result.doors) {
      io.to(player.map).emit('door_state', { map: player.map, x: d.x, y: d.y, open: result.open, by: socket.id });
    }
  });

  // Trabajando en una profesión (talar, pescar...): los demás ven la herramienta y la animación
  socket.on('work_state', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !player.map) return;
    const work = player.isGhost || player.isAlive === false ? null : sanitizeWorkState(data);
    if (!work && !player.work) return;
    if (work) revealPlayer(socket.id, 'work');
    // 'caught' es un aviso puntual (captura): no se guarda en el estado persistente
    if (work) { const { caught, ...persistent } = work; player.work = persistent; } else player.work = null;
    socket.to(player.map).emit('player_working', { socketId: socket.id, active: !!work, ...(work || {}) });
  });

  // 🎭 Trampantojo transformado en un animal al azar, árbol o piedra: los demás lo ven con esa forma
  // 🪶 También las Alas (objeto ALAS): cualquiera que las lleve se convierte en pardela
  socket.on('shapeshift_state', async (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !player.map) return;
    const item = shapeshiftItem(data);
    let hasItem = false;
    if (item) {
      try {
        const character = await Character.findById(player.characterId).select('inventory').lean();
        hasItem = !!character?.inventory?.some(i => String(i?.itemId || '').split('~')[0].toUpperCase() === item && (i.quantity ?? 1) > 0);
      } catch { hasItem = false; }
      if (connectedPlayers.get(socket.id) !== player) return;
    }
    const shapeshift = sanitizeShapeshiftState(data, player, Math.random, { hasItem });
    // Pidió las Alas sin llevarlas: se le avisa para que vuelva a su forma también en su pantalla
    if (item && !shapeshift) socket.emit('shapeshift_result', { socketId: socket.id, active: false, item, reason: 'no_item' });
    if (!shapeshift && !player.shapeshift) return;
    player.shapeshift = shapeshift;
    if (shapeshift?.animal) player.lastShapeshiftAnimal = shapeshift.animal;
    const payload = { socketId: socket.id, active: !!shapeshift, ...(shapeshift || {}) };
    // El animal lo elige el servidor: se lo dice también al propio Trampantojo para que se vea igual
    socket.emit('shapeshift_result', payload);
    socket.to(player.map).emit('player_shapeshifted', payload);
  });

  // Meditando: los demás ven el aura (crece con el nivel de Meditación)
  socket.on('meditate_state', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !player.map) return;
    const meditation = player.isGhost || player.isAlive === false ? null : sanitizeMeditationState(data);
    if (!meditation && !player.meditation) return;
    player.meditation = meditation;
    socket.to(player.map).emit('player_meditating', { socketId: socket.id, active: !!meditation, ...(meditation || {}) });
  });

  // Pose (dormir, tocar, cabalgar): los demás la ven con los sprites nuevos
  socket.on('pose_state', async (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !player.map) return;
    let pose = player.isGhost || player.isAlive === false ? null : sanitizePoseState(data);
    if (pose && POSE_ITEMS[pose] && player.pose !== pose) {
      // 🐎 Solo se monta con un caballo y 🎵 solo se toca con un laúd en el inventario
      let ch = null;
      try { ch = await Character.findById(player.characterId); } catch { ch = null; }
      const need = poseItemsFor(pose); // cabalgar: caballo o caballito de mar
      if (!(ch?.inventory || []).some(it => it && need.includes(it.itemId) && (it.quantity ?? 1) > 0)) {
        socket.emit('player_pose', { socketId: socket.id, pose: null, reason: POSE_MISSING[pose] });
        pose = null;
      }
    }
    if (pose === player.pose || (!pose && !player.pose)) return;
    player.pose = pose;
    socket.to(player.map).emit('player_pose', { socketId: socket.id, pose });
  });

  // Golpe: solo animación para el resto del mapa (el daño va por sus propios eventos)
  socket.on('attack_swing', (data) => {
    const player = connectedPlayers.get(socket.id);
    const facing = sanitizeSwing(data);
    if (!player || !player.map || !facing || player.isGhost) return;
    const now = Date.now();
    if (player._lastSwingAt && now - player._lastSwingAt < 200) return; // sin inundar el mapa
    player._lastSwingAt = now;
    socket.to(player.map).emit('player_swing', { socketId: socket.id, facing });
  });

  // Misión de bienvenida: acciones que solo ve el cliente ({action} ∈ CLIENT_TUTORIAL_ACTIONS)
  socket.on('tutorial_action', (data) => {
    const action = data && data.action;
    if (CLIENT_TUTORIAL_ACTIONS.includes(action)) tutorialEvent(socket.id, action);
  });

  socket.on('disconnect', async () => {
    // Exp de Navegación/Domar aún sin guardar
    flushSkillAccrual(socket.id, connectedPlayers.get(socket.id));
    adminLockedSockets.delete(socket.id);
    tradeSystem.cancel(socket.id, 'El otro jugador se ha desconectado');
    partySystem.disconnect(socket.id);
    statusEffects.clearPlayer(socket.id);
    guardSystem.clearPlayer(socket.id);
    try {
      const player = connectedPlayers.get(socket.id);
      
      if (player && !isCurrentSession(characterSockets, player.characterId, socket.id)) {
        // Ya hay otra sesión de este personaje (recarga): esta solo se quita, sin tocar la BD ni la nueva
        connectedPlayers.delete(socket.id);
        socket.to(player.map).emit('player_left', { socketId: socket.id });
        moves.forget(player);
      } else if (player) {
        console.log(`🔌 ${player.username} se desconectó, guardando estado final...`);

        // Marcar personaje como offline y guardar última posición
        await Character.findByIdAndUpdate(player.characterId, {
          'state.isOnline': false,
          'state.isMeditating': false,
          'position.x': player.position.x,
          'position.y': player.position.y,
          'position.map': player.map,
          // El progreso parcial de la misión solo vive en memoria: sin esto, al
          // reconectar «Camina 10 casillas» volvía a 0/10
          ...(player.tutorial && !player.tutorial.done ? { tutorial: player.tutorial } : {}),
          lastPlayed: new Date()
        });

        console.log(`💾 Estado final guardado para ${player.username} en ${player.map} (${player.position.x}, ${player.position.y})`);

        // Flechas disparadas que el cliente no llegó a descontar (systems/Ammo.js)
        const unpaidArrows = takePendingArrows(player);
        if (unpaidArrows > 0) {
          const ch = await Character.findById(player.characterId);
          if (ch) {
            ch.inventory = removeArrows(ch.inventory.map(i => (i.toObject ? i.toObject() : i)), unpaidArrows);
            ch.markModified('inventory');
            await ch.save();
          }
        }

        // Notificar a otros jugadores
        socket.to(player.map).emit('player_left', { socketId: socket.id });
        moves.forget(player);

        // Eliminar de la lista de conectados y del mapeo
        connectedPlayers.delete(socket.id);
        // (si mientras se guardaba ha entrado otra sesión del personaje, su mascota y su mapeo se quedan)
        if (isCurrentSession(characterSockets, player.characterId, socket.id)) {
          await petSystem.dismiss(player.characterId);
          characterSockets.delete(player.characterId);
        }
      }
    } catch (error) {
      console.error('Error en disconnect:', error);
    }
  });
}
