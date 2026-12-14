import express from 'express';
import { getGameStats, getUsers, updateUser, banUser, getAllCharacters, updateCharacter, getActiveNPCs, regenerateNPCInstances } from '../controllers/adminController.js';
import { listBots, createBot, updateBot, deleteBot, resurrectBot, teleportBot } from '../controllers/botController.js';
import { getPvpEvent, startPvpEvent, stopPvpEvent } from '../controllers/pvpEventController.js';
import { getBalance } from '../controllers/balanceController.js';
import { getWorld } from '../controllers/worldController.js';
import { listWatchTargetsHandler, getWatchView } from '../controllers/watchController.js';
import { protect, authorize } from '../middleware/auth.js';

const router = express.Router();

// Todas las rutas de admin requieren autenticación
router.use(protect);
// Ningún jugador normal entra en /api/admin (cada controlador vuelve a comprobar el rol exacto)
router.use(authorize('admin', 'moderator'));

// GET /api/admin/stats - Obtener estadísticas del juego
router.get('/stats', getGameStats);

// GET /api/admin/users - Obtener lista de usuarios (solo admin)
router.get('/users', getUsers);

// PUT /api/admin/users/:userId - Actualizar usuario (solo admin)
router.put('/users/:userId', updateUser);

// POST /api/admin/users/:userId/ban - Banear/desbanear usuario (solo admin)
router.post('/users/:userId/ban', banUser);

// GET /api/admin/characters - Obtener todos los personajes (solo admin/moderator)
router.get('/characters', getAllCharacters);

// PUT /api/admin/characters/:characterId - Actualizar personaje (solo admin/moderator)
router.put('/characters/:characterId', updateCharacter);

// GET /api/admin/npcs - Obtener lista de NPCs activos (solo admin/moderator)
router.get('/npcs', getActiveNPCs);

// Bots del multijugador (solo admin/moderator)
router.get('/bots', listBots);
router.post('/bots', createBot);
router.put('/bots/:botId', updateBot);
router.delete('/bots/:botId', deleteBot);
router.post('/bots/:botId/resurrect', resurrectBot);
router.post('/bots/:botId/teleport', teleportBot);

// Evento «todos contra todos» en las ciudades (solo admin/moderator)
// GET /api/admin/balance - Simulación de combates para el balanceo
router.get('/balance', getBalance);
// GET /api/admin/world - Catálogo de mapas y criaturas
router.get('/world', getWorld);
// Modo «Ver»: lo que ve un jugador online, una criatura o un NPC fijo
router.get('/watch', listWatchTargetsHandler);
router.get('/watch/:kind/:id', getWatchView);

router.get('/pvp-event', getPvpEvent);
router.post('/pvp-event', startPvpEvent);
router.delete('/pvp-event', stopPvpEvent);

export default router;
