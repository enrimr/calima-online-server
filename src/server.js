import { animalCrimePoints } from './data/onlineSpawns.js';
import { findNearbyPriest } from './systems/PriestCheck.js';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import connectDB, { isDBConnected } from './config/database.js';
import { GAME_CONFIG, validateConfig } from './config/gameConfig.js';
import authRoutes from './routes/authRoutes.js';
import characterRoutes from './routes/characterRoutes.js';
import Character from './models/Character.js';
import { StatusEffects } from './systems/StatusEffects.js';
import { verifyAccessToken } from './systems/AuthToken.js';
import User from './models/User.js';
import { sanitizeChatMessage, CHAT_TYPES } from './systems/ChatSanitizer.js';
import NPCManager from './systems/NPCManager.js';
import { BotManager, mongooseBotStore, isBotSocketId } from './systems/BotManager.js';
import Bot from './models/Bot.js';
import { getInstance as getMapManager } from './systems/MapManager.js';
import PureWebSocketBridge from './systems/PureWebSocketBridge.js';
import { GuardSystem } from './systems/GuardSystem.js';
import { validateReportedStats, isDead } from './systems/HealthValidator.js';
import { STATUS_SPELLS } from './systems/StatusEffects.js';
import { loadCorsConfig } from './config/cors.js';
import { PartySystem } from './systems/PartySystem.js';
import { TradeSystem, applyTrade, applyBankOp } from './systems/TradeSystem.js';
import { playerMeleeDamage, spellDamage } from './config/balance.js';
import { equipmentAffixes } from './data/itemRarity.js';

// Cargar variables de entorno
dotenv.config();

// Validar configuración del juego
validateConfig();

// Conectar a la base de datos
connectDB();

// Orígenes CORS: CORS_ORIGIN / FRONTEND_URLS (ver src/config/cors.js)
const { origins: corsOriginList, isAllowedOrigin } = loadCorsConfig();
console.log(`🌐 CORS orígenes permitidos: ${corsOriginList.join(', ')} (+ *.enri.me)`);

const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: origen no permitido → ${origin}`));
    }
  },
  credentials: true
};

// Crear aplicación Express

// Mínimo entre dos golpes PvP del mismo jugador (el cliente usa 1500 ms; margen para la latencia)
const PVP_ATTACK_MIN_INTERVAL_MS = 700;

const app = express();
const httpServer = createServer(app);

// Configurar Socket.io
const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: origen no permitido → ${origin}`));
      }
    },
    methods: ['GET', 'POST'],
    credentials: true
  },
  pingTimeout: 60000,
  pingInterval: 25000
});

// Detrás del proxy de Railway: la IP real del cliente va en X-Forwarded-For (necesario para el rate limit)
app.set('trust proxy', parseInt(process.env.TRUST_PROXY_HOPS) || 1);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.warn('⚠️ JWT_SECRET no definido o demasiado corto (<32 caracteres): usa un secreto largo y aleatorio');
}

// Middleware de seguridad
app.use(helmet());

// CORS
app.use(cors(corsOptions));

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutos
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  message: 'Demasiadas peticiones desde esta IP, por favor intenta de nuevo más tarde'
});

app.use('/api/', limiter);

// Límite estricto contra fuerza bruta en login/registro (solo cuentan los intentos fallidos)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo' }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Body parser
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Rutas API
import adminRoutes from './routes/adminRoutes.js';
import maintenanceRoutes from './routes/maintenanceRoutes.js';
import mapRoutes from './routes/mapRoutes.js';
import { checkFactionChange } from './systems/FactionRules.js';
import { PvpEvent, pvpAllowed } from './systems/PvpEvent.js';
import { TUTORIAL_QUEST, recordTutorialEvent, normalizeTutorialState, tutorialSnapshot, CLIENT_TUTORIAL_ACTIONS } from './systems/Tutorial.js';
import { reconcileInventory, newLedger, grantCredits } from './systems/ItemLedger.js';
import { ensureSkillPoints, spendSkillPoint, tameAttemptExp, SkillAccrual, SAIL_SKILL_EXP, PET_HIT_TAMING_EXP, PET_HURT_TAMING_EXP } from './systems/SkillTraining.js';
import { shopBuy, shopSell, shopsNear, craftItem, gatherAttempt, GatherNodes, MerchantStock, gainSkillExp, tradingExp } from './systems/Economy.js';
import { ResourceNodeIndex } from './systems/ResourceNodes.js';
import { smithCraft, gainSmithingExp, dropSmelted, pickupSmelted, MAX_GROUND_DROPS } from './systems/Smithing.js';
import { consumeWood, checkVesselRequirements, addBoatItem, hasAnyVessel, isVessel, VESSELS, BOAT_ITEM } from './systems/Boat.js';
import { sanitizeWorkState } from './systems/WorkState.js';
import { isTameable, tameChance, TAME_RANGE } from './systems/Professions.js';
import { PetSystem } from './systems/PetSystem.js';
import { resolveOverlap } from './systems/SpawnPlacement.js';
import NPCModel from './models/NPC.js';
import { outOfAttackRange, xy, resolveAttackType, attackRange, ATTACK_RANGE } from './systems/AttackRange.js';
import { chargeSpell, refundSpell, mergeReportedSpells } from './systems/SpellRules.js';
import { applyPlayerDamage } from './systems/PlayerDamage.js';
import { useArrow, settleArrows, takePendingArrows, removeArrows } from './systems/Ammo.js';
app.use('/api/auth', authRoutes);
app.use('/api/characters', characterRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin/maintenance', maintenanceRoutes);
app.use('/api/maps', mapRoutes);

// Ruta de salud
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Servidor funcionando correctamente',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database: isDBConnected() ? 'connected' : 'disconnected',
    // Jugadores con personaje en juego (web + Godot), para el indicador de los clientes
    onlinePlayers: connectedPlayers.size
  });
});

// Ruta principal
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Calima Online Server API',
    version: '1.0.0',
    endpoints: {
      auth: '/api/auth',
      characters: '/api/characters',
      health: '/health'
    }
  });
});

// Manejo de errores 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Ruta no encontrada'
  });
});

// Manejo de errores global
app.use((err, req, res, next) => {
  console.error('Error:', err.stack);
  const status = err.status || err.statusCode || 500;
  // No filtrar detalles internos en errores 5xx
  res.status(status).json({
    success: false,
    message: status < 500 && err.expose !== false ? err.message : 'Error interno del servidor'
  });
});

// ==================== SOCKET.IO ====================

// Almacenar jugadores conectados
const connectedPlayers = new Map(); // socketId -> { userId, characterId, username, position, map }
const characterSockets = new Map(); // characterId -> socketId (para desconexión forzada)
const adminLockedSockets = new Set(); // sockets cuyo personaje editó un admin: se ignoran sus guardados hasta desconectar

// ==================== PURE WEBSOCKET BRIDGE ====================

// Inicializar WebSocket Bridge (puerto 3002) para Godot
const wsBridge = new PureWebSocketBridge(httpServer, io, connectedPlayers);
wsBridge.initialize();

// ==================== NPC SYSTEM ====================

// Inicializar NPCManager
const npcManager = new NPCManager(io);
// Mascotas del Domador (siguen al dueño, luchan a su lado y se guardan en Character.pet)
const petSystem = new PetSystem({ io, npcManager, Character, NPC: NPCModel });
npcManager.petSystem = petSystem;
petSystem.findSocket = (characterId) => characterSockets.get(String(characterId)) || null;
const statusEffects = new StatusEffects({ io, npcManager, connectedPlayers });
statusEffects.onPersist = (characterId, value) =>
  Character.findByIdAndUpdate(characterId, { 'state.isPoisoned': value }).exec();
npcManager.statusEffects = statusEffects;
const guardSystem = new GuardSystem({ io, mapManager: null, connectedPlayers, npcManager });
guardSystem.onJustice = (player, criminalStatus) =>
  Character.findByIdAndUpdate(player.characterId, { criminalStatus }).exec();

// Conectar funciones auxiliares del NPCManager con los datos del servidor
npcManager.getPlayersInMap = (mapId) => {
  return getPlayersInMap(mapId, null, false); // los NPCs no persiguen a los bots
};

// Misión de bienvenida: registrar un evento para un jugador conectado
function tutorialEvent(socketId, event, amount = 1) {
  const player = connectedPlayers.get(socketId);
  return recordTutorialEvent({ io, Character, player, socketId }, event, amount)
    .catch(err => console.error('Error en tutorial:', err));
}
npcManager.onNPCKillReward = (socketId) => tutorialEvent(socketId, 'kill');

// ===== GRUPOS, COMERCIO Y BANCO =====
const emitTo = (sid, ev, data) => io.to(sid).emit(ev, data);
const partySystem = new PartySystem({ players: connectedPlayers, emit: emitTo });
npcManager.shareRewards = (distribution) => partySystem.shareRewards(distribution);
setInterval(() => partySystem.tick(), 1000);

// Tras un comercio/banco, el servidor manda el inventario real: durante unos segundos
// se ignora el inventario/oro que reporte el cliente (podría ser anterior al cambio).
const INVENTORY_LOCK_MS = 4000;

// Existencias de los mercaderes (compartidas) y árboles/vetas de cada mapa: los decide el servidor
const merchantStock = new MerchantStock();
const resourceNodes = new ResourceNodeIndex(id => mapManager.getMap(id));
const stockOf = (map, npc) => (npc ? { ...merchantStock.get(map, npc).items } : null);
/** Sube una profesión en el personaje guardado (Economy.gainSkillExp) */
function trainSkill(character, skill, baseExp, times = 1) {
  if (!character.skills) character.skills = {};
  if (!character.skillExp || typeof character.skillExp !== 'object') character.skillExp = {};
  const g = gainSkillExp({ skills: character.skills, skillExp: character.skillExp, cls: character.class, skill, baseExp, times });
  character.markModified('skills');
  character.markModified('skillExp');
  return { skill, level: g.level, exp: g.exp, levelsGained: g.levelsGained };
}

// Navegar y los golpes de la mascota dan exp muy a menudo: se acumula y se guarda cada pocos segundos
const SKILL_FLUSH_MS = 3000;
function accrueSkill(socketId, skill, baseExp) {
  const player = connectedPlayers.get(socketId);
  if (!player?.characterId) return;
  const acc = (player.skillAccrual ||= new SkillAccrual());
  acc.add(skill, baseExp);
  if (!acc.timer) acc.timer = setTimeout(() => flushSkillAccrual(socketId), SKILL_FLUSH_MS);
}
/** Guarda la exp acumulada (en la cola del socket, como update_stats) y manda skill_training */
function flushSkillAccrual(socketId, player = connectedPlayers.get(socketId)) {
  const acc = player?.skillAccrual;
  if (!acc) return Promise.resolve();
  if (acc.timer) { clearTimeout(acc.timer); acc.timer = null; }
  const run = async () => {
    const items = acc.drain();
    if (!items.length) return;
    const character = await Character.findById(player.characterId);
    if (!character) return;
    const last = {};
    for (const it of items) {
      const t = trainSkill(character, it.skill, it.baseExp, it.times);
      // times: acciones incluidas, para que la web descuente lo que ya estimó (SkillPrediction.js)
      last[it.skill] = { ...t, levelsGained: (last[it.skill]?.levelsGained || 0) + t.levelsGained, times: (last[it.skill]?.times || 0) + it.times };
    }
    await character.save();
    io.to(socketId).emit('skill_training', { trainings: Object.values(last) });
  };
  return (player.enqueue ? player.enqueue(run) : run()).catch(err => console.error('Error guardando skills:', err));
}
// Domar sube con cada golpe en el que participa tu mascota (atacando o recibiendo)
petSystem.onPetCombat = (ownerSocketId, hit) => accrueSkill(ownerSocketId, 'TAMING', hit ? PET_HIT_TAMING_EXP : PET_HURT_TAMING_EXP);

const ledgerOf = player => (player.itemLedger ||= newLedger());
// El botín que rueda el servidor es lo único que el cliente puede añadirse "gratis" (ver ItemLedger)
npcManager.onLoot = (sid, items) => { const p = connectedPlayers.get(sid); if (p) grantCredits(ledgerOf(p), items); };

/**
 * Inventario que reporta el cliente: se aceptan bajadas, pero cada objeto nuevo tiene que ser un crédito
 * del servidor (botín; ItemLedger). Compras, recolección y fabricación las hace el servidor (Economy.js). Lo demás se descarta y se le reenvía al cliente el inventario real.
 * @returns {{ equipment: Object|null, rejected: Object }}
 */
function acceptReportedInventory(socket, player, character, reported, reportedEquipment = null) {
  if (!Array.isArray(reported) || Date.now() < (player.inventoryLockUntil || 0)) return { equipment: reportedEquipment, rejected: {} };
  const r = reconcileInventory({ stored: character.inventory, reported, reportedEquipment: reportedEquipment || {}, ledger: ledgerOf(player) });
  character.inventory = r.inventory;
  character.markModified('inventory');
  if (Object.keys(r.rejected).length) {
    console.warn(`⚠️ [${player.username}] objetos sin origen válido descartados: ${Object.entries(r.rejected).map(([id, n]) => `${n}x ${id}`).join(', ')}`);
    player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
    socket.emit('inventory_sync', { inventory: r.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })) });
  }
  return { equipment: reportedEquipment ? r.equipment : null, rejected: r.rejected };
}
function syncInventory(sid, character) {
  const p = connectedPlayers.get(sid);
  if (p) p.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
  emitTo(sid, 'inventory_sync', {
    inventory: character.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })),
    gold: character.stats.gold,
    bank: { items: (character.bank?.items || []).map(i => ({ itemId: i.itemId, quantity: i.quantity })), gold: character.bank?.gold || 0 }
  });
}

const tradeSystem = new TradeSystem({
  players: connectedPlayers,
  emit: emitTo,
  execute: async (a, b) => {
    const pa = connectedPlayers.get(a.sid), pb = connectedPlayers.get(b.sid);
    if (!pa || !pb) return { ok: false, reason: 'El otro jugador se ha desconectado' };
    const [ca, cb] = await Promise.all([Character.findById(pa.characterId), Character.findById(pb.characterId)]);
    if (!ca || !cb) return { ok: false, reason: 'Personaje no encontrado' };
    const r = applyTrade(ca, a.offer, cb, b.offer);
    if (!r.ok) return r;
    ca.inventory = r.invA; ca.stats.gold = r.goldA;
    cb.inventory = r.invB; cb.stats.gold = r.goldB;
    await Promise.all([ca.save(), cb.save()]);
    syncInventory(a.sid, ca);
    syncInventory(b.sid, cb);
    console.log(`🤝 Comercio ${pa.username} ⇄ ${pb.username}: ${JSON.stringify(a.offer)} ⇄ ${JSON.stringify(b.offer)}`);
    return { ok: true };
  }
});

npcManager.getPlayer = (socketId) => {
  return connectedPlayers.get(socketId) || null;
};

// ==================== MAP SYSTEM ====================

// Inicializar MapManager
const mapManager = getMapManager();

// ==================== BOTS DEL MULTIJUGADOR ====================
// Jugadores simulados por el servidor; se gestionan desde el admin (/api/admin/bots)
const botManager = new BotManager({ io, store: mongooseBotStore(Bot), mapManager });
app.locals.botManager = botManager;
// Evento «todos contra todos» (lo activan admin/moderador desde /api/admin/pvp-event)
const pvpEvent = new PvpEvent();
app.locals.pvpEvent = pvpEvent;
app.locals.io = io;
app.locals.mapManager = mapManager;

// Inicializar sistemas después de que la base de datos esté conectada
setTimeout(async () => {
  try {
    // Inicializar MapManager (cargar mapas)
    await mapManager.loadAllMaps();
    console.log('✅ MapManager inicializado correctamente');
    
    // IMPORTANTE: Asignar MapManager al NPCManager para colisiones
    npcManager.mapManager = mapManager;
    console.log('✅ MapManager asignado a NPCManager');

    // Bots del multijugador (no bloquea el resto del arranque)
    botManager.load()
      .then(n => console.log(`✅ BotManager: ${n} bots`))
      .catch(e => console.error('❌ Error cargando bots:', e.message));
    botManager.start(GAME_CONFIG.bots?.tickMs ?? 1000);
    
    // Inicializar NPCManager
    await npcManager.initialize();
    console.log('✅ NPCManager inicializado correctamente');

    // Guardias de ciudad (de los JSON de mapas)
    guardSystem.mapManager = mapManager;
    guardSystem.criminalThreshold = GAME_CONFIG.factions?.criminalThreshold ?? 50;
    console.log(`✅ GuardSystem: ${guardSystem.load()} guardias`);
    guardSystem.start();
    
    // Hacer NPCManager disponible globalmente para controllers
    app.locals.npcManager = npcManager;
  } catch (error) {
    console.error('❌ Error al inicializar sistemas:', error);
  }
}, 2000); // Esperar 2 segundos para asegurar conexión a BD

// Timer para guardado automático periódico (configurado en gameConfig.js)
const AUTOSAVE_INTERVAL = GAME_CONFIG.autosave.interval;
setInterval(async () => {
  // Log comentado para evitar spam en consola
  // console.log(`🔄 Guardado automático: ${connectedPlayers.size} jugadores online`);
  
  // Una sola operación con los jugadores que se han movido desde el último guardado
  const moved = [...connectedPlayers.values()].filter(p => p.positionDirty && p.characterId && p.position);
  if (moved.length) {
    for (const p of moved) p.positionDirty = false;
    const now = new Date();
    try {
      await Character.bulkWrite(moved.map(p => ({
        updateOne: {
          filter: { _id: p.characterId },
          update: { $set: { 'position.x': p.position.x, 'position.y': p.position.y, 'position.map': p.map, lastPlayed: now } }
        }
      })), { ordered: false });
    } catch (error) {
      for (const p of moved) p.positionDirty = true; // reintentar en el siguiente ciclo
      console.error('Error en guardado automático de posiciones:', error.message);
    }
  }
  botManager.saveAll().catch(err => console.error('Error guardando bots:', err.message));
}, AUTOSAVE_INTERVAL);

// Middleware de autenticación para Socket.io
io.use(async (socket, next) => {
  try {
    // Mismo control que la API: firma, expiración, cuenta activa, no baneada y contraseña no cambiada
    const { decoded } = await verifyAccessToken(socket.handshake.auth?.token, (id) => User.findById(id));
    socket.userId = decoded.userId;
    next();
  } catch (error) {
    next(new Error('Token inválido'));
  }
});

// Eventos de Socket.io
// Daño [min, max] de los hechizos ofensivos (mismos valores que SpellTypes.js del front web)

// Estado de todas las puertas de un mapa (al entrar al juego o cambiar de mapa)
function sendDoorsState(socket, map) {
  socket.emit('doors_state', { map, doors: mapManager.getDoorStates(map) });
}

io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado: ${socket.id}`);

  // Unirse al juego con un personaje
  socket.on('join_game', async (data) => {
    console.log(`📥 [${socket.id}] Recibido join_game:`, data);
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

      // Barca construida antes de que fuera un objeto: el objeto «Barca» va al inventario (y se ve en el admin)
      if (character.hasBoat && !hasAnyVessel(character.inventory)) {
        const fix = addBoatItem(character.inventory);
        if (fix.added) { character.inventory = fix.inventory; character.markModified('inventory'); }
      }

      // Puntos de habilidad (personajes antiguos: se calculan con su nivel)
      ensureSkillPoints(character);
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
          sid !== socket.id && p.map === savedPosition.map && p.position?.x === x && p.position?.y === y)
      });
      savedPosition.x = freeTile.x;
      savedPosition.y = freeTile.y;

      // Mapear race de número a string para el cliente
      const raceMap = { 1: 'human', 2: 'dwarf', 3: 'creature' };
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
      // Personajes veteranos (anteriores a la misión) no la empiezan
      if (playerData.tutorial.step === 0 && playerData.tutorial.progress === 0 && (character.stats.level || 1) >= 5) {
        playerData.tutorial = { step: TUTORIAL_QUEST.steps.length, progress: 0, done: true };
      }
      // Cola del socket (serial): lo que guarda el personaje va en orden con update_stats
      playerData.enqueue = fn => serial(fn)();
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
        mapsVersion: mapManager.mapsVersion
      };

      console.log(`📤 [${socket.id}] Enviando game_joined a ${playerData.username}...`);
      console.log(`  - characterData.name: ${character.name}`);
      console.log(`  - onlinePlayers.length: ${playersInMap.length}`);
      console.log(`  - startPosition:`, savedPosition);

      // Notificar al jugador que se unió exitosamente
      socket.emit('game_joined', gameJoinedData);
      socket.emit('quest_update', tutorialSnapshot(playerData.tutorial));
      if (pvpEvent.isActive()) socket.emit('pvp_event', pvpEvent.status());
      // Skills guardadas: las sube solo el servidor, la web copia estas
      socket.emit('skills_sync', { skills: character.toObject().skills || {}, skillExp: character.skillExp || {}, skillPoints: character.skillPoints ?? 0 });
      guardSystem.sendState(socket.id, playerData.map);
      sendDoorsState(socket, playerData.map);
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
          { hasBoat: !!player.hasBoat }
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
        
        console.log(`🗺️ ${player.username} cambió de ${oldMap} a ${map}, enviando lista de ${playersInMap.length} jugadores y ${npcsInNewMap.length} NPCs`);
      }

      // Actualizar posición (al moverse deja de trabajar)
      const sameMap = !map || map === player.map;
      player.position = { x, y, map: map || player.map };
      player.work = null;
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

      // Broadcast a otros jugadores en el mismo mapa
      socket.to(player.map).emit('player_moved', {
        socketId: socket.id,
        position: player.position
      });
      tutorialEvent(socket.id, 'move');
    } catch (error) {
      console.error('Error en player_move:', error);
    }
  });

  // Trabajando en una profesión (talar, pescar...): los demás ven la herramienta y la animación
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

  socket.on('work_state', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player || !player.map) return;
    const work = player.isGhost || player.isAlive === false ? null : sanitizeWorkState(data);
    if (!work && !player.work) return;
    // 'caught' es un aviso puntual (captura): no se guarda en el estado persistente
    if (work) { const { caught, ...persistent } = work; player.work = persistent; } else player.work = null;
    socket.to(player.map).emit('player_working', { socketId: socket.id, active: !!work, ...(work || {}) });
  });

  // Actualización de stats del jugador (COMPLETA)
  // Construir una embarcación con madera (VESSELS): permite navegar por el agua
  // build_boat y update_stats leen y guardan el mismo personaje: se procesan de uno en uno y en orden
  // de llegada. Si no, un update_stats anterior (con la madera aún en el inventario) podía guardarse
  // DESPUÉS de construir la barca y devolver la madera gastada.
  let statsQueue = Promise.resolve();
  const serial = fn => (data) => { statsQueue = statsQueue.then(() => fn(data)).catch(() => {}); return statsQueue; };

  socket.on('build_boat', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Embarcación pedida: Barca (por defecto), Carabela, Nao o Barco pirata
      const vessel = isVessel(data?.vessel) ? data.vessel : BOAT_ITEM;
      const v = VESSELS[vessel];
      const owned = (character.inventory || []).some(it => it && it.itemId === vessel);
      // Barca construida antes de que fuera un objeto (solo el flag hasBoat): se le da el objeto
      const legacyBoat = vessel === BOAT_ITEM && character.hasBoat && !hasAnyVessel(character.inventory);
      if (owned || legacyBoat) {
        player.hasBoat = true;
        const fix = addBoatItem(character.inventory, vessel);
        if (fix.added) {
          character.inventory = fix.inventory;
          character.markModified('inventory');
          await character.save();
        }
        socket.emit('boat_built', { hasBoat: true, alreadyHad: true, vessel, inventory: fix.inventory });
        return;
      }
      // El inventario lo reporta el cliente (igual que en update_stats); si llega, se usa el más reciente
      acceptReportedInventory(socket, player, character, data?.inventory);
      // Serrucho, Carpintería mínima y (Barco pirata) clase Pirata; el cliente reporta su nivel, como el inventario
      const carpentry = Math.max(Number(character.skills?.carpentry) || 0, Math.min(100, Number(data?.carpentry) || 0));
      const req = checkVesselRequirements(vessel, character.inventory, carpentry, character.class);
      if (!req.ok) {
        socket.emit('boat_build_failed', { ...req, vessel });
        return;
      }
      if (character.skills) character.skills.carpentry = carpentry;
      const result = consumeWood(character.inventory, v.wood);
      if (!result.ok) {
        socket.emit('boat_build_failed', { reason: 'not_enough_wood', have: result.have, need: v.wood, vessel });
        return;
      }
      // La madera se gasta y la embarcación entra en el inventario como objeto (se ve en el admin)
      const withBoat = addBoatItem(result.inventory, vessel);
      character.inventory = withBoat.inventory;
      character.hasBoat = true;
      character.markModified('inventory');
      await character.save();
      player.hasBoat = true;
      console.log(`⛵ ${player.username} ha construido: ${v.name}`);
      socket.emit('boat_built', { hasBoat: true, vessel, inventory: withBoat.inventory });
    } catch (error) {
      console.error('Error en build_boat:', error);
    }
  }));

  // Herrería (fundir y forjar): la valida el servidor con SU posición del jugador y los NPCs de su mapa
  // (herrero a 4 casillas), el nivel de Herrería y los materiales. Así no se salta manipulando el navegador.
  socket.on('smith_craft', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const recipe = String(data?.recipe || '');
      if (player.isGhost) return socket.emit('smith_craft_failed', { recipe, reason: 'ghost' });
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Inventario más reciente del cliente, pero sin lingotes inventados (solo salen de aquí)
      acceptReportedInventory(socket, player, character, data?.inventory);
      // Nivel: el guardado en el servidor (lo que reporte el cliente se ignora)
      const skill = Math.max(1, Math.min(100, Number(character.skills?.blacksmithing) || 0));
      const r = smithCraft({
        result: recipe, qty: data?.qty, inventory: character.inventory, skill,
        pos: player.position, npcs: mapManager.getMapNPCs(player.map)
      });
      if (!r.ok) {
        const { inventory, ...fail } = r;
        socket.emit('smith_craft_failed', { recipe, ...fail, inventory });
        return;
      }
      character.inventory = r.inventory;
      // La Herrería sube aquí, por cada unidad hecha (misma exp y fórmula que el web)
      const g = gainSmithingExp({ level: skill, exp: character.smithingExp, recipe, made: r.made });
      if (!character.skills) character.skills = {};
      character.skills.blacksmithing = g.level;
      character.smithingExp = g.exp;
      character.markModified('inventory');
      character.markModified('skills');
      await character.save();
      // Que un update_stats que ya iba de camino (con los materiales sin gastar) no pise el resultado
      player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
      socket.emit('smith_crafted', { recipe, made: r.made, inventory: r.inventory, skill: g.level, skillExp: g.exp, levelsGained: g.levelsGained });
    } catch (error) {
      console.error('Error en smith_craft:', error);
    }
  }));

  // Compras, fabricación y recolección: las hace el servidor con SU inventario, oro, posición y equipo
  // (Economy.js). El cliente solo pide la acción y copia el inventario que le devuelve.
  const economyAction = (name, run) => serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      if (player.isGhost) return socket.emit(`${name}_failed`, { ...data, inventory: undefined, reason: 'ghost' });
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Inventario más reciente del cliente (solo bajadas y créditos del servidor)
      acceptReportedInventory(socket, player, character, data?.inventory);
      const reply = await run({ player, character, data: data || {} });
      if (!reply.ok) {
        socket.emit(`${name}_failed`, { ...reply.event, reason: reply.r.reason, have: reply.r.have, need: reply.r.need, gold: character.stats.gold, inventory: character.inventory });
        if (reply.save) await character.save();
        return;
      }
      character.inventory = reply.r.inventory;
      character.markModified('inventory');
      await character.save();
      // Que un update_stats que ya iba de camino no pise el resultado
      player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
      socket.emit(reply.done, { ...reply.event, gold: character.stats.gold, inventory: reply.r.inventory });
    } catch (error) {
      console.error(`Error en ${name}:`, error);
    }
  });

  socket.on('shop_buy', economyAction('shop_buy', async ({ player, character, data }) => {
    const r = shopBuy({
      itemId: data.itemId, qty: data.qty, inventory: character.inventory, gold: character.stats.gold,
      pos: player.position, npcs: mapManager.getMapNPCs(player.map), stock: merchantStock, map: player.map
    });
    const event = { itemId: String(data.itemId || ''), qty: r.qty ?? data.qty, cost: r.cost };
    if (!r.ok) return { ok: false, r: { ...r, need: data.qty }, event };
    character.stats.gold = r.gold;
    character.markModified('stats');
    // Comercio lo sube el servidor (más oro, más exp; tradingExp del web)
    event.training = trainSkill(character, 'TRADING', tradingExp(r.cost));
    event.stock = stockOf(player.map, r.npc);
    return { ok: true, r, event, done: 'shop_bought' };
  }));

  // Ventas: el servidor quita los objetos y paga el oro a su precio (la web ya no manda el oro)
  socket.on('shop_sell', economyAction('shop_sell', async ({ player, character, data }) => {
    const r = shopSell({
      itemId: data.itemId, qty: data.qty, inventory: character.inventory, gold: character.stats.gold,
      pos: player.position, npcs: mapManager.getMapNPCs(player.map), stock: merchantStock, map: player.map
    });
    const event = { itemId: String(data.itemId || ''), qty: r.qty ?? data.qty, earned: r.earned };
    if (!r.ok) return { ok: false, r, event };
    character.stats.gold = r.gold;
    character.markModified('stats');
    event.training = trainSkill(character, 'TRADING', tradingExp(r.earned));
    event.stock = stockOf(player.map, r.npc);
    return { ok: true, r, event, done: 'shop_sold' };
  }));

  // Existencias del mercader más cercano a (x, y) entre los que el jugador tiene al lado
  socket.on('shop_stock', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    const near = shopsNear(mapManager.getMapNPCs(player.map), player.position);
    const at = { x: Number(data?.x), y: Number(data?.y) };
    const npc = Number.isFinite(at.x) && Number.isFinite(at.y)
      ? [...near].sort((a, b) => Math.max(Math.abs(a.x - at.x), Math.abs(a.y - at.y)) - Math.max(Math.abs(b.x - at.x), Math.abs(b.y - at.y)))[0]
      : near[0];
    socket.emit('shop_stock', { x: data?.x, y: data?.y, stock: stockOf(player.map, npc) });
  });

  // Árboles y vetas del mapa: los decide el servidor (ResourceNodes.js)
  socket.on('get_resource_nodes', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    const map = String(data?.map || player.map || '');
    if (!mapManager.getMap(map)) return socket.emit('resource_nodes', { map, nodes: [] });
    socket.emit('resource_nodes', { map, nodes: resourceNodes.nodes(map).map(({ type, x, y }) => ({ type, x, y })) });
  });

  socket.on('craft_item', economyAction('craft_item', async ({ character, data }) => {
    const r = craftItem({ profession: data.profession, result: data.recipe, qty: data.qty, inventory: character.inventory, skills: character.skills });
    const event = { profession: String(data.profession || ''), recipe: String(data.recipe || ''), made: r.made, produced: r.produced, result: r.recipe?.result };
    // La profesión la sube el servidor: exp de la receta por unidad hecha (como el web)
    if (r.ok) event.training = trainSkill(character, r.recipe.skill, r.recipe.exp, r.made);
    return r.ok ? { ok: true, r, event, done: 'item_crafted' } : { ok: false, r, event };
  }));

  socket.on('gather_attempt', economyAction('gather_attempt', async ({ player, character, data }) => {
    const state = (player.gatherState ||= { lastAt: 0, nodes: new GatherNodes() });
    const r = gatherAttempt({
      resourceType: data.resourceType, x: data.x, y: data.y, map: player.map, pos: player.position,
      weapon: [data.weapon, character.equipment?.weapon].find(w => w && character.inventory.some(it => it.itemId === w)), skills: character.skills, inventory: character.inventory, state,
      isWater: (m, x, y) => mapManager.isWater(m, x, y),
      hasNode: (m, type, x, y) => resourceNodes.has(m, type, x, y)
    });
    const event = { resourceType: String(data.resourceType || ''), x: data.x, y: data.y, succeeded: r.succeeded, items: r.items, remaining: r.remaining, total: r.total, depleted: r.depleted };
    // 10 de exp si sale, 5 si no (gainSkillExperience del web)
    if (r.ok) event.training = trainSkill(character, r.skill, r.succeeded ? 10 : 5);
    return r.ok ? { ok: true, r, event, done: 'gathered' } : { ok: false, r, event };
  }));

  // Lingotes tirados al suelo: el suelo vive en el navegador, así que el servidor apunta cada montón
  // (mapa, casilla y cantidad) en la sesión del jugador y se lo devuelve solo si lo recoge estando al lado.
  socket.on('ground_drop', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const itemId = String(data?.itemId || '');
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Inventario más reciente del cliente (sin lingotes inventados), como en smith_craft
      acceptReportedInventory(socket, player, character, data?.inventory);
      if (!player.groundDrops) player.groundDrops = new Map();
      if (player.groundDrops.size >= MAX_GROUND_DROPS) {
        return socket.emit('ground_drop_failed', { itemId, reason: 'too_many', inventory: character.inventory });
      }
      const r = dropSmelted({ inventory: character.inventory, itemId, qty: data?.qty, pos: player.position, map: player.map });
      if (!r.ok) return socket.emit('ground_drop_failed', { itemId, reason: r.reason, inventory: r.inventory });
      character.inventory = r.inventory;
      character.markModified('inventory');
      await character.save();
      const dropId = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      player.groundDrops.set(dropId, r.drop);
      player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
      socket.emit('ground_dropped', { dropId, ...r.drop, inventory: r.inventory });
    } catch (error) {
      console.error('Error en ground_drop:', error);
    }
  }));

  socket.on('ground_pickup', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const dropId = String(data?.dropId || '');
      const drop = player.groundDrops?.get(dropId);
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Inventario más reciente del cliente (sin lingotes inventados), como en smith_craft
      acceptReportedInventory(socket, player, character, data?.inventory);
      const r = pickupSmelted({ inventory: character.inventory, drop, pos: player.position, map: player.map });
      if (!r.ok) return socket.emit('ground_pickup_failed', { dropId, reason: r.reason, inventory: r.inventory });
      player.groundDrops.delete(dropId);
      character.inventory = r.inventory;
      character.markModified('inventory');
      await character.save();
      player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS;
      socket.emit('ground_picked', { dropId, itemId: drop.itemId, qty: drop.qty, inventory: r.inventory });
    } catch (error) {
      console.error('Error en ground_pickup:', error);
    }
  }));

  socket.on('update_stats', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      if (adminLockedSockets.has(socket.id)) return; // no pisar los cambios del admin

      const character = await Character.findById(player.characterId);
      if (!character) return;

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
          
          console.log(`  Estado nuevo: hp=${player.hp}, isAlive=${player.isAlive}, isGhost=${player.isGhost}`);
          
          // Limpiar NPCs
          await npcManager.clearPlayerAsTarget(socket.id);

          // Justicia si le ha matado un guardia (reduce la criminalidad)
          const reduction = guardSystem.onPlayerDied(socket.id);
          if (reduction > 0) character.criminalStatus = player.criminalStatus;
          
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
      if (equipment) {
        Object.assign(character.equipment, equipment);
        // El daño de los NPCs usa la armadura del jugador en memoria
        player.equipment = { ...(player.equipment || {}), ...equipment };
      }

      // Hechizos: el cliente no decide la lista. Solo se añade uno nuevo si en este mismo reporte
      // se ha gastado su libro (SPELLBOOK_X); los iniciales los tiene todo el mundo (SpellRules.js)
      if (Array.isArray(data.spells)) {
        const merged = mergeReportedSpells({
          stored: character.spells, reported: data.spells,
          inventoryBefore, inventoryAfter: character.inventory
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

      await character.save();

      console.log(`💾 Estado guardado para ${player.username}: HP=${character.stats.hp}/${character.stats.maxHp}, Mana=${character.stats.mana}/${character.stats.maxMana}`);

      // Confirmar actualización
      socket.emit('stats_updated', { success: true });
    } catch (error) {
      console.error('Error en update_stats:', error);
      socket.emit('error', { message: 'Error al actualizar stats' });
    }
  }));

  // Chat - Manejo completo de mensajes (Global, Local, Group, Private)
  socket.on('chat_message', (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) {
        console.error('❌ Jugador no encontrado para enviar mensaje de chat');
        return;
      }

      const { type = 'global', targetSocketId } = data || {};
      const message = sanitizeChatMessage(data?.message);
      if (!message || !CHAT_TYPES.has(type)) return;

      console.log(`💬 [${player.username}] Mensaje tipo ${type}:`, message.substring(0, 50));

      // Estructura base del mensaje
      const chatMessage = {
        socketId: socket.id,
        username: player.username,
        message,
        type,
        timestamp: Date.now()
      };

      if (typeof message === 'string' && message.trim()) tutorialEvent(socket.id, 'chat');

      switch (type) {
        case 'global':
          // Mensaje global: a TODOS los jugadores online en todos los mapas
          console.log(`📢 [Global] ${player.username}: ${message}`);
          io.emit('chat_message', chatMessage);
          break;

        case 'local':
          // Mensaje local: solo a jugadores en el mismo mapa (cercanos)
          console.log(`📍 [Local/${player.map}] ${player.username}: ${message}`);
          io.to(player.map).emit('chat_message', chatMessage);
          break;

        case 'group':
        {
          const party = partySystem.getParty(socket.id);
          if (!party) {
            socket.emit('chat_message', { socketId: 'system', username: 'Sistema', message: 'No estás en ningún grupo. Invita con /party nombre', type: 'system', timestamp: Date.now() });
            break;
          }
          for (const m of party.members) io.to(m).emit('chat_message', chatMessage);
          break;
        }

        case 'private':
          // Mensaje privado: a un jugador específico
          if (!targetSocketId) {
            console.error('❌ Mensaje privado sin destinatario');
            socket.emit('chat_message', {
              socketId: 'system',
              username: 'Sistema',
              message: 'Error: Debes especificar un destinatario para mensajes privados.',
              type: 'system',
              timestamp: Date.now()
            });
            return;
          }

          const targetPlayer = connectedPlayers.get(targetSocketId);
          if (!targetPlayer) {
            console.error(`❌ Jugador destinatario ${targetSocketId} no encontrado`);
            socket.emit('chat_message', {
              socketId: 'system',
              username: 'Sistema',
              message: 'Error: El jugador destinatario no está online.',
              type: 'system',
              timestamp: Date.now()
            });
            return;
          }

          console.log(`💌 [Privado] ${player.username} → ${targetPlayer.username}: ${message}`);

          // Enviar mensaje al destinatario
          io.to(targetSocketId).emit('chat_message', {
            ...chatMessage,
            targetUsername: player.username // Para que sepa quién le envió el mensaje
          });

          // Confirmar al remitente (echo del mensaje enviado)
          socket.emit('chat_message', {
            socketId: socket.id,
            username: targetPlayer.username, // Mostrar a quién se lo envió
            message,
            type: 'private',
            timestamp: Date.now()
          });
          break;

        default:
          console.error(`❌ Tipo de mensaje desconocido: ${type}`);
          socket.emit('chat_message', {
            socketId: 'system',
            username: 'Sistema',
            message: 'Error: Tipo de mensaje no válido.',
            type: 'system',
            timestamp: Date.now()
          });
      }
    } catch (error) {
      console.error('Error en chat_message:', error);
      socket.emit('chat_message', {
        socketId: 'system',
        username: 'Sistema',
        message: 'Error al enviar mensaje de chat.',
        type: 'system',
        timestamp: Date.now()
      });
    }
  });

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

      // Validar que están en el mismo mapa
      if (attacker.map !== defender.map) {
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

      // Cadencia: el cliente espera 1,5 s entre golpes; el servidor rechaza ráfagas (margen para la latencia)
      const nowMs = Date.now();
      if (attacker.lastPvpAttackAt && nowMs - attacker.lastPvpAttackAt < PVP_ATTACK_MIN_INTERVAL_MS) {
        socket.emit('player_attack_result', { success: false, reason: 'Demasiado rápido' });
        return;
      }
      attacker.lastPvpAttackAt = nowMs;

      // Ciudades = zona segura para todos, salvo evento «todos contra todos» activo
      const pvpRule = pvpAllowed({
        mapId: attacker.map,
        isSafeZone: !!(attacker.map && mapManager?.isSafeZone(attacker.map)),
        event: pvpEvent
      });
      if (!pvpRule.allowed) {
        socket.emit('player_attack_result', { success: false, reason: pvpRule.reason, safeZone: true });
        return;
      }

      // Rate limiting mejorado: 10 ataques por segundo (ventana deslizante)
      const now = Date.now();
      const RATE_LIMIT_WINDOW = 1000; // 1 segundo
      const MAX_ATTACKS_PER_WINDOW = 10; // Máximo 10 ataques por segundo
      
      // Inicializar array de ataques si no existe
      if (!attacker.recentAttacks) {
        attacker.recentAttacks = [];
      }
      
      // Limpiar ataques fuera de la ventana de tiempo
      attacker.recentAttacks = attacker.recentAttacks.filter(
        timestamp => (now - timestamp) < RATE_LIMIT_WINDOW
      );
      
      // Verificar si excede el límite
      if (attacker.recentAttacks.length >= MAX_ATTACKS_PER_WINDOW) {
        socket.emit('player_attack_result', {
          success: false,
          reason: 'Demasiados ataques, espera un momento'
        });
        return;
      }

      // Validar rango de ataque (a distancia solo con arco equipado según el servidor)
      const pvpWt = playerAttackType(attacker, data);
      if (defender.map !== attacker.map ||
          outOfAttackRange(xy(attacker.position), xy(defender.position), pvpWt, 0, attacker.equipment?.weapon)) {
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
      console.log(`🎲 Cargando datos de personajes desde BD...`);
      const attackerCharacter = await Character.findById(attacker.characterId);
      const defenderCharacter = await Character.findById(defender.characterId);

      if (!attackerCharacter || !defenderCharacter) {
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

      // Cálculo de daño base
      let baseDamage = 10 + Math.floor(Math.random() * 11); // 10-20
      baseDamage += attackerCharacter.stats.level * 2;
      // Hechizos ofensivos (clientes Godot/web): daño según el hechizo (SpellTypes.js del web)
      const spellHit = data.spellId ? spellDamage(data.spellId, attackerCharacter.stats.level) : null;
      if (spellHit !== null) baseDamage = spellHit;
      console.log(`🎲 Daño base calculado: ${baseDamage} (10-20 + nivel*2)`);

      // Bonus de arma equipada
      if (attackerCharacter.equipment && attackerCharacter.equipment.weapon) {
        // TODO: Implementar bonus de arma desde ItemTypes
        baseDamage += 5; // Bonus temporal
        console.log(`🗡️ Bonus de arma: +5 (total: ${baseDamage})`);
      }

      // Reducción por armadura del defensor
      let defense = 0;
      if (defenderCharacter.equipment && defenderCharacter.equipment.shield) {
        defense += 3; // Bonus temporal de escudo
        console.log(`🛡️ Defensa del escudo: -3`);
      }

      const finalDamage = Math.max(1, baseDamage - defense);
      console.log(`💥 Daño final calculado: ${finalDamage} (${baseDamage} - ${defense})`);

      // Otro golpe pudo matarlo mientras se leía la BD: no se muere dos veces
      if (defender.isGhost || defender.hp <= 0) {
        socket.emit('player_attack_result', { success: false, reason: 'No puedes atacar a un fantasma' });
        return;
      }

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
      socket.to(attacker.map).emit('combat_action', {
        attackerSocketId: socket.id,
        attackerUsername: attacker.username,
        targetSocketId: targetSocketId,
        targetUsername: defender.username,
        damage: finalDamage,
        attackType: pvpWt
      });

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

  // ===== NPC COMBAT SYSTEM =====

  // Ataque a NPCs
  // 🐺 Domador: amansar un animal o bestia cercana. Si sale bien deja de atacarte;
  // si falla, el animal se revuelve. Domar lo sube el servidor con cada intento (training en tame_result).
  socket.on('tame_npc', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const instanceId = data?.instanceId;
      const npcData = npcManager.activeNPCs.get(instanceId);
      const reply = (extra) => socket.emit('tame_result', { instanceId, ...extra });
      if (!npcData || npcData.instance.state?.isAlive === false || npcData.instance.state?.hp <= 0) return reply({ success: false, reason: 'not_found' });
      if (player.hp <= 0 || player.isGhost) return reply({ success: false, reason: 'dead' });
      const { instance, npcType } = npcData;
      const name = npcType.name;
      if (!isTameable(npcType)) return reply({ success: false, reason: 'not_tameable', name });
      const pos = player.position || {};
      if (pos.map != null && instance.position.map != null && String(pos.map) !== String(instance.position.map)) return reply({ success: false, reason: 'too_far', name });
      const dist = Math.max(Math.abs((pos.x ?? 1e9) - instance.position.x), Math.abs((pos.y ?? 1e9) - instance.position.y));
      if (dist > TAME_RANGE) return reply({ success: false, reason: 'too_far', name });
      if (npcData.isPet) return reply({ success: false, reason: 'is_pet', name, owner: npcData.ownerName });
      const character = await Character.findById(player.characterId);
      if (!character) return;
      // Cada intento entrena Domar (menos si falla); se guarda antes de contestar
      const train = async (outcome) => {
        const exp = tameAttemptExp(outcome);
        if (!exp) return null;
        const t = trainSkill(character, 'TAMING', exp);
        await character.save();
        return t;
      };
      // Una mascota a la vez: hay que liberar la actual antes
      if (character.pet?.npcTypeId != null) {
        return reply({ success: false, reason: 'has_pet', name, pet: character.pet.name, training: await train({ reason: 'has_pet' }) });
      }
      // Solo cuenta el nivel guardado (el que mande el cliente en data.taming se ignora)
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
    } catch (err) {
      console.error('Error en tame_npc:', err);
    }
  }));

  // Gastar un punto de habilidad (10 por nivel): +1 nivel a la skill. Lo decide el servidor con SUS puntos.
  socket.on('spend_skill_point', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      const character = await Character.findById(player.characterId);
      if (!character) return;
      const wanted = String(data?.['skill'] ?? '');
      const r = spendSkillPoint(character, wanted);
      if (r.ok) {
        character.markModified('skills');
        await character.save();
      }
      socket.emit('skill_point_result', { success: r.ok, reason: r.reason, skill: wanted, level: r.level, skillPoints: r.skillPoints });
    } catch (err) {
      console.error('Error en spend_skill_point:', err);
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

  socket.on('attack_npc', async (data) => {
    try {
      const attacker = connectedPlayers.get(socket.id);
      if (!attacker) {
        console.error('❌ Atacante no encontrado:', socket.id);
        return;
      }

      const { instanceId, weaponType, position } = data;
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
      const npcPos = npcManager.activeNPCs.get(instanceId)?.instance?.position;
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

      // Rate limiting mejorado: 10 ataques por segundo (ventana deslizante)
      const now = Date.now();
      const RATE_LIMIT_WINDOW = 1000; // 1 segundo
      const MAX_ATTACKS_PER_WINDOW = 10; // Máximo 10 ataques por segundo
      
      // Inicializar array de ataques si no existe
      if (!attacker.recentAttacks) {
        attacker.recentAttacks = [];
      }
      
      // Limpiar ataques fuera de la ventana de tiempo
      attacker.recentAttacks = attacker.recentAttacks.filter(
        timestamp => (now - timestamp) < RATE_LIMIT_WINDOW
      );
      
      // Verificar si excede el límite
      if (attacker.recentAttacks.length >= MAX_ATTACKS_PER_WINDOW) {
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
      let baseDamage = playerMeleeDamage(attackerCharacter.stats.level, weaponId);
      // Fuerza de los objetos con rareza (data/itemRarity.js)
      baseDamage += equipmentAffixes(attackerCharacter.equipment).str;
      // Hechizos ofensivos (clientes Godot/web): daño según el hechizo (SpellTypes.js del web)
      const spellHit = data.spellId ? spellDamage(data.spellId, attackerCharacter.stats.level) : null;
      if (spellHit !== null) baseDamage = spellHit;

      const finalDamage = baseDamage;
      console.log(`💥 Daño calculado: ${finalDamage}`);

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
        finalDamage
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

  // Evento: Jugador resucita (desde NPC sacerdote)
  // Hechizos de estado sobre NPCs (Paralizar / Envenenar): el servidor aplica el efecto
  socket.on('cast_status_spell', async (data) => {
    try {
      const id = String(data && data.instanceId);
      const spellId = data && data.spellId;
      const caster = connectedPlayers.get(socket.id);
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

  // Misión de bienvenida: acciones que solo ve el cliente ({action} ∈ CLIENT_TUTORIAL_ACTIONS)
  socket.on('tutorial_action', (data) => {
    const action = data && data.action;
    if (CLIENT_TUTORIAL_ACTIONS.includes(action)) tutorialEvent(socket.id, action);
  });

  // Curar estados del jugador (Antídoto / Poción Verde)
  socket.on('cure_status', (data) => {
    statusEffects.curePlayer(socket.id, (data && data.effect) || 'poisoned');
  });

  // Cambiar de facción: {faction} ∈ GAME_CONFIG.factions.allowed. Las reglas (nivel, oro,
  // criminalidad, abandonar antes) están en systems/FactionRules.js y se cobra el oro aquí.
  // Responde 'faction_changed' {success, faction, gold, cost, message} y avisa al mapa con
  // 'player_faction_changed'.
  socket.on('set_faction', async (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    const faction = data && String(data.faction || '').toLowerCase();
    try {
      const character = await Character.findById(player.characterId);
      if (!character) return;
      const check = checkFactionChange({
        faction: character.faction || player.faction,
        level: character.stats.level,
        gold: character.stats.gold,
        criminalStatus: Math.max(player.criminalStatus || 0, character.criminalStatus || 0)
      }, faction, GAME_CONFIG.factions);
      if (!check.ok) {
        socket.emit('faction_changed', {
          success: false, faction: character.faction || player.faction,
          gold: character.stats.gold, message: check.message
        });
        return;
      }
      character.faction = faction;
      character.stats.gold = Math.max(0, (character.stats.gold || 0) - check.cost);
      await character.save();
      player.faction = faction;
      socket.emit('faction_changed', {
        success: true, faction, gold: character.stats.gold, cost: check.cost, message: check.message
      });
      socket.to(player.map).emit('player_faction_changed', { socketId: socket.id, faction });
    } catch (error) {
      console.error('Error en set_faction:', error);
      socket.emit('faction_changed', { success: false, faction: player.faction, message: 'Error guardando la facción' });
    }
  });

  socket.on('player_resurrect', async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) {
        console.error('❌ Jugador no encontrado para resurrección:', socket.id);
        return;
      }

      console.log(`\n⛪ ===== SOLICITUD DE RESURRECCIÓN =====`);
      console.log(`Jugador: ${player.username} (${socket.id})`);
      console.log(`Estado actual: isGhost=${player.isGhost}, hp=${player.hp}/${player.maxHp}`);

      // Cargar personaje desde BD
      const character = await Character.findById(player.characterId);
      if (!character) {
        console.error('❌ Personaje no encontrado en BD');
        return;
      }

      // Verificar que está muerto
      // Muerto si lo dice la BD o la memoria (el daño del servidor puede no haberse guardado aún)
      if (character.stats.hp > 0 && character.state.isAlive && !isDead(player)) {
        console.log('❌ Jugador ya está vivo, rechazando resurrección');
        socket.emit('resurrect_result', {
          success: false,
          reason: 'Ya estás vivo'
        });
        return;
      }

      // Solo se resucita junto a un sacerdote (no desde cualquier sitio con un cliente trucado)
      const pos = player.position || {};
      const priest = findNearbyPriest(mapManager, player.map, pos.x, pos.y);
      if (!priest) {
        console.log(`❌ ${player.username} pidió resucitar lejos de un sacerdote (${player.map} ${pos.x},${pos.y})`);
        socket.emit('resurrect_result', {
          success: false,
          reason: 'Debes estar junto a un sacerdote para resucitar'
        });
        return;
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
      await character.save();

      console.log(`💾 Estado guardado en BD: hp=${character.stats.hp}, isAlive=true`);

      // Actualizar en connectedPlayers
      player.hp = character.stats.hp;
      player.isAlive = true;
      player.isGhost = false;

      console.log(`⛪ ${player.username} resucitado: HP=${player.hp}/${player.maxHp}`);

      // Notificar al jugador resucitado
      console.log(`📤 Enviando resurrect_result al jugador resucitado`);
      socket.emit('resurrect_result', {
        success: true,
        hp: player.hp,
        maxHp: player.maxHp
      });

      // Broadcast cambio de estado a TODOS en el mapa (incluyendo al resucitado)
      const stateChangeData = {
        socketId: socket.id,
        username: player.username,
        isGhost: false,
        isAlive: true,
        hp: player.hp,
        maxHp: player.maxHp,
        reason: 'resurrection'
      };
      
      console.log(`📤 Broadcasting player_state_changed a jugadores en ${player.map}:`, stateChangeData);
      
      // Usar io.to() para enviar a todos en la sala (excluye al emisor)
      socket.to(player.map).emit('player_state_changed', stateChangeData);
      
      // TAMBIÉN enviar al propio jugador para asegurar consistencia
      socket.emit('player_state_changed', stateChangeData);
      
      console.log(`✅ ⛪ RESURRECCIÓN COMPLETADA`);
      console.log(`===================================\n`);

    } catch (error) {
      console.error('Error en player_resurrect:', error);
      socket.emit('resurrect_result', {
        success: false,
        reason: 'Error del servidor'
      });
    }
  });

  // Desconexión (con guardado completo)
  // ===== GRUPOS (party) =====
  const partyReply = (r, okMsg) => socket.emit('party_message', { message: r.ok ? okMsg : r.reason, error: !r.ok });
  socket.on('party_invite', (data) => {
    const r = partySystem.invite(socket.id, data?.username);
    if (r.ok) partyReply(r, `Invitación enviada a ${r.targetName}`); else partyReply(r);
  });
  socket.on('party_accept', () => { const r = partySystem.accept(socket.id); if (!r.ok) partyReply(r); });
  socket.on('party_decline', () => partySystem.decline(socket.id));
  socket.on('party_leave', () => { const r = partySystem.leave(socket.id); if (r.ok) partyReply(r, 'Has dejado el grupo'); else partyReply(r); });
  socket.on('party_kick', (data) => { const r = partySystem.kick(socket.id, data?.username); if (!r.ok) partyReply(r); });

  // ===== COMERCIO ENTRE JUGADORES =====
  const tradeFail = (r) => { if (r && !r.ok && r.reason) socket.emit('trade_error', { reason: r.reason }); };
  socket.on('trade_request', (data) => {
    let target = data?.targetSocketId;
    if (!target && data?.username) target = partySystem.findByName(data.username);
    const r = tradeSystem.request(socket.id, target);
    if (r.ok && r.pending) socket.emit('trade_pending', { targetUsername: connectedPlayers.get(target)?.username });
    tradeFail(r);
  });
  socket.on('trade_accept', () => tradeFail(tradeSystem.accept(socket.id)));
  socket.on('trade_decline', () => tradeSystem.decline(socket.id));
  socket.on('trade_offer', (data) => tradeFail(tradeSystem.setOffer(socket.id, data)));
  socket.on('trade_confirm', async () => tradeFail(await tradeSystem.confirm(socket.id)));
  socket.on('trade_cancel', () => tradeSystem.cancel(socket.id));

  // ===== BANCO (banquero en cada ciudad) =====
  socket.on('bank_open', async () => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    if (!mapManager.isSafeZone(player.map)) return socket.emit('bank_error', { reason: 'Solo hay banqueros en las ciudades' });
    const c = await Character.findById(player.characterId);
    if (!c) return;
    socket.emit('bank_state', { items: (c.bank?.items || []).map(i => ({ itemId: i.itemId, quantity: i.quantity })), gold: c.bank?.gold || 0 });
  });
  socket.on('bank_op', serial(async (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) return;
      if (!mapManager.isSafeZone(player.map)) return socket.emit('bank_error', { reason: 'Solo hay banqueros en las ciudades' });
      if (player.isGhost) return socket.emit('bank_error', { reason: 'Los fantasmas no pueden usar el banco' });
      if (tradeSystem.trades.has(socket.id)) return socket.emit('bank_error', { reason: 'Termina el comercio antes de usar el banco' });
      const c = await Character.findById(player.characterId);
      if (!c) return;
      const r = applyBankOp(c, data);
      if (!r.ok) return socket.emit('bank_error', { reason: r.reason });
      c.inventory = r.inventory;
      c.bank = r.bank;
      c.stats.gold = r.gold;
      await c.save();
      syncInventory(socket.id, c);
      socket.emit('bank_state', r.bank);
    } catch (e) {
      console.error('Error en bank_op:', e);
      socket.emit('bank_error', { reason: 'Error del servidor' });
    }
  }));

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
      
      if (player) {
        console.log(`🔌 ${player.username} se desconectó, guardando estado final...`);

        // Marcar personaje como offline y guardar última posición
        await Character.findByIdAndUpdate(player.characterId, {
          'state.isOnline': false,
          'state.isMeditating': false,
          'position.x': player.position.x,
          'position.y': player.position.y,
          'position.map': player.map,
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

        await petSystem.dismiss(player.characterId);

        // Eliminar de la lista de conectados y del mapeo
        connectedPlayers.delete(socket.id);
        characterSockets.delete(player.characterId);
      }
    } catch (error) {
      console.error('Error en disconnect:', error);
    }
  });
});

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
  let damage = 10 + Math.floor(Math.random() * 11) + (attacker.level || 1) * 2;
  const spellHit = data.spellId ? spellDamage(data.spellId, attacker.level || 1) : null;
  if (spellHit !== null) damage = spellHit;
  if (bot.equipment.shield) damage -= 3;
  damage = Math.max(1, damage);
  const r = botManager.applyDamage(bot.id, damage);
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

// Función auxiliar para obtener jugadores en un mapa con información completa
function getPlayersInMap(mapName, excludeSocketId = null, includeBots = true) {
  const players = [];
  for (const [socketId, player] of connectedPlayers) {
    // Excluir el jugador especificado (típicamente el que está consultando)
    if (socketId === excludeSocketId) {
      continue;
    }
    
    if (player.map === mapName) {
      players.push({
        socketId,
        username: player.username,
        position: player.position,
        class: player.class,
        level: player.level,
        appearance: player.appearance,
        equipment: player.equipment,
        race: player.race,
        hp: player.hp,
        maxHp: player.maxHp,
        isAlive: player.isAlive,
        isGhost: player.isGhost,
        faction: player.faction,
        work: player.work ? { active: true, ...player.work } : null
      });
    }
  }
  if (includeBots) players.push(...botManager.playersInMap(mapName));
  return players;
}

// ==================== INICIAR SERVIDOR ====================

const PORT = process.env.PORT || 3000;

// Solo iniciar el servidor si no estamos en Vercel (Vercel maneja el inicio)
if (process.env.VERCEL !== '1') {
  const HOST = '0.0.0.0'; // Escuchar en todas las interfaces (necesario para Docker)
  
  httpServer.listen(PORT, HOST, () => {
    console.log('\n===========================================');
    console.log(`🚀 Servidor Calima Online iniciado`);
    console.log(`📡 Puerto: ${PORT}`);
    console.log(`🌐 Host: ${HOST} (accesible desde localhost:${PORT})`);
    console.log(`🌍 Modo: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 URL: http://localhost:${PORT}`);
    console.log('===========================================\n');
  });

  // Manejo de errores no capturados
  process.on('unhandledRejection', (err) => {
    console.error('❌ Error no manejado:', err);
    // Cerrar servidor gracefully
    httpServer.close(() => process.exit(1));
  });
}

// Exportar para Vercel serverless (default export)
export default app;

// Exportar para uso interno
export { io, connectedPlayers, characterSockets, adminLockedSockets, httpServer, wsBridge };
