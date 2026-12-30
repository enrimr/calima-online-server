import './config/logging.js';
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
import NPCManager from './systems/NPCManager.js';
import { BotManager, mongooseBotStore, isBotSocketId, playersWithBots } from './systems/BotManager.js';
import { BotBrain } from './systems/BotBrain.js';
import { createLlmClient } from './systems/LlmClient.js';
import Bot from './models/Bot.js';
import { getInstance as getMapManager } from './systems/MapManager.js';
import PureWebSocketBridge from './systems/PureWebSocketBridge.js';
import { GuardSystem } from './systems/GuardSystem.js';
import { loadCorsConfig } from './config/cors.js';
import { PartySystem } from './systems/PartySystem.js';
import { TradeSystem, applyTrade } from './systems/TradeSystem.js';

// Cargar variables de entorno
dotenv.config();

// Validar configuración del juego
validateConfig();

// Conectar a la base de datos
connectDB();

// Orígenes CORS: CORS_ORIGIN / FRONTEND_URLS (ver src/config/cors.js)
// Versión del contrato cliente↔servidor: súbela si un cambio rompe clientes antiguos
const PROTOCOL_VERSION = 1;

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
import contentRoutes from './routes/contentRoutes.js';
import adminContentRoutes from './routes/adminContentRoutes.js';
import { mongoStore, syncContentWithDb } from './content/ContentStore.js';
import ContentEntry from './models/ContentEntry.js';
import GameSetting from './models/GameSetting.js';
import mongoose from 'mongoose';
import { mongoBalanceStore, syncBalanceConfigWithDb, clientBalanceConfig } from './config/balanceConfig.js';
import { protect, authorize } from './middleware/auth.js';
import { loadContent, loadRuleMods, parseModList } from './content/ContentRegistry.js';
import { loadBranding } from './config/branding.js';
import { hooks } from './mods/hooks.js';
import { PvpEvent } from './systems/PvpEvent.js';
import { recordTutorialEvent } from './systems/Tutorial.js';
import { recordSideQuestKill } from './systems/SideQuests.js';
import { reconcileInventory, newLedger } from './systems/ItemLedger.js';
import { SkillAccrual, PET_HIT_TAMING_EXP, PET_HURT_TAMING_EXP } from './systems/SkillTraining.js';
import { MerchantStock, gainSkillExp } from './systems/Economy.js';
import { createCharacterAction, createSocketQueue } from './socket/characterAction.js';
import registerSessionHandlers from './socket/handlers/session.js';
import registerChatHandlers from './socket/handlers/chat.js';
import registerCharacterHandlers from './socket/handlers/character.js';
import registerCombatHandlers from './socket/handlers/combat.js';
import registerEconomyHandlers from './socket/handlers/economy.js';
import registerFairyVillageHandlers from './socket/handlers/fairyVillage.js';
import { GroundItems, publicDrop, isThrownBy } from './systems/GroundItems.js';
import { startNeighborView } from './systems/NeighborView.js';
import { collectNewDeaths, processDeath, DEATH_CHECK_MS } from './systems/PlayerDeath.js';
import registerPartyTradeHandlers from './socket/handlers/partyTrade.js';
import registerBankHandlers from './socket/handlers/bank.js';
import registerQuestHandlers from './socket/handlers/quests.js';
import { ResourceNodeIndex } from './systems/ResourceNodes.js';
import { FairySystem, FAIRY_TICK_MS } from './systems/FairySystem.js';
import { PetSystem } from './systems/PetSystem.js';
import NPCModel from './models/NPC.js';
import { isHidden, reveal } from './systems/Hiding.js';
import { startLoopLagMonitor } from './systems/LoopLagMonitor.js';
import { createMoveBroadcaster } from './systems/MoveBroadcast.js';
// Tirones del servidor: avisa en el log y se ve en /health (loopLag)
const loopLag = startLoopLagMonitor();
app.use('/api/auth', authRoutes);
app.use('/api/characters', characterRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin/maintenance', maintenanceRoutes);
app.use('/api/maps', mapRoutes);

// Contenido del juego como datos + mods (MODS=a,b,c). Un mod roto detiene el arranque.
let contentRegistry;
try {
  contentRegistry = loadContent({ modIds: parseModList(process.env.MODS), branding: loadBranding() });
  console.log(`📦 Contenido ${contentRegistry.version}` + (contentRegistry.mods.length ? ` · mods: ${contentRegistry.mods.map(m => m.id).join(', ')}` : ''));
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}
const ruleModsReady = loadRuleMods(contentRegistry, hooks).catch(err => { console.error(`❌ ${err.message}`); process.exit(1); });
app.use('/api/content', contentRoutes(() => contentRegistry));

// Contenido en BD: los ficheros se copian a MongoDB al arrancar y lo editado desde el admin manda
const contentStore = mongoStore(ContentEntry);
async function syncContentDb() {
  if (!isDBConnected()) { console.warn('⚠️ Contenido: sin base de datos, se usan solo los ficheros'); return; }
  try {
    const r = await syncContentWithDb(contentRegistry, contentStore);
    console.log(`🗄️ Contenido en BD: ${r.written} escritas, ${r.removed} quitadas, ${r.edited} editadas desde el admin · ${contentRegistry.version}`);
  } catch (err) {
    console.error('❌ Error sincronizando el contenido con la BD:', err.message);
  }
}
// Balanceo (clases, razas, daño, restricciones de equipo/hechizos): la BD manda; se siembra desde el código si está vacía
const balanceStore = mongoBalanceStore(GameSetting);
let balanceSynced = false;
async function syncBalanceDb() {
  if (balanceSynced) return;
  if (!isDBConnected()) {
    console.warn('⚠️ Balanceo: sin base de datos, se usan los valores del código (se cargará al conectar)');
    mongoose.connection.once('connected', () => { syncBalanceDb(); });
    return;
  }
  try {
    const r = await syncBalanceConfigWithDb(balanceStore);
    balanceSynced = true;
    console.log(r.seeded ? '🗄️ Balanceo: BD vacía, configuración creada con los valores del código' : '🗄️ Balanceo cargado de la BD');
  } catch (err) {
    console.error('❌ Error cargando el balanceo de la BD:', err.message);
  }
}

app.use('/api/admin/content', protect, authorize('admin', 'moderator'), adminContentRoutes({
  getRegistry: () => contentRegistry,
  getStore: () => contentStore,
  // Si la BD conectó tarde, sincroniza al primer uso y lleva los tipos de NPC a la colección `npcs`
  isReady: async () => {
    if (!isDBConnected()) return false;
    if (!contentRegistry.dbEdits) {
      await syncContentDb();
      for (const [id, def] of Object.entries(contentRegistry.collections.npcTypes || {})) await npcManager.applyNpcType(Number(id), def);
    }
    return !!contentRegistry.dbEdits;
  },
  onChange: async (collection, id, entry) => {
    if (collection === 'npcTypes') await npcManager.applyNpcType(Number(id), entry);
  }
}));

// Ruta de salud
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Servidor funcionando correctamente',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database: isDBConnected() ? 'connected' : 'disconnected',
    // Jugadores con personaje en juego (web + Godot), para el indicador de los clientes
    onlinePlayers: connectedPlayers.size,
    // Datos para el selector de servidores de los clientes (multi-servidor / no oficiales)
    name: process.env.SERVER_NAME || contentRegistry.branding.name,
    region: process.env.SERVER_REGION || '',
    protocolVersion: PROTOCOL_VERSION,
    // Bloqueos del bucle de eventos en el último minuto (ms)
    loopLag: loopLag.last
  });
});

// Ruta principal
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: `${contentRegistry.branding.name} Server API`,
    version: '1.0.0',
    endpoints: {
      auth: '/api/auth',
      characters: '/api/characters',
      content: '/api/content',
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
npcManager.onNPCKillReward = (socketId, npcTypeId) => {
  if (isBotSocketId(socketId)) return; // los bots no hacen misiones
  tutorialEvent(socketId, 'kill');
  // Misiones secundarias de los NPC dadores (systems/SideQuests.js)
  const player = connectedPlayers.get(socketId);
  recordSideQuestKill({ io, Character, player, socketId }, npcTypeId)
    .catch(err => console.error('Error en misiones secundarias:', err));
};

// ===== GRUPOS, COMERCIO Y BANCO =====
// Los eventos dirigidos a un bot los recibe su cerebro (systems/BotBrain.js) en vez de un socket
let botBrain = null;
const emitTo = (sid, ev, data) => (isBotSocketId(sid) ? botBrain?.onEvent(sid, ev, data) : io.to(sid).emit(ev, data));
// Grupos y comercio ven también a los bots (mismas reglas que entre jugadores); botManager se crea más abajo
const playersAndBots = playersWithBots(connectedPlayers, { get bots() { return botManager.bots; }, playerView: (id) => botManager.playerView(id), socketId: (b) => botManager.socketId(b) });
const partySystem = new PartySystem({ players: playersAndBots, emit: emitTo });
npcManager.shareRewards = (distribution) => partySystem.shareRewards(distribution);
setInterval(() => partySystem.tick(), 1000);

// 🧚 Hada de los novatos (nivel ≤ 7): cura y ataca a su lado
const fairySystem = new FairySystem({ io, npcManager, connectedPlayers });
setInterval(() => fairySystem.tick().catch(err => console.error('Error en hadas:', err.message)), FAIRY_TICK_MS);

// Tras un comercio/banco, el servidor manda el inventario real: durante unos segundos
// se ignora el inventario/oro que reporte el cliente (podría ser anterior al cambio).
const INVENTORY_LOCK_MS = 4000;
const lockInventory = (player) => { player.inventoryLockUntil = Date.now() + INVENTORY_LOCK_MS; };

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
    lockInventory(player);
    socket.emit('inventory_sync', { inventory: r.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })) });
  }
  return { equipment: reportedEquipment ? r.equipment : null, rejected: r.rejected };
}
function syncInventory(sid, character) {
  const p = connectedPlayers.get(sid);
  if (p) lockInventory(p);
  emitTo(sid, 'inventory_sync', {
    inventory: character.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })),
    gold: character.stats.gold,
    bank: { items: (character.bank?.items || []).map(i => ({ itemId: i.itemId, quantity: i.quantity })), gold: character.bank?.gold || 0 }
  });
}

const tradeSystem = new TradeSystem({
  players: playersAndBots,
  emit: emitTo,
  execute: async (a, b) => {
    const pa = playersAndBots.get(a.sid), pb = playersAndBots.get(b.sid);
    if (!pa || !pb) return { ok: false, reason: 'El otro jugador se ha desconectado' };
    // Un bot comercia con su inventario y oro (BotManager.tradeCharacter); las mismas validaciones de applyTrade
    const load = (sid, p) => (isBotSocketId(sid) ? botManager.tradeCharacter(sid) : Character.findById(p.characterId));
    const [ca, cb] = await Promise.all([load(a.sid, pa), load(b.sid, pb)]);
    if (!ca || !cb) return { ok: false, reason: 'Personaje no encontrado' };
    const r = applyTrade(ca, a.offer, cb, b.offer);
    if (!r.ok) return r;
    ca.inventory = r.invA; ca.stats.gold = r.goldA;
    cb.inventory = r.invB; cb.stats.gold = r.goldB;
    await Promise.all([ca.save(), cb.save()]);
    if (!isBotSocketId(a.sid)) syncInventory(a.sid, ca);
    if (!isBotSocketId(b.sid)) syncInventory(b.sid, cb);
    return { ok: true };
  }
});

// Recompensas de los monstruos (NPCManager.handleNPCDeath/updatePlayerRewards): también para los bots,
// con su personaje (BotManager.rewardCharacter) y las mismas reglas de reparto en grupo
npcManager.getPlayer = (socketId) => {
  return connectedPlayers.get(socketId) || null;
};
npcManager.getRewardPlayer = (socketId) => playersAndBots.get(socketId) || null;
npcManager.loadCharacter = (socketId, player) =>
  (isBotSocketId(socketId) ? botManager.rewardCharacter(socketId) : Character.findById(player.characterId));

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
// IA de los bots: modelo de lenguaje si hay BOT_AI_API_KEY (systems/LlmClient.js); si no, reglas de respaldo
const botLlm = createLlmClient();
botBrain = new BotBrain({ botManager, partySystem, tradeSystem, npcManager, mapManager, connectedPlayers, pvpEvent, Character, io, llm: botLlm });
botManager.brain = botBrain;
console.log(botLlm ? `🤖 IA de los bots: ${botLlm.provider} (${botLlm.model})` : '🤖 IA de los bots sin configurar: comportamiento de respaldo');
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
    
    // Balanceo: BD (o código si está vacía) antes de atender partidas
    await syncBalanceDb();

    // Contenido: ficheros → BD → ediciones del admin (antes de crear los NPC)
    await syncContentDb();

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
    app.locals.guardSystem = guardSystem;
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

// Estado de todas las puertas de un mapa (al entrar al juego o cambiar de mapa)
function sendDoorsState(socket, map) {
  socket.emit('doors_state', { map, doors: mapManager.getDoorStates(map) });
}

// Objetos tirados al suelo, compartidos por todo el mapa
const groundItems = new GroundItems();
// El botín de los monstruos cae al suelo (NPCManager.dropNPCLoot); se recoge con ground_pickup
npcManager.groundItems = groundItems;
// Mundo continuo: lo que hay junto al borde en los mapas contiguos (solo para verlo)
const neighborView = startNeighborView({
  io, connectedPlayers,
  getMap: (id) => mapManager.getMap(id),
  playersInMap: (id) => getPlayersInMap(id),
  npcsInMap: (id) => npcManager.npcsInMapSync(id),
  itemsInMap: (id) => groundItems.list(id)
});
function sendGroundState(socket, map) {
  // Los que tiró él van marcados (mine): su hada no los recoge
  const me = connectedPlayers.get(socket.id)?.characterId;
  const items = groundItems.list(map, { raw: true }).map((d) => (isThrownBy(d, me) ? { ...publicDrop(d), mine: true } : publicDrop(d)));
  socket.emit('ground_items', { map, items });
  neighborView.sendTo(socket, map);
}
// Los caducados desaparecen para todos los del mapa
setInterval(() => {
  for (const d of groundItems.sweep()) io.to(d.map).emit('ground_item_removed', { dropId: d.dropId, map: d.map });
}, 60 * 1000).unref?.();

// Muerte decidida por el servidor: vida 0 según el servidor = muerto, aunque el juego no lo avise
setInterval(() => {
  const deps = { io, Character, npcManager, guardSystem, groundItems, mapManager, publicDrop };
  for (const [sid, p, wasAlive] of collectNewDeaths(connectedPlayers)) {
    console.log(`💀 ${p.username} muere (vida 0 en el servidor); sus objetos caen al suelo`);
    const run = () => processDeath(sid, p, wasAlive, deps);
    (p.enqueue ? p.enqueue(run) : run()).catch(err => console.error('Error procesando muerte:', err));
  }
}, DEATH_CHECK_MS).unref?.();

// 🥷 Ocultarse: deja de estar oculto (moverse, atacar, trabajar, tiempo agotado...) y avisa al mapa
function revealPlayer(socketId, reason = 'action') {
  const player = connectedPlayers.get(socketId);
  if (!player || !player.hiddenUntil) return false;
  const was = reveal(player);
  if (!was && reason !== 'expired') return false;
  if (player.map) io.to(player.map).emit('player_hidden', { socketId, hidden: false, reason });
  return true;
}
// Ocultamientos que caducan
setInterval(() => {
  const now = Date.now();
  for (const [sid, p] of connectedPlayers) {
    if (p.hiddenUntil && p.hiddenUntil <= now) revealPlayer(sid, 'expired');
  }
}, 1000).unref?.();

// ==================== MENSAJES DEL JUEGO ====================
// Cada tema tiene su archivo en socket/handlers/; todos reciben el mismo contexto compartido.
const sharedContext = {
  io, Character, connectedPlayers, characterSockets, adminLockedSockets,
  mapManager, npcManager, guardSystem, petSystem, statusEffects, partySystem, tradeSystem,
  botManager, botBrain, pvpEvent, merchantStock, resourceNodes,
  stockOf, trainSkill, accrueSkill, flushSkillAccrual, acceptReportedInventory, syncInventory, lockInventory,
  tutorialEvent, getPlayersInMap, sendDoorsState, groundItems, sendGroundState, revealPlayer,
  // player_moved por cercanía (área de interés)
  moveBroadcaster: createMoveBroadcaster({
    io, connectedPlayers,
    radius: GAME_CONFIG.socket?.moveRadius ?? 18,
    farIntervalMs: GAME_CONFIG.socket?.farMoveIntervalMs ?? 2000
  })
};
const handlerGroups = [
  registerSessionHandlers,    // entrar, moverse, puertas, desconexión
  registerChatHandlers,       // chat
  registerCharacterHandlers,  // update_stats, puntos de habilidad, mascota, facción
  registerCombatHandlers,     // PvP, NPCs, bots, hechizos de estado, resurrección
  registerEconomyHandlers,    // embarcaciones, herrería, tiendas, fabricación, recolección
  registerPartyTradeHandlers, // grupos y comercio entre jugadores
  registerBankHandlers,       // banco
  registerFairyVillageHandlers, // poblado de las hadas
  registerQuestHandlers        // misiones secundarias de los NPC dadores
];

io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado: ${socket.id}`);
  // Cola del socket: los mensajes que leen y guardan el personaje se procesan de uno en uno y en
  // orden de llegada (si no, un update_stats antiguo podía guardarse después y deshacer un cambio)
  // Configuración de balanceo vigente (de la BD) para las reglas del cliente
  socket.emit('balance_config', clientBalanceConfig());
  const serial = createSocketQueue();
  const characterAction = createCharacterAction({ socket, players: connectedPlayers, Character, serial });
  const ctx = { ...sharedContext, serial, characterAction };
  for (const register of handlerGroups) register(socket, ctx);
});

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
        isHidden: isHidden(player),
        poisoned: !!player.isPoisoned,
        work: player.work ? { active: true, ...player.work } : null,
        meditation: player.meditation && !player.isGhost && player.isAlive !== false ? { active: true, ...player.meditation } : null,
        shapeshift: player.shapeshift && !player.isGhost && player.isAlive !== false ? { active: true, ...player.shapeshift } : null,
        pose: player.pose && !player.isGhost && player.isAlive !== false ? player.pose : null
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
  
  ruleModsReady.then(() => httpServer.listen(PORT, HOST, () => {
    console.log('\n===========================================');
    console.info(`🚀 Servidor ${contentRegistry.branding.name} iniciado`);
    console.info(`📡 Puerto: ${PORT}`);
    console.log(`🌐 Host: ${HOST} (accesible desde localhost:${PORT})`);
    console.info(`🌍 Modo: ${process.env.NODE_ENV || 'development'}`);
    console.log(`🔗 URL: http://localhost:${PORT}`);
    console.log('===========================================\n');
  }));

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
