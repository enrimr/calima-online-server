import NPC from '../models/NPC.js';
import { hooks } from '../mods/hooks.js';
import NPCInstance from '../models/NPCInstance.js';
import Character from '../models/Character.js';
import { applyClassModifier } from '../config/experienceTable.js';
import { MONSTER_BALANCE, applyMonsterBalance, applyArmor, DRAGON_BREATH, canBreathe, breathDamage, breathAbility } from '../config/balance.js';
import { v4 as uuidv4 } from 'uuid';
import { equipmentAffixes } from '../data/itemRarity.js';
import { getDetectionRange, rollMonsterLoot, CHASE_LEASH_EXTRA, MONSTER_LOOT } from '../data/monsterLoot.js';
import { rollBonusGold, GOLD_ITEM } from './GoldDrops.js';
import { scatterLoot, publicDrop } from './GroundItems.js';
import { NPC_TYPES } from '../content/ContentRegistry.js';
import { detectionRangeFor, animalDamageFor, isAnimalType, empoweredStats, animalHealAmount, MAX_BONUS_LEVELS, HEAL_ANIMAL, EMPOWER_ANIMAL } from './AnimalCare.js';
import { EXTRA_MONSTER_TYPES, ANIMAL_TYPES, buildSpawnMaps, getMonsterLook, getLookVariant, isSpawnedType, isAquaticType } from '../data/onlineSpawns.js';
import { isHidden } from './Hiding.js';
import { applyRest } from './RestedExp.js';
import { nextPatrolStep } from './Patrol.js';
import { fairyShield, FAIRY_MAX_LEVEL } from './FairySystem.js';
import { freedFairies } from '../socket/handlers/fairyVillage.js';

class NPCManager {
  constructor(io) {
    this.io = io;
    this.activeNPCs = new Map(); // instanceId -> NPC instance data
    // Agendas por NPC (instanceId -> { interval, nextAt, busy }). No son timers propios:
    // un único temporizador (_tick) las recorre y ejecuta las que toquen.
    this.movementTimers = new Map();
    this.combatTimers = new Map();
    this.respawnTimers = new Map(); // instanceId -> timer
    this._saveChains = new WeakMap(); // documento -> última promesa de guardado
    // Cambios no críticos (movimiento, objetivo de la IA) pendientes de guardar:
    // se agrupan y se vuelcan cada PERSIST_FLUSH_INTERVAL en vez de un save() por paso
    this._dirty = new Set();
    this.PERSIST_FLUSH_INTERVAL = 5000; // ms
    this._flushTimer = setInterval(() => this.flushDirty(), this.PERSIST_FLUSH_INTERVAL);
    this._flushTimer.unref?.();
    
    // Configuración
    this.MOVEMENT_INTERVAL = 2000; // ms
    this.COMBAT_CHECK_INTERVAL = 1000; // ms
    this.MAX_CHASE_DISTANCE = 15; // tiles
    this.TICK_INTERVAL = 100; // ms: resolución del temporizador común de movimiento e IA
    this.SCHEDULE_JITTER_MS = 400; // ms: desfase máximo al agendar un NPC
    this._tickTimer = null;
  }

  // ==================== TEMPORIZADOR ÚNICO ====================

  /** Programa una tarea periódica para un NPC dentro del temporizador común. */
  _schedule(timers, instanceId, interval) {
    // Desfase aleatorio: si no, todos los NPC creados a la vez se mueven en el mismo tick
    // (un pico periódico de trabajo que los jugadores notan como tirones)
    const jitter = Math.floor(Math.random() * Math.min(this.SCHEDULE_JITTER_MS, interval / 4));
    timers.set(instanceId, { interval, nextAt: Date.now() + interval + jitter, busy: false });
    if (!this._tickTimer) {
      this._tickTimer = setInterval(() => this._tick(), this.TICK_INTERVAL);
      this._tickTimer.unref?.();
    }
  }

  /** Un paso del temporizador común: mueve y actualiza la IA de los NPCs a los que les toca. */
  _tick(now = Date.now()) {
    this._runDue(this.movementTimers, now, id => this.moveNPC(id));
    this._runDue(this.combatTimers, now, id => this.updateNPCAI(id));
    if (this.movementTimers.size === 0 && this.combatTimers.size === 0 && this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
  }

  _runDue(timers, now, fn) {
    for (const [instanceId, task] of timers) {
      if (!this.activeNPCs.has(instanceId)) { timers.delete(instanceId); continue; }
      if (task.busy || now < task.nextAt) continue; // la anterior aún no ha terminado o no toca
      task.nextAt = now + task.interval;
      task.busy = true;
      Promise.resolve()
        .then(() => fn(instanceId))
        .catch(err => console.error(`❌ Error en tarea de NPC ${instanceId}:`, err))
        .finally(() => { task.busy = false; });
    }
  }

  // ==================== INITIALIZATION ====================

  async initialize() {
    console.log('🎮 Inicializando NPCManager...');
    
    try {
      // Limpiar instancias anteriores (por si el servidor se reinició)
      await NPCInstance.deleteMany({});
      console.log('🧹 Instancias de NPCs limpiadas');
      
      // Sincronizar tipos y puntos de aparición de monstruos con los mapas actuales
      await this.syncOnlineSpawns();

      // Cargar tipos de NPCs activos
      const npcTypes = await NPC.find({ isActive: true });
      console.log(`📦 ${npcTypes.length} tipos de NPCs cargados`);
      
      // Spawnear NPCs iniciales
      for (const npcType of npcTypes) {
        await this.spawnNPCsByType(npcType);
      }
      
      console.log(`✅ NPCManager inicializado con ${this.activeNPCs.size} NPCs activos`);
      
      // Iniciar loop de respawn
      this.startRespawnLoop();
      
    } catch (error) {
      console.error('❌ Error al inicializar NPCManager:', error);
    }
  }

  /**
   * Crea los tipos de monstruo que falten y sustituye spawnConfig.spawnMaps de los
   * hostiles por el reparto de data/onlineSpawns.js (los mapas se regeneran con
   * scripts/buildWorld.js, así que los puntos guardados en BD quedaban obsoletos).
   */
  async syncOnlineSpawns() {
    if (!this.mapManager) return;
    // Tipos de NPC (ficheros + ediciones del admin guardadas en BD, ver content/ContentStore.js)
    for (const [id, def] of Object.entries(NPC_TYPES)) await this.applyNpcType(Number(id), def);
    const byType = buildSpawnMaps(id => this.mapManager.getMap(id), (m, x, y) => this.mapManager.isWalkable(m, x, y),
      (m, x, y) => this.mapManager.isWater(m, x, y));
    const hostile = (await NPC.find({ $or: [{ 'behavior.hostile': true }, { 'behavior.animal': true }] }))
      .filter(isSpawnedType);
    let points = 0;
    for (const npcType of hostile) {
      const spawnMaps = byType.get(npcType.npcTypeId) || [];
      points += spawnMaps.reduce((s, m) => s + m.spawnPoints.length, 0);
      await NPC.updateOne({ _id: npcType._id }, { $set: { 'spawnConfig.spawnMaps': spawnMaps } });
    }
    console.log(`🗺️ Puntos de aparición sincronizados: ${points} en ${hostile.length} tipos (monstruos y animales)`);
  }

  /**
   * Escribe un tipo de NPC de la tabla de contenido en la colección `npcs`. Los tipos completos
   * (con `name`) se crean si faltan; los parciales (solo números de equilibrio) actualizan el
   * existente. Los puntos de aparición no se tocan (los calcula syncOnlineSpawns).
   * Los NPC ya vivos conservan sus stats; los nuevos (y las reapariciones) usan los nuevos.
   */
  async applyNpcType(npcTypeId, def) {
    if (!def) return NPC.updateOne({ npcTypeId }, { $set: { isActive: false } });
    const { spawnConfig, ...rest } = def;
    const flat = {};
    const walk = (obj, prefix) => {
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && !(def.name && prefix === '')) walk(v, `${prefix}${k}.`);
        else flat[`${prefix}${k}`] = v;
      }
    };
    walk(rest, '');
    if (def.name && rest.isActive === undefined) flat.isActive = true;
    for (const [k, v] of Object.entries(spawnConfig || {})) if (k !== 'spawnMaps') flat[`spawnConfig.${k}`] = v;
    delete flat.npcTypeId;
    if (!def.name && !Object.keys(flat).length) return;
    const isNew = def.name && !(await NPC.exists({ npcTypeId }));
    if (isNew) return NPC.create({ ...structuredClone(def), npcTypeId, spawnConfig: { ...(spawnConfig || {}), spawnMaps: [] } });
    return NPC.updateOne({ npcTypeId }, { $set: flat });
  }

  // ==================== SPAWN SYSTEM ====================

  async spawnNPCsByType(npcType) {
    const { spawnConfig, npcTypeId } = npcType;
    
    if (!spawnConfig || !spawnConfig.spawnMaps) {
      return;
    }
    
    for (const mapConfig of spawnConfig.spawnMaps) {
      const { mapId, spawnPoints, maxInMap } = mapConfig;
      
      if (!spawnPoints || spawnPoints.length === 0) {
        continue;
      }
      
      // Spawnear hasta el máximo permitido en el mapa
      const spawnCount = Math.min(maxInMap || 5, spawnPoints.length);
      
      for (let i = 0; i < spawnCount; i++) {
        const spawnPoint = spawnPoints[i % spawnPoints.length];
        await this.spawnNPC(npcTypeId, mapId, spawnPoint.x, spawnPoint.y);
      }
    }
  }

  /** ¿Puede este tipo de NPC pisar (x, y)? Las criaturas marinas solo el agua; el resto, tierra caminable */
  canNpcStand(npcType, mapId, x, y) {
    if (!this.mapManager) return true;
    if (isAquaticType(npcType)) return this.mapManager.isWater(mapId, x, y);
    return this.mapManager.isWalkable(mapId, x, y);
  }

  /** Casilla caminable más cercana a (x, y) dentro de un radio, o null */
  findNearestWalkable(mapId, x, y, maxRadius = 6, npcType = null) {
    for (let r = 1; r <= maxRadius; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          if (this.canNpcStand(npcType, mapId, x + ox, y + oy)) return { x: x + ox, y: y + oy };
        }
      }
    }
    return null;
  }

  async spawnNPC(npcTypeId, mapId, x, y) {
    try {
      // Cargar datos del tipo de NPC
      const npcType = await NPC.findOne({ npcTypeId, isActive: true });
      
      if (!npcType) {
        console.error(`❌ Tipo de NPC ${npcTypeId} no encontrado`);
        return null;
      }
      
      // Validar que la posición de spawn no está bloqueada
      if (!this.canNpcStand(npcType, mapId, x, y)) {
        // Los mapas se regeneran (scripts/buildWorld.js): reubicar en la casilla libre más cercana
        const near = this.findNearestWalkable(mapId, x, y, 6, npcType);
        if (near) ({ x, y } = near);
      }
      if (!this.canNpcStand(npcType, mapId, x, y)) {
        console.error(`❌ No se puede spawnear ${npcType.name} en (${x}, ${y}) - tile bloqueado`);
        return null;
      }
      
      // Generar ID único para la instancia
      const instanceId = `npc_${npcTypeId}_${uuidv4()}`;
      
      // Crear instancia en BD
      const instance = await NPCInstance.create({
        npcTypeId,
        npcRef: npcType._id,
        instanceId,
        position: {
          x,
          y,
          map: mapId,
          heading: npcType.appearance.heading || 3
        },
        spawnPosition: {
          x,
          y,
          map: mapId
        },
        state: {
          isAlive: true,
          hp: npcType.stats.maxHp,
          maxHp: npcType.stats.maxHp,
          isMoving: false,
          isInCombat: false
        },
        target: {
          type: 'none',
          id: null
        },
        damageDealt: []
      });
      
      // Guardar en memoria para acceso rápido
      this.activeNPCs.set(instanceId, {
        instance,
        npcType,
        lastMovement: Date.now(),
        lastAttack: 0
      });
      
      // Broadcast a jugadores en el mapa
      this.io.to(mapId).emit('npc_spawned', {
        instanceId,
        npcTypeId,
        name: npcType.name,
        type: npcType.type,
        description: npcType.description || '',
        look: getMonsterLook(npcType),
        variant: getLookVariant(getMonsterLook(npcType), instanceId),
        position: { x, y, map: mapId },
        appearance: npcType.appearance,
        stats: {
          hp: npcType.stats.maxHp,
          maxHp: npcType.stats.maxHp,
          level: npcType.stats.level
        },
        behavior: npcType.behavior,
        isAlive: true
      });
      
      // Iniciar movimiento si el NPC se mueve
      if (npcType.behavior.movement !== 'static') {
        this.startNPCMovement(instanceId);
      }
      
      // Iniciar AI si es hostil
      if (npcType.behavior.hostile) {
        this.startNPCAI(instanceId);
      }
      
      console.log(`✨ NPC spawneado: ${npcType.name} (${instanceId}) en ${mapId} (${x}, ${y})`);
      
      return instanceId;
      
    } catch (error) {
      console.error('❌ Error al spawnear NPC:', error);
      return null;
    }
  }

  // ==================== MOVEMENT SYSTEM ====================

  startNPCMovement(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { npcType } = npcData;
    const movementSpeed = npcType.behavior.movementSpeed || 2000;
    
    this._schedule(this.movementTimers, instanceId, movementSpeed);
  }

  async moveNPC(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    
    // No moverse si está muerto, en combate o paralizado
    if (!instance.state.isAlive || instance.state.isInCombat || this.isParalyzed(npcData)) {
      return;
    }
    
    // Pájaros: si alguien se acerca, salen volando (y de vez en cuando vuelan por gusto)
    if (npcType.behavior.flies && (this.isPlayerNear(instance.position, 2) || Math.random() < 0.04)) {
      await this.flyAway(instanceId);
      return;
    }

    const { movement } = npcType.behavior;
    
    if (movement === 'random') {
      await this.randomMovement(instanceId);
    } else if (movement === 'patrol') {
      await this.patrolMovement(instanceId);
    }
  }

  async randomMovement(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    const { x, y, map } = instance.position;
    
    // Movimiento aleatorio en 4 direcciones
    const directions = [
      { dx: 0, dy: -1, heading: 1 }, // Norte
      { dx: 1, dy: 0, heading: 2 },  // Este
      { dx: 0, dy: 1, heading: 3 },  // Sur
      { dx: -1, dy: 0, heading: 4 }  // Oeste
    ];
    
    const dir = directions[Math.floor(Math.random() * directions.length)];
    const newX = x + dir.dx;
    const newY = y + dir.dy;
    
    // Validar colisión con el mapa (tiles bloqueados)
    if (!this.canNpcStand(npcType, map, newX, newY)) {
      return;
    }
    
    // Validar colisión con otros NPCs
    if (this.isPositionOccupiedByNPC(newX, newY, map, instanceId)) {
      return;
    }
    
    // Validar colisión con jugadores
    if (this.isPositionOccupiedByPlayer(newX, newY, map)) {
      return;
    }
    
    // Actualizar posición
    instance.position.x = newX;
    instance.position.y = newY;
    instance.position.heading = dir.heading;
    instance.lastMovement = Date.now();
    
    // Guardar sin bloquear (no await para evitar ParallelSaveError y DocumentNotFoundError)
    this.persistSoon(instance);
    
    // Actualizar en memoria
    npcData.lastMovement = Date.now();
    
    // Broadcast movimiento
    this.io.to(map).emit('npc_moved', {
      instanceId,
      position: {
        x: newX,
        y: newY,
        map,
        heading: dir.heading
      }
    });
  }

  /** ¿Hay algún jugador vivo a <= range casillas? */
  isPlayerNear(pos, range) {
    return this.getPlayersInMap(pos.map).some(p => p && p.position && !p.isGhost &&
      Math.max(Math.abs(p.position.x - pos.x), Math.abs(p.position.y - pos.y)) <= range);
  }

  /**
   * El pájaro despega y aterriza en otra casilla libre lejana del mismo mapa.
   * Se avisa con npc_moved + flying:true para que los clientes animen el vuelo.
   */
  async flyAway(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData || !this.mapManager) return false;
    const { instance } = npcData;
    const { x, y, map } = instance.position;
    const mapData = this.mapManager.getMap(map);
    const base = mapData?.layers?.base || [];
    const h = base.length, w = base[0]?.length || 0;
    if (!w || !h) return false;
    for (let tries = 0; tries < 30; tries++) {
      const nx = 1 + Math.floor(Math.random() * (w - 2));
      const ny = 1 + Math.floor(Math.random() * (h - 2));
      const dist = Math.max(Math.abs(nx - x), Math.abs(ny - y));
      if (dist < 6 || dist > 18) continue;
      if (!this.mapManager.isWalkable(map, nx, ny)) continue;
      if (this.isPositionOccupiedByNPC(nx, ny, map, instanceId) || this.isPositionOccupiedByPlayer(nx, ny, map)) continue;
      if (this.isPlayerNear({ x: nx, y: ny, map }, 2)) continue;
      const heading = Math.abs(nx - x) >= Math.abs(ny - y) ? (nx > x ? 2 : 4) : (ny > y ? 3 : 1);
      instance.position.x = nx;
      instance.position.y = ny;
      instance.position.heading = heading;
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
      npcData.lastMovement = Date.now();
      this.persistSoon(instance);
      this.io.to(map).emit('npc_moved', {
        instanceId, flying: true, from: { x, y },
        position: { x: nx, y: ny, map, heading }
      });
      return true;
    }
    return false;
  }

  async patrolMovement(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;

    const { instance } = npcData;
    const { map } = instance.position;
    const home = instance.spawnPosition && instance.spawnPosition.map === map ? instance.spawnPosition : null;

    const step = nextPatrolStep(instance.position, home, (nx, ny) =>
      (!this.mapManager || this.mapManager.isWalkable(map, nx, ny)) &&
      !this.isPositionOccupiedByNPC(nx, ny, map, instanceId) &&
      !this.isPositionOccupiedByPlayer(nx, ny, map)
    );
    if (!step) return;

    instance.position.x = step.x;
    instance.position.y = step.y;
    instance.position.heading = step.heading;
    instance.lastMovement = Date.now();
    this.persistSoon(instance);
    npcData.lastMovement = Date.now();

    this.io.to(map).emit('npc_moved', {
      instanceId,
      position: { x: step.x, y: step.y, map, heading: step.heading }
    });
  }

  // ==================== AI & COMBAT SYSTEM ====================

  startNPCAI(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    this._schedule(this.combatTimers, instanceId, this.COMBAT_CHECK_INTERVAL);
  }

  async updateNPCAI(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    
    // No hacer nada si está muerto o paralizado (StatusEffects)
    if (!instance.state.isAlive || this.isParalyzed(npcData)) {
      return;
    }
    
    // Luchando contra la mascota de un Domador
    if (instance.target.type === 'npc' && instance.target.id) {
      await this.attackNpcTarget(instanceId);
      return;
    }

    // Si ya tiene un objetivo, atacarlo
    if (instance.target.type === 'player' && instance.target.id) {
      await this.attackTarget(instanceId);
      return;
    }
    
    // Buscar jugadores cercanos para atacar
    if (npcType.behavior.hostile) {
      await this.findAndAttackNearbyPlayers(instanceId);
    }
  }

  async findAndAttackNearbyPlayers(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    const { x, y, map } = instance.position;
    // Cada tipo de monstruo tiene su distancia de detección (data/monsterLoot.js)
    const chaseRange = getDetectionRange(npcType.npcTypeId, npcType.behavior.chaseRange);
    
    // Obtener jugadores en el mismo mapa (desde el servidor principal)
    const playersInMap = this.getPlayersInMap(map);
    
    // Buscar jugador más cercano dentro del rango
    let closestPlayer = null;
    let closestDistance = Infinity;
    
    for (const player of playersInMap) {
      // No atacar fantasmas o jugadores muertos
      if (player.isGhost || !player.isAlive || player.hp <= 0) {
        continue;
      }
      // 🥷 A un jugador oculto no lo ven
      if (player.isHidden) continue;
      
      const dx = player.position.x - x;
      const dy = player.position.y - y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      // 🐑 Los animales detectan al Pastor a la mitad de distancia (systems/AnimalCare.js)
      if (distance <= detectionRangeFor(npcType, player, chaseRange) && distance < closestDistance) {
        closestDistance = distance;
        closestPlayer = player;
      }
    }
    
    // Si encontró un jugador, establecerlo como objetivo
    if (closestPlayer) {
      instance.target.type = 'player';
      instance.target.id = closestPlayer.socketId;
      instance.state.isInCombat = true;
      
      // Guardar sin bloquear
      this.persistSoon(instance);
      
      await this.attackTarget(instanceId);
    }
  }

  async attackTarget(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    
    // Verificar cooldown de ataque
    const now = Date.now();
    const ATTACK_COOLDOWN = 2000; // 2 segundos
    
    if (npcData.lastAttack && (now - npcData.lastAttack) < ATTACK_COOLDOWN) {
      return;
    }
    
    // Verificar que el objetivo existe
    const target = this.getPlayer(instance.target.id);
    if (!target) {
      // Objetivo desapareció, resetear
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
      
      // Guardar sin bloquear
      this.persistSoon(instance);
      return;
    }
    
    // Verificar que el objetivo está en el mismo mapa
    if (target.map !== instance.position.map) {
      console.log(`🗺️ NPC ${npcType.name} deja de perseguir a ${target.username} (cambió de mapa)`);
      
      // Resetear objetivo
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
      
      // Guardar sin bloquear
      this.persistSoon(instance);
      return;
    }
    
    // Verificar que el objetivo sigue vivo (NO atacar fantasmas/muertos)
    if (target.isGhost || !target.isAlive || target.hp <= 0 || isHidden(target)) {
      console.log(`👻 NPC ${npcType.name} deja de perseguir a ${target.username} (ahora es fantasma)`);
      
      // Resetear objetivo
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
      
      // Guardar sin bloquear
      this.persistSoon(instance);
      return;
    }
    
    // Verificar rango
    const dx = target.position.x - instance.position.x;
    const dy = target.position.y - instance.position.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const attackRange = npcType.behavior.attackRange || 1;
    
    // Los animales se calman si te alejas un poco
    // Los monstruos te sueltan si te alejas más allá de su detección + margen
    const leash = npcType.behavior.animal ? (npcType.behavior.chaseRange || 4)
      : getDetectionRange(npcType.npcTypeId, npcType.behavior.chaseRange) + CHASE_LEASH_EXTRA;
    if (distance > leash) {
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
      this.persistSoon(instance);
      return;
    }

    // Dragones: llamarada de fuego a distancia (ver DRAGON_BREATH)
    if (canBreathe(npcType.npcTypeId, distance, npcData.lastBreath, now)) {
      this.breathFire(instanceId, target, now);
      return;
    }

    if (distance > attackRange) {
      // Fuera de rango, perseguir
      await this.chaseTarget(instanceId, target);
      return;
    }
    
    // Calcular daño (con los niveles extra del Pastor si los tiene)
    const { minHit, maxHit } = this.hitRange(npcData);
    // 🐑 Los animales le pegan un 30% menos al Pastor (systems/AnimalCare.js)
    const rawDamage = animalDamageFor(npcType, target, Math.floor(Math.random() * (maxHit - minHit + 1)) + minHit);
    const armored = applyArmor(rawDamage, target.equipment, target.class);
    // Hada de defensa (novatos): para parte del golpe
    const damage = fairyShield(target, armored);
    
    // El servidor lleva su propia vida del jugador (ver HealthValidator)
    if (typeof target.hp === 'number') target.hp = Math.max(0, target.hp - damage);

    // Actualizar cooldown
    npcData.lastAttack = now;
    instance.target.lastAttackTime = new Date();
    
    // Guardar sin bloquear
    this.persistSoon(instance);
    
    // Enviar evento de ataque al jugador objetivo
    this.io.to(instance.target.id).emit('npc_attacked_player', {
      instanceId,
      npcName: npcType.name,
      damage,
      ...(armored > damage ? { fairyBlocked: armored - damage } : {}),
      timestamp: now
    });
    
    // Broadcast a espectadores
    this.io.to(instance.position.map).emit('npc_combat_action', {
      instanceId,
      npcName: npcType.name,
      targetSocketId: instance.target.id,
      targetName: target.username,
      damage
    });
    
    console.log(`⚔️ NPC ${npcType.name} atacó a ${target.username} por ${damage} de daño`);

    // Veneno (abilities.canPoison) gestionado por el servidor
    if (this.statusEffects) {
      this.statusEffects.maybePoisonFromNPC(instance.target.id, npcType);
    }
  }

  /**
   * Llamarada de un dragón: avisa (npc_breath_charge), espera `windupMs` y quema al objetivo
   * si sigue vivo, en el mapa y a su alcance. Cuenta como su ataque de ese turno.
   */
  breathFire(instanceId, target, now = Date.now()) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    const { instance, npcType } = npcData;
    const breath = DRAGON_BREATH[npcType.npcTypeId];
    if (!breath) return;
    npcData.lastBreath = now;
    npcData.lastAttack = now + breath.windupMs;
    const socketId = instance.target.id;
    const map = instance.position.map;
    const ability = breathAbility(npcType.npcTypeId);
    // Las erupciones (aoe) caen sobre la casilla marcada al cargar; el resto sigue al objetivo
    const spot = { x: target.position.x, y: target.position.y };
    this.io.to(map).emit('npc_breath_charge', {
      instanceId, npcName: npcType.name, targetSocketId: socketId, ability, aoe: breath.aoe || 0,
      from: { x: instance.position.x, y: instance.position.y },
      to: spot, windupMs: breath.windupMs
    });
    const strike = (data, t, hit) => {
      const damage = hit ? fairyShield(t, applyArmor(breathDamage(npcType.npcTypeId, npcType.stats.minHit || 1, npcType.stats.maxHit || 5), t.equipment, t.class)) : 0;
      if (hit && typeof t.hp === 'number') t.hp = Math.max(0, t.hp - damage);
      this.io.to(map).emit('npc_combat_action', {
        instanceId, npcName: npcType.name, targetSocketId: t.socketId || socketId, targetName: t.username,
        damage, ability, missed: !hit,
        from: { x: data.instance.position.x, y: data.instance.position.y }, to: { x: t.position.x, y: t.position.y }
      });
      if (hit) {
        this.io.to(t.socketId || socketId).emit('npc_attacked_player', {
          instanceId, npcName: npcType.name, damage, ability, timestamp: Date.now()
        });
      }
    };
    const fire = () => {
      const data = this.activeNPCs.get(instanceId);
      if (!data || !data.instance.state.isAlive) return;
      if (breath.aoe) {
        // Erupción: quema a todos los jugadores vivos a `aoe` casillas del punto marcado
        for (const p of this.getPlayersInMap(map)) {
          if (!p || !p.position || p.isGhost || !p.isAlive || p.hp <= 0) continue;
          if (Math.hypot(p.position.x - spot.x, p.position.y - spot.y) <= breath.aoe + 0.5) strike(data, p, true);
        }
        return;
      }
      const t = this.getPlayer(socketId);
      if (!t || t.map !== map || t.isGhost || !t.isAlive || t.hp <= 0) return;
      const d = Math.hypot(t.position.x - data.instance.position.x, t.position.y - data.instance.position.y);
      strike(data, t, d <= breath.range + 1.5); // se esquiva alejándose durante la toma de aire
    };
    if (breath.windupMs > 0) setTimeout(fire, breath.windupMs); else fire();
  }

  /** Ataque de un NPC a otro NPC (hoy solo a mascotas de Domador, que le atacaron antes) */
  async attackNpcTarget(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    const { instance, npcType } = npcData;
    const reset = () => {
      instance.target.type = 'none';
      instance.target.id = null;
      instance.state.isInCombat = false;
    };
    const foe = this.activeNPCs.get(instance.target.id);
    if (!foe || !foe.isPet || !foe.instance.state.isAlive || String(foe.instance.position.map) !== String(instance.position.map)) return reset();
    const d = Math.hypot(foe.instance.position.x - instance.position.x, foe.instance.position.y - instance.position.y);
    const leash = npcType.behavior.animal ? (npcType.behavior.chaseRange || 4)
      : getDetectionRange(npcType.npcTypeId, npcType.behavior.chaseRange) + CHASE_LEASH_EXTRA;
    if (d > leash) return reset();
    if (d > (npcType.behavior.attackRange || 1) + 0.5) {
      await this.chaseTarget(instanceId, foe.instance);
      return;
    }
    const now = Date.now();
    if (npcData.lastAttack && now - npcData.lastAttack < 2000) return;
    npcData.lastAttack = now;
    const { minHit, maxHit } = this.hitRange(npcData);
    const damage = Math.floor(Math.random() * (maxHit - minHit + 1)) + minHit;
    this.io.to(instance.position.map).emit('npc_combat_action', {
      instanceId, npcName: npcType.name, targetInstanceId: instance.target.id, damage
    });
    if (this.petSystem) await this.petSystem.damagePet(instance.target.id, damage, npcType.name);
  }

  /** Golpe mínimo y máximo del NPC (con los niveles que le haya subido un Pastor) */
  hitRange(npcData) {
    return empoweredStats(npcData.npcType.stats, npcData.bonusLevel || 0);
  }

  /** Nivel del NPC (base + los que le haya subido un Pastor) */
  npcLevel(npcData) {
    return (npcData.npcType.stats.level || 1) + (npcData.bonusLevel || 0);
  }

  /**
   * 🐑 Hechizos del Pastor sobre un animal: HEAL_ANIMAL cura y EMPOWER_ANIMAL le sube un nivel
   * (más vida máxima y más golpe, hasta MAX_BONUS_LEVELS; se pierde al morir el animal).
   * @returns {{ success: boolean, reason?: string, healed?: number, level?: number }}
   */
  async tendAnimal(instanceId, caster, spellId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData || !npcData.instance.state.isAlive) return { success: false, reason: 'NPC no encontrado' };
    const { instance, npcType } = npcData;
    if (npcData.isPet) return { success: false, reason: 'Las mascotas se cuidan en el establo' };
    if (!isAnimalType(npcType)) return { success: false, reason: 'Solo funciona con animales' };
    const pos = caster.position || {};
    if (caster.map && String(caster.map) !== String(instance.position.map)) return { success: false, reason: 'Objetivo fuera de rango' };
    if (Math.abs((pos.x ?? 0) - instance.position.x) + Math.abs((pos.y ?? 0) - instance.position.y) > 6) {
      return { success: false, reason: 'Objetivo fuera de rango' };
    }
    const oldHp = instance.state.hp;
    let healed = 0;
    if (spellId === HEAL_ANIMAL) {
      if (oldHp >= instance.state.maxHp) return { success: false, reason: 'Ese animal ya está sano' };
      instance.state.hp = Math.min(instance.state.maxHp, oldHp + animalHealAmount(caster.level));
    } else if (spellId === EMPOWER_ANIMAL) {
      const bonus = npcData.bonusLevel || 0;
      if (bonus >= MAX_BONUS_LEVELS) return { success: false, reason: 'Ese animal ya está al máximo de fuerza' };
      npcData.bonusLevel = bonus + 1;
      instance.state.bonusLevel = npcData.bonusLevel;
      const stats = empoweredStats(npcType.stats, npcData.bonusLevel);
      // Sube la vida máxima y le cura lo que gana
      instance.state.hp = Math.min(stats.maxHp, oldHp + (stats.maxHp - instance.state.maxHp));
      instance.state.maxHp = stats.maxHp;
    } else {
      return { success: false, reason: 'Hechizo desconocido' };
    }
    healed = instance.state.hp - oldHp;
    this.persistSoon(instance);
    const level = this.npcLevel(npcData);
    this.io.to(instance.position.map).emit('npc_hp_changed', {
      instanceId, hp: instance.state.hp, maxHp: instance.state.maxHp, damage: 0, healed,
      attackerName: caster.username, level
    });
    if (spellId === EMPOWER_ANIMAL) {
      this.io.to(instance.position.map).emit('npc_empowered', {
        instanceId, level, bonusLevel: npcData.bonusLevel, hp: instance.state.hp, maxHp: instance.state.maxHp,
        by: caster.username
      });
    }
    return { success: true, healed, level, bonusLevel: npcData.bonusLevel || 0, name: npcType.name };
  }

  isParalyzed(npcData) {
    return !!(npcData && npcData.paralyzedUntil && npcData.paralyzedUntil > Date.now());
  }

  async chaseTarget(instanceId, target) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    const { x, y, map } = instance.position;
    
    let newX = x;
    let newY = y;
    let heading = instance.position.heading;
    
    // Verificar si este NPC puede usar pathfinding
    const canPathfind = npcType.behavior.canPathfind || false;
    
    if (canPathfind && this.mapManager) {
      // Usar pathfinding A* para encontrar el camino
      const path = this.findPath(map, x, y, target.position.x, target.position.y, instanceId);
      
      if (path && path.length > 0) {
        // Tomar el primer paso del camino
        const nextStep = path[0];
        newX = nextStep.x;
        newY = nextStep.y;
        
        // Calcular heading basado en la dirección del movimiento
        const dx = newX - x;
        const dy = newY - y;
        if (dx > 0) heading = 2; // Este
        else if (dx < 0) heading = 4; // Oeste
        else if (dy > 0) heading = 3; // Sur
        else if (dy < 0) heading = 1; // Norte
      } else {
        // No hay camino disponible, el NPC se queda en su posición
        return;
      }
    } else {
      // Movimiento simple sin pathfinding (comportamiento original)
      const dx = target.position.x - x;
      const dy = target.position.y - y;
      
      // Moverse hacia el objetivo
      if (Math.abs(dx) > Math.abs(dy)) {
        newX += dx > 0 ? 1 : -1;
        heading = dx > 0 ? 2 : 4; // Este u Oeste
      } else {
        newY += dy > 0 ? 1 : -1;
        heading = dy > 0 ? 3 : 1; // Sur o Norte
      }
      
      const free = (nx, ny) => this.canNpcStand(npcType, map, nx, ny)
        && !this.isPositionOccupiedByNPC(nx, ny, map, instanceId)
        && !this.isPositionOccupiedByPlayer(nx, ny, map); // jugadores: SIEMPRE, sin excepciones
      if (!free(newX, newY)) {
        // Eje principal bloqueado: intenta rodear por el otro eje
        let altX = x, altY = y, altHeading = heading;
        if (newX !== x && dy !== 0) { altY = y + (dy > 0 ? 1 : -1); altHeading = dy > 0 ? 3 : 1; }
        else if (newY !== y && dx !== 0) { altX = x + (dx > 0 ? 1 : -1); altHeading = dx > 0 ? 2 : 4; }
        else return;
        if (!free(altX, altY)) return;
        newX = altX; newY = altY; heading = altHeading;
      }
    }
    
    // Actualizar posición
    instance.position.x = newX;
    instance.position.y = newY;
    instance.position.heading = heading;
    instance.lastMovement = Date.now();
    
    // Guardar sin bloquear (no await para evitar ParallelSaveError y DocumentNotFoundError)
    this.persistSoon(instance);
    
    // Broadcast movimiento
    this.io.to(instance.position.map).emit('npc_moved', {
      instanceId,
      position: {
        x: newX,
        y: newY,
        map: instance.position.map,
        heading
      }
    });
  }

  /**
   * Guarda el documento del NPC encadenando los save() para que nunca corran en
   * paralelo sobre el mismo documento (Mongoose lanza ParallelSaveError).
   */
  persist(instance) {
    this._dirty.delete(instance);
    const prev = this._saveChains.get(instance) || Promise.resolve();
    const next = prev.catch(() => {}).then(() => instance.save());
    this._saveChains.set(instance, next);
    return next;
  }

  /** Marca el NPC para guardarlo en el próximo volcado (movimiento, objetivo...). */
  persistSoon(instance) {
    this._dirty.add(instance);
  }

  /** Guarda de una vez todos los NPC con cambios pendientes. */
  async flushDirty() {
    const pending = [...this._dirty];
    this._dirty.clear();
    // Por tandas y cediendo el turno entre ellas: cientos de save() a la vez bloqueaban
    // el servidor unos cientos de ms cada volcado
    const CHUNK = this.PERSIST_FLUSH_CHUNK || 25;
    for (let i = 0; i < pending.length; i += CHUNK) {
      if (i > 0) await new Promise(r => setImmediate(r));
      await Promise.all(pending.slice(i, i + CHUNK).map(instance => this.persist(instance).catch(err => {
        if (err.name !== 'ParallelSaveError' && err.name !== 'DocumentNotFoundError') {
          console.error('Error guardando NPC:', err.message);
        }
      })));
    }
  }

  // ==================== DAMAGE & DEATH SYSTEM ====================

  async damageNPC(instanceId, attackerSocketId, attackerName, damage, opts = {}) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) {
      return { success: false, reason: 'NPC no encontrado' };
    }
    // Las mascotas de los Domadores no reciben daño de jugadores
    if (npcData.isPet) {
      return { success: false, reason: 'Es la mascota de un jugador', isPet: true };
    }
    // Si le pega una mascota, se revuelve contra la mascota (no contra su dueño)
    const foeType = opts.petId ? 'npc' : 'player';
    const foeId = opts.petId || attackerSocketId;
    
    const { instance, npcType } = npcData;
    
    // Verificar que está vivo
    if (!instance.state.isAlive) {
      return { success: false, reason: 'NPC ya está muerto' };
    }
    
    // Registrar daño
    instance.damageDealt.push({
      playerId: attackerSocketId,
      playerName: attackerName,
      damage,
      timestamp: new Date()
    });
    
    // Aplicar daño
    let fliesAway = false;
    const oldHp = instance.state.hp;
    instance.state.hp = Math.max(0, instance.state.hp - damage);
    const died = instance.state.hp === 0;
    
    if (died) {
      instance.state.isAlive = false;
      instance.deathTime = new Date();
      
      // Programar respawn
      instance.respawnScheduled = true;
      instance.respawnAt = new Date(Date.now() + npcType.spawnConfig.respawnTime);
    } else {
      // Si es hostil y no estaba en combate, establecer al atacante como objetivo
      if (npcType.behavior.hostile && instance.target.type === 'none') {
        instance.target.type = foeType;
        instance.target.id = foeId;
        instance.state.isInCombat = true;
      } else if (npcType.behavior.retaliates && instance.target.type === 'none') {
        // Animal: los que vuelan suelen escapar; el resto devuelve el golpe (flojo)
        if (npcType.behavior.flies && Math.random() < 0.6) {
          fliesAway = true;
        } else {
          instance.target.type = foeType;
          instance.target.id = foeId;
          instance.state.isInCombat = true;
          if (!this.combatTimers.has(instanceId)) this.startNPCAI(instanceId);
        }
      }
    }
    
    // Guardado en serie: el movimiento/IA también guardan este documento y un
    // save() en paralelo lanzaba ParallelSaveError, que cortaba el ataque antes
    // de avisar a los clientes (NPC "muerto" que seguía visible y sin respawn).
    await this.persist(instance).catch(err => {
      console.error('Error guardando daño de NPC:', err.message);
    });
    
    // Broadcast cambio de HP
    this.io.to(instance.position.map).emit('npc_hp_changed', {
      instanceId,
      hp: instance.state.hp,
      maxHp: instance.state.maxHp,
      damage,
      attackerName,
      ...(opts.missed ? { missed: true } : {})
    });
    
    console.log(`⚔️ ${attackerName} atacó a ${npcType.name} por ${damage} de daño (HP: ${oldHp} → ${instance.state.hp})`);
    
    if (died) {
      await this.handleNPCDeath(instanceId);
    } else if (fliesAway) {
      await this.flyAway(instanceId);
    }
    
    return {
      success: true,
      died,
      newHp: instance.state.hp,
      maxHp: instance.state.maxHp
    };
  }

  async handleNPCDeath(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { instance, npcType } = npcData;
    
    console.log(`💀 NPC ${npcType.name} (${instanceId}) murió`);
    
    // Detener movimiento y AI
    this.stopNPCTimers(instanceId);
    
    // Recompensas y botín: si algo falla aquí, el NPC debe desaparecer igualmente
    // en los clientes (npc_died) y respawnear.
    try {
    const rewards = instance.calculateRewards(
      npcType.rewards.experience,
      npcType.rewards.gold
    );
    
    // Distribuir experiencia y oro a los jugadores
    console.log(`\n💰 DISTRIBUYENDO RECOMPENSAS DE ${npcType.name}:`);
    console.log(`  Total jugadores participantes: ${rewards.distribution.length}`);
    
    // Grupos: la experiencia se reparte entre los compañeros cercanos (lo conecta server.js)
    const distribution = this.shareRewards ? this.shareRewards(rewards.distribution) : rewards.distribution;
    for (const reward of distribution) {
      console.log(`\n  Procesando recompensa para ${reward.playerName} (${reward.playerId}):`);
      console.log(`    EXP: ${reward.experience}, Oro: ${reward.gold}, Killer: ${reward.wasKiller}`);
      
      const player = this.rewardPlayer(reward.playerId);
      if (!player) {
        console.error(`    ❌ Jugador no encontrado en connectedPlayers`);
        continue;
      }
      
      console.log(`    ✅ Jugador encontrado: ${player.username}`);
      
      // Actualizar experiencia y oro del jugador en la BD
      console.log(`    🔄 Actualizando stats en BD...`);
      await this.updatePlayerRewards(reward.playerId, reward.experience, reward.gold);
      console.log(`    ✅ Stats actualizados en BD`);
      
      console.log(`    📤 Enviando evento npc_reward al cliente...`);
      this.io.to(reward.playerId).emit('npc_reward', {
        instanceId,
        npcName: npcType.name,
        experience: reward.experience,
        gold: reward.gold,
        wasKiller: reward.wasKiller,
        partyShare: !!reward.partyShare
      });
      console.log(`    ✅ Evento npc_reward enviado`);
      // Progreso de la misión de bienvenida (lo conecta server.js)
      if (this.onNPCKillReward) this.onNPCKillReward(reward.playerId, npcType.npcTypeId);
      
      console.log(`💰 ${reward.playerName} recibió ${reward.experience} EXP y ${reward.gold} oro (killer: ${reward.wasKiller})`);
    }
    console.log(`\n✅ RECOMPENSAS DISTRIBUIDAS\n`);
    
    // Botín: para quien lo remató
    const killer = rewards.distribution.find(r => r.wasKiller) || rewards.distribution[0];
    await this.dropNPCLoot(instanceId, killer?.playerId);
    hooks.emit('onKill', { npcType, instanceId, killerId: killer?.playerId ?? null, rewards: rewards.distribution });
    } catch (err) {
      console.error(`❌ Error repartiendo recompensas de ${npcType.name}:`, err.message);
    }
    
    // Broadcast muerte
    this.io.to(instance.position.map).emit('npc_died', {
      instanceId,
      npcName: npcType.name,
      position: instance.position
    });
    
    // Programar respawn
    this.scheduleRespawn(instanceId);
  }

  /**
   * Botín del monstruo (tabla de data/monsterLoot.js). Cae al suelo del mapa donde murió (GroundItems):
   * se avisa a todo el mapa (ground_item_added) y quien quiera lo recoge con ground_pickup, que lo mete en
   * el inventario del servidor. A quien lo remató se le manda además npc_loot_dropped para el aviso del chat.
   */
  async dropNPCLoot(instanceId, killerId = null, rng = Math.random) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData || !killerId) return [];
    const { instance, npcType } = npcData;
    const items = rollMonsterLoot(npcType.npcTypeId, rng);
    // Oro extra (solo monstruos con tabla de botín): más probable y más oro cuanto más nivel
    if (MONSTER_LOOT[npcType.npcTypeId]) {
      const gold = rollBonusGold(npcType, rng);
      if (gold > 0) items.push({ itemId: GOLD_ITEM, amount: gold });
    }
    if (items.length === 0) return items;
    const pos = instance.position || {};
    const map = pos.map;
    const drops = [];
    if (this.groundItems) {
      const placed = scatterLoot({
        items, map, x: Math.round(Number(pos.x) || 0), y: Math.round(Number(pos.y) || 0), rnd: rng,
        isWalkable: (m, x, y) => (this.mapManager?.isWalkable ? this.mapManager.isWalkable(m, x, y) : true)
      });
      for (const d of placed) {
        const { drop, evicted } = this.groundItems.add(d, null);
        for (const old of evicted) this.io.to(old.map).emit('ground_item_removed', { dropId: old.dropId, map: old.map });
        const pub = publicDrop(drop);
        drops.push(pub);
        this.io.to(map).emit('ground_item_added', pub);
      }
    }
    this.io.to(killerId).emit('npc_loot_dropped', {
      instanceId,
      npcName: npcType.name,
      position: instance.position,
      items,
      onGround: true,
      drops
    });
    console.log(`📦 ${npcType.name} dejó en el suelo: ${items.map(i => `${i.amount}x ${i.itemId}`).join(', ')}`);
    return items;
  }

  // ==================== RESPAWN SYSTEM ====================

  startRespawnLoop() {
    setInterval(async () => {
      await this.checkRespawns();
    }, 5000); // Cada 5 segundos
  }

  async checkRespawns() {
    try {
      const now = new Date();
      
      // Buscar NPCs listos para respawn
      const readyToRespawn = await NPCInstance.find({
        respawnScheduled: true,
        respawnAt: { $lte: now }
      });
      
      for (const instance of readyToRespawn) {
        await this.respawnNPC(instance.instanceId);
      }
      
    } catch (error) {
      console.error('❌ Error en checkRespawns:', error);
    }
  }

  scheduleRespawn(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return;
    
    const { npcType } = npcData;
    const respawnTime = npcType.spawnConfig.respawnTime || 15000;
    
    console.log(`⏰ ${npcType.name} respawneará en ${respawnTime / 1000} segundos`);
  }

  async respawnNPC(instanceId) {
    try {
      const instance = await NPCInstance.findOne({ instanceId });
      if (!instance) return;
      
      const npcType = await NPC.findOne({ npcTypeId: instance.npcTypeId });
      if (!npcType) return;
      
      // Resetear estado
      instance.state.isAlive = true;
      instance.state.hp = npcType.stats.maxHp;
      instance.state.maxHp = npcType.stats.maxHp;
      instance.state.bonusLevel = 0; // Reaparece sin los niveles del Pastor
      instance.state.isInCombat = false;
      instance.target.type = 'none';
      instance.target.id = null;
      instance.damageDealt = [];
      instance.respawnScheduled = false;
      instance.respawnAt = null;
      instance.deathTime = null;
      
      // Respawnear en posición original
      instance.position.x = instance.spawnPosition.x;
      instance.position.y = instance.spawnPosition.y;
      instance.position.heading = npcType.appearance.heading || 3;
      
      instance.spawnedAt = new Date();
      
      await instance.save();
      
      // Actualizar en memoria
      this.activeNPCs.set(instanceId, {
        instance,
        npcType,
        lastMovement: Date.now(),
        lastAttack: 0
      });
      
      // Broadcast respawn
      this.io.to(instance.position.map).emit('npc_respawned', {
        instanceId,
        npcTypeId: npcType.npcTypeId,
        name: npcType.name,
        type: npcType.type,
        description: npcType.description || '',
        look: getMonsterLook(npcType),
        variant: getLookVariant(getMonsterLook(npcType), instanceId),
        position: {
          x: instance.position.x,
          y: instance.position.y,
          map: instance.position.map
        },
        appearance: npcType.appearance,
        stats: {
          hp: instance.state.hp,
          maxHp: instance.state.maxHp,
          level: npcType.stats.level
        },
        behavior: npcType.behavior
      });
      
      // Reiniciar timers
      if (npcType.behavior.movement !== 'static') {
        this.startNPCMovement(instanceId);
      }
      
      if (npcType.behavior.hostile) {
        this.startNPCAI(instanceId);
      }
      
      console.log(`✨ NPC respawneado: ${npcType.name} (${instanceId})`);
      
    } catch (error) {
      console.error('❌ Error al respawnear NPC:', error);
    }
  }

  // ==================== PATHFINDING SYSTEM ====================

  /**
   * Implementación del algoritmo A* para pathfinding
   * @param {string} mapId - ID del mapa
   * @param {number} startX - X inicial
   * @param {number} startY - Y inicial
   * @param {number} goalX - X destino
   * @param {number} goalY - Y destino
   * @param {string} excludeInstanceId - ID del NPC a excluir en colisiones
   * @returns {Array|null} Array de posiciones [{x, y}] o null si no hay camino
   */
  findPath(mapId, startX, startY, goalX, goalY, excludeInstanceId = null) {
    const pathType = excludeInstanceId ? this.activeNPCs.get(excludeInstanceId)?.npcType : null;
    // Heurística: distancia Manhattan
    const heuristic = (x, y) => Math.abs(x - goalX) + Math.abs(y - goalY);
    
    // Nodo del algoritmo A*
    class Node {
      constructor(x, y, g, h, parent = null) {
        this.x = x;
        this.y = y;
        this.g = g; // Costo desde el inicio
        this.h = h; // Heurística al destino
        this.f = g + h; // Costo total
        this.parent = parent;
      }
    }
    
    const openSet = [new Node(startX, startY, 0, heuristic(startX, startY))];
    const closedSet = new Set();
    const visited = new Map();
    
    visited.set(`${startX},${startY}`, 0);
    
    // Limitar iteraciones para evitar bucles infinitos
    const MAX_ITERATIONS = 200;
    let iterations = 0;
    
    while (openSet.length > 0 && iterations < MAX_ITERATIONS) {
      iterations++;
      
      // Obtener nodo con menor f
      openSet.sort((a, b) => a.f - b.f);
      const current = openSet.shift();
      
      // ¿Llegamos al destino?
      if (current.x === goalX && current.y === goalY) {
        // Reconstruir camino
        const path = [];
        let node = current;
        while (node.parent) {
          path.unshift({ x: node.x, y: node.y });
          node = node.parent;
        }
        return path;
      }
      
      closedSet.add(`${current.x},${current.y}`);
      
      // Explorar vecinos (4 direcciones)
      const neighbors = [
        { x: current.x, y: current.y - 1 }, // Norte
        { x: current.x + 1, y: current.y }, // Este
        { x: current.x, y: current.y + 1 }, // Sur
        { x: current.x - 1, y: current.y }  // Oeste
      ];
      
      for (const neighbor of neighbors) {
        const key = `${neighbor.x},${neighbor.y}`;
        
        // Saltar si ya está en closed set
        if (closedSet.has(key)) continue;
        
        // Verificar colisiones
        const isWalkable = this.canNpcStand(pathType, mapId, neighbor.x, neighbor.y);
        const hasNPC = this.isPositionOccupiedByNPC(neighbor.x, neighbor.y, mapId, excludeInstanceId);
        const hasPlayer = this.isPositionOccupiedByPlayer(neighbor.x, neighbor.y, mapId);
        
        // Permitir el destino incluso si hay un jugador (para atacar)
        const isGoal = neighbor.x === goalX && neighbor.y === goalY;
        
        if (!isWalkable || hasNPC || (hasPlayer && !isGoal)) {
          continue;
        }
        
        const g = current.g + 1;
        const h = heuristic(neighbor.x, neighbor.y);
        
        // Si ya visitamos este nodo con mejor costo, saltar
        if (visited.has(key) && visited.get(key) <= g) {
          continue;
        }
        
        visited.set(key, g);
        openSet.push(new Node(neighbor.x, neighbor.y, g, h, current));
      }
    }
    
    // No se encontró camino
    return null;
  }

  // ==================== COLLISION DETECTION ====================

  isPositionOccupiedByNPC(x, y, mapId, excludeInstanceId = null) {
    for (const [instanceId, npcData] of this.activeNPCs) {
      // Excluir el NPC actual
      if (instanceId === excludeInstanceId) {
        continue;
      }
      
      const { instance } = npcData;
      
      // Solo verificar NPCs vivos en el mismo mapa
      if (instance.position.map === mapId && 
          instance.state.isAlive && 
          instance.position.x === x && 
          instance.position.y === y) {
        return true;
      }
    }
    
    return false;
  }

  isPositionOccupiedByPlayer(x, y, mapId) {
    const playersInMap = this.getPlayersInMap(mapId);
    
    for (const player of playersInMap) {
      if (player.position.x === x && player.position.y === y) {
        return true;
      }
    }
    
    return false;
  }

  // ==================== UTILITY METHODS ====================

  /**
   * Actualizar las recompensas (experiencia y oro) de un jugador
   * @param {string} playerId - Socket ID del jugador
   * @param {number} experience - Experiencia base ganada
   * @param {number} gold - Oro ganado
   */
  async updatePlayerRewards(playerId, experience, gold) {
    try {
      // Jugadores conectados y bots (server.js asigna getRewardPlayer; si no, solo jugadores)
      const player = this.rewardPlayer(playerId);
      
      if (!player) {
        console.error(`❌ No se pudo encontrar jugador con ID: ${playerId}`);
        return;
      }

      console.log(`  ✅ Jugador encontrado: ${player.username} (${player.characterId})`);

      // Buscar el personaje en la BD (los bots tienen su propio «personaje»: lo conecta server.js con loadCharacter)
      const character = this.loadCharacter ? await this.loadCharacter(playerId, player) : await Character.findById(player.characterId);
      
      if (!character) {
        console.error(`❌ No se pudo encontrar personaje en BD: ${player.characterId}`);
        return;
      }

      // Aplicar modificador de clase a la experiencia
      // Sabiduría de los objetos con rareza: +N% de experiencia
      const xpBonus = equipmentAffixes(character.equipment).xp;
      const modifiedExp = Math.round(applyClassModifier(experience, character.class) * (100 + xpBonus) / 100);
      console.log(`  💫 EXP modificada por clase ${character.class}: ${experience} → ${modifiedExp}`);

      // Experiencia de descanso: duplica la ganancia mientras quede bolsa (systems/RestedExp.js)
      const rest = applyRest(modifiedExp, character.restExp);
      character.restExp = rest.restExp;

      // Añadir oro primero
      character.stats.gold = (character.stats.gold || 0) + gold;

      // Añadir experiencia y verificar level ups
      const result = character.addExperience(rest.total);

      // Guardar cambios en BD
      await character.save();

      console.log(`📈 ${player.username}: +${rest.total} EXP (descanso +${rest.bonus}) (${result.currentExp}/${result.expForNext}), +${gold} oro (${character.stats.gold})`);

      // Si hubo level ups, notificar al jugador
      if (result.levelUps && result.levelUps.length > 0) {
        // Pasar de nivel 7 libera su hada: el poblado de las hadas crece (recuento al momento)
        if (result.levelUps.some(l => l.oldLevel <= FAIRY_MAX_LEVEL && l.newLevel > FAIRY_MAX_LEVEL)) freedFairies.invalidate();
        console.log(`\n🎉🎉🎉 ${player.username} SUBIÓ ${result.levelUps.length} NIVEL(ES)! 🎉🎉🎉`);
        
        for (const levelUp of result.levelUps) {
          console.log(`  Nivel: ${levelUp.oldLevel} → ${levelUp.newLevel}`);
          console.log(`  HP: +${levelUp.hpGained} → ${levelUp.newMaxHp} (curado a ${character.stats.hp})`);
          console.log(`  Mana: +${levelUp.manaGained} → ${levelUp.newMaxMana} (curado a ${character.stats.mana})`);
          console.log(`  Stats:`, levelUp.newStats);
        }
        
        console.log(`  EXP sobrante: ${result.currentExp}/${result.expForNext}\n`);

        // Enviar evento detallado de level up al cliente
        console.log(`  📤 Enviando evento level_up al cliente...`);
        this.io.to(playerId).emit('level_up', {
          skillPoints: character.skillPoints ?? 0,
          levelsGained: result.levelUps.length,
          newLevel: result.currentLevel,
          currentExp: result.currentExp,
          expForNext: result.expForNext,
          newMaxHp: character.stats.maxHp,
          newMaxMana: character.stats.maxMana,
          newMaxStamina: character.stats.maxStamina,
          currentHp: character.stats.hp,
          currentMana: character.stats.mana,
          currentStamina: character.stats.stamina,
          newStats: result.levelUps[result.levelUps.length - 1].newStats,
          levelUpDetails: result.levelUps
        });
        console.log(`  ✅ Evento level_up enviado\n`);

        // Actualizar el nivel en connectedPlayers (ya tenemos la referencia del objeto, basta con mutarlo)
        player.level = result.currentLevel;
        // La subida de nivel cura del todo: la vida en memoria del servidor también (ver HealthValidator)
        player.maxHp = character.stats.maxHp;
        if (!player.isGhost && player.isAlive !== false) player.hp = character.stats.hp;
      }

      // Siempre enviar actualización de stats (incluso sin level up)
      this.io.to(playerId).emit('stats_update', {
        experience: result.currentExp,
        expForNext: result.expForNext,
        gold: character.stats.gold,
        level: result.currentLevel,
        hp: character.stats.hp,
        maxHp: character.stats.maxHp,
        mana: character.stats.mana,
        maxMana: character.stats.maxMana,
        expGained: rest.total,
        restBonus: rest.bonus,
        restExp: rest.restExp
      });

    } catch (error) {
      console.error('❌ Error al actualizar recompensas:', error);
    }
  }

  /**
   * Limpiar un jugador como objetivo de todos los NPCs
   * Se llama cuando un jugador muere o se desconecta
   */
  async clearPlayerAsTarget(socketId) {
    console.log(`\n🧹🧹🧹 LIMPIANDO ${socketId} COMO OBJETIVO DE NPCs 🧹🧹🧹`);
    console.log(`  Total NPCs activos: ${this.activeNPCs.size}`);
    
    let clearedCount = 0;
    let checkedCount = 0;
    
    for (const [instanceId, npcData] of this.activeNPCs) {
      checkedCount++;
      const { instance, npcType } = npcData;
      
      console.log(`  Revisando NPC ${checkedCount}/${this.activeNPCs.size}: ${npcType.name} (${instanceId})`);
      console.log(`    Target: type=${instance.target.type}, id=${instance.target.id}`);
      console.log(`    ¿Es el objetivo?: ${instance.target.type === 'player' && instance.target.id === socketId}`);
      
      // Si este NPC tiene al jugador como objetivo
      if (instance.target.type === 'player' && instance.target.id === socketId) {
        console.log(`    ✓✓✓ ${npcType.name} ESTABA PERSIGUIENDO - RESETEANDO`);
        
        // Resetear objetivo
        instance.target.type = 'none';
        instance.target.id = null;
        instance.state.isInCombat = false;
        
        // Actualizar en memoria también
        npcData.instance = instance;
        
        // Guardar en BD (await para asegurar que se guarda)
        try {
          await this.persist(instance);
          console.log(`    ✓ Guardado en BD exitosamente`);
        } catch (err) {
          if (err.name !== 'ParallelSaveError') {
            console.error(`    ❌ Error guardando: ${err.message}`);
          }
        }
        
        clearedCount++;
      }
    }
    
    console.log(`\n📊 RESUMEN DE LIMPIEZA:`);
    console.log(`  NPCs revisados: ${checkedCount}`);
    console.log(`  NPCs limpiados: ${clearedCount}`);
    
    if (clearedCount > 0) {
      console.log(`✅✅✅ ${clearedCount} NPC(s) DEJARON DE PERSEGUIR\n`);
    } else {
      console.log(`ℹ️ Ningún NPC estaba persiguiendo a este jugador\n`);
    }
  }

  stopNPCTimers(instanceId) {
    this.movementTimers.delete(instanceId);
    this.combatTimers.delete(instanceId);
  }

  getPlayersInMap(mapId) {
    // Esta función debe ser proporcionada por el servidor principal
    // Por ahora retornamos array vacío
    return [];
  }

  /** Quien puede cobrar recompensas: jugadores y, si server.js lo conecta, bots */
  rewardPlayer(socketId) {
    return this.getRewardPlayer ? this.getRewardPlayer(socketId) : this.getPlayer(socketId);
  }

  getPlayer(socketId) {
    // Esta función debe ser proporcionada por el servidor principal
    // Por ahora retornamos null
    return null;
  }

  /** Datos de un NPC para los clientes (npc_spawned / lista del mapa). Las mascotas llevan petOf */
  npcPayload(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData) return null;
    const { instance, npcType } = npcData;
    const payload = {
      instanceId,
      npcTypeId: npcType.npcTypeId,
      name: npcType.name,
      // Para el diálogo de los NPCs no hostiles (cliente: GameLoop / ServerNPCDialogue)
      type: npcType.type,
      description: npcType.description || '',
      look: getMonsterLook(npcType),
      variant: getLookVariant(getMonsterLook(npcType), instanceId),
      position: instance.position,
      appearance: npcType.appearance,
      stats: {
        hp: instance.state.hp,
        maxHp: instance.state.maxHp,
        level: this.npcLevel(npcData)
      },
      behavior: npcType.behavior,
      isAlive: true
    };
    if (isAnimalType(npcType)) payload.isAnimal = true;
    if (npcData.bonusLevel) payload.bonusLevel = npcData.bonusLevel;
    if (npcData.isPet) {
      payload.petOf = { characterId: npcData.ownerCharId, socketId: npcData.ownerSocketId, name: npcData.ownerName };
    }
    return payload;
  }

  async getNPCsInMap(mapId) {
    return this.npcsInMapSync(mapId);
  }

  /** NPCs vivos del mapa (síncrono: lo usa la vista de mapas contiguos en cada tick) */
  npcsInMapSync(mapId) {
    const npcsInMap = [];
    
    for (const [instanceId, npcData] of this.activeNPCs) {
      const { instance } = npcData;
      
      if (instance.position.map === mapId && instance.state.isAlive) {
        npcsInMap.push(this.npcPayload(instanceId));
      }
    }
    
    return npcsInMap;
  }

  /** Domado: el animal salvaje desaparece (sin recompensas) y reaparece salvaje como si hubiera muerto */
  async removeForTaming(instanceId) {
    const npcData = this.activeNPCs.get(instanceId);
    if (!npcData || npcData.isPet) return;
    const { instance, npcType } = npcData;
    this.stopNPCTimers(instanceId);
    instance.state.isAlive = false;
    instance.state.hp = 0;
    instance.state.isInCombat = false;
    instance.target.type = 'none';
    instance.target.id = null;
    instance.deathTime = new Date();
    instance.respawnScheduled = true;
    instance.respawnAt = new Date(Date.now() + (npcType.spawnConfig?.respawnTime || 15000));
    await this.persist(instance).catch(err => console.error('Error guardando NPC domado:', err.message));
    this.io.to(instance.position.map).emit('npc_died', {
      instanceId, npcName: npcType.name, position: instance.position, tamed: true
    });
  }

  // ==================== CLEANUP ====================

  cleanup() {
    console.log('🧹 Limpiando NPCManager...');
    
    // Detener todos los timers
    for (const [instanceId] of this.activeNPCs) {
      this.stopNPCTimers(instanceId);
    }
    
    this.activeNPCs.clear();
    this.movementTimers.clear();
    this.combatTimers.clear();
    this.respawnTimers.clear();
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    
    console.log('✅ NPCManager limpiado');
  }
}

export default NPCManager;