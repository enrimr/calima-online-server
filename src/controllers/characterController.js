import Character from '../models/Character.js';
import User from '../models/User.js';
import { GAME_CONFIG } from '../config/gameConfig.js';
import { CLASS_START_STATS, resolveClass } from '../config/classes.js';
import { startingInventory, startingEquipment } from '../config/startingKits.js';
import { withStarterSpells } from '../systems/SpellRules.js';
import { getInstance as getMapManager } from '../systems/MapManager.js';
import { pickSpawnTile } from '../systems/SpawnPlacement.js';
import { randomFairyRole } from '../systems/FairySystem.js';

// @desc    Obtener todos los personajes del usuario
// @route   GET /api/characters
// @access  Private
export const getCharacters = async (req, res) => {
  try {
    const characters = await Character.find({ userId: req.user.userId })
      .select('-__v')
      .sort({ lastPlayed: -1 });

    res.json({
      success: true,
      count: characters.length,
      data: characters
    });
  } catch (error) {
    console.error('Error al obtener personajes:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener personajes'
    });
  }
};

// @desc    Obtener un personaje específico
// @route   GET /api/characters/:id
// @access  Private
export const getCharacter = async (req, res) => {
  try {
    // Admin/moderador pueden consultar cualquier personaje (panel de admin); el resto solo los suyos
    const isStaff = req.user.role === 'admin' || req.user.role === 'moderator';
    const character = await Character.findOne(
      isStaff ? { _id: req.params.id } : { _id: req.params.id, userId: req.user.userId }
    );

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    res.json({
      success: true,
      data: character
    });
  } catch (error) {
    console.error('Error al obtener personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener personaje'
    });
  }
};

// @desc    Crear nuevo personaje
// @route   POST /api/characters
// @access  Private
export const createCharacter = async (req, res) => {
  try {
    const { name, class: charClass, appearance } = req.body;

    // Validar campos obligatorios
    if (!name || !charClass) {
      return res.status(400).json({
        success: false,
        message: 'Nombre y clase son obligatorios'
      });
    }

    // Verificar límite de personajes por cuenta usando configuración
    const characterCount = await Character.countDocuments({ userId: req.user.userId });
    const maxCharacters = GAME_CONFIG.characters.maxPerUser;
    
    if (characterCount >= maxCharacters) {
      return res.status(400).json({
        success: false,
        message: `Has alcanzado el límite de ${maxCharacters} personajes por cuenta`
      });
    }

    // Verificar que el nombre no esté en uso
    const nameExists = await Character.findOne({ 
      name: { $regex: new RegExp(`^${name}$`, 'i') }
    });

    if (nameExists) {
      return res.status(400).json({
        success: false,
        message: 'Este nombre de personaje ya está en uso'
      });
    }

    // Calcular stats iniciales según clase
    const stats = CLASS_START_STATS[resolveClass(charClass)];

    // Posición inicial: casilla libre al azar dentro de la zona de aparición (no todos en la misma)
    const { defaultMap, defaultX, defaultY, zoneRadius = 3 } = GAME_CONFIG.spawn;
    const center = { x: defaultX, y: defaultY };
    const nearby = await Character.find({
      'position.map': defaultMap,
      'position.x': { $gte: defaultX - zoneRadius, $lte: defaultX + zoneRadius },
      'position.y': { $gte: defaultY - zoneRadius, $lte: defaultY + zoneRadius }
    }).select('position').lean();
    const taken = new Set(nearby.map(c => `${c.position.x},${c.position.y}`));
    const mapManager = getMapManager();
    const spawnTile = pickSpawnTile({
      center,
      radius: zoneRadius,
      isWalkable: (x, y) => !mapManager.getMap(defaultMap) || mapManager.isWalkable(defaultMap, x, y),
      isOccupied: (x, y) => taken.has(`${x},${y}`)
    });

    // Crear personaje con posición inicial desde configuración
    const character = await Character.create({
      userId: req.user.userId,
      name,
      class: charClass,
      // Hada de los novatos: ataque, defensa o curación, al azar y para siempre
      fairyRole: randomFairyRole(),
      appearance: appearance || {},
      position: {
        map: defaultMap,
        x: spawnTile.x,
        y: spawnTile.y
      },
      stats: {
        ...stats,
        hp: stats.maxHp,
        mana: stats.maxMana,
        stamina: 100,
        maxStamina: 100,
        level: 1,
        experience: 0,
        gold: GAME_CONFIG.stats.initialGold,
        defense: 0,
        magicDefense: 0,
        evasion: 0,
        accuracy: 50
      },
      // Objetos de inicio de la clase (config/startingKits.js) + extra de configuración
      inventory: startingInventory(resolveClass(charClass), GAME_CONFIG.inventory.initialItems),
      equipment: startingEquipment(resolveClass(charClass)),
      // Todos empiezan sabiendo los hechizos iniciales (SpellRules.js), también el mago
      spells: withStarterSpells([], charClass)
    });

    console.log(`✅ Personaje creado: ${character.name} (${charClass}) en ${character.position.map} (${character.position.x}, ${character.position.y})`);
    console.log(`   Apariencia:`, character.appearance);

    res.status(201).json({
      success: true,
      message: 'Personaje creado exitosamente',
      data: character
    });
  } catch (error) {
    console.error('Error al crear personaje:', error);

    // Manejo de errores de validación
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        success: false,
        message: messages[0] || 'Error de validación'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Error al crear personaje'
    });
  }
};

// @desc    Actualizar personaje
// @route   PUT /api/characters/:id
// @access  Private
// Campos que un jugador puede cambiar de su personaje por REST
export const PLAYER_EDITABLE_FIELDS = ['appearance'];

export const updateCharacter = async (req, res) => {
  try {
    const character = await Character.findOne({
      _id: req.params.id,
      userId: req.user.userId
    });

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // Stats, inventario, equipo, hechizos, posición y estado los decide el servidor durante la partida
    // (socket con validación). Por REST el jugador solo puede cambiar campos cosméticos.
    const allowedUpdates = PLAYER_EDITABLE_FIELDS;
    const updates = {};

    Object.keys(req.body).forEach(key => {
      if (allowedUpdates.includes(key)) {
        updates[key] = req.body[key];
      }
    });

    Object.assign(character, updates);
    await character.save();

    res.json({
      success: true,
      message: 'Personaje actualizado exitosamente',
      data: character
    });
  } catch (error) {
    console.error('Error al actualizar personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar personaje'
    });
  }
};

// @desc    Eliminar personaje
// @route   DELETE /api/characters/:id
// @access  Private
export const deleteCharacter = async (req, res) => {
  try {
    const character = await Character.findOne({
      _id: req.params.id,
      userId: req.user.userId
    });

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // No permitir eliminar personajes online
    if (character.state.isOnline) {
      return res.status(400).json({
        success: false,
        message: 'No puedes eliminar un personaje que está conectado'
      });
    }

    await Character.deleteOne({ _id: character._id });

    res.json({
      success: true,
      message: 'Personaje eliminado exitosamente'
    });
  } catch (error) {
    console.error('Error al eliminar personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al eliminar personaje'
    });
  }
};

// @desc    Seleccionar personaje para jugar
// @route   POST /api/characters/:id/select
// @access  Private
export const selectCharacter = async (req, res) => {
  try {
    const character = await Character.findOne({
      _id: req.params.id,
      userId: req.user.userId
    });

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // Verificar que el personaje no esté ya conectado
    if (character.state.isOnline) {
      return res.status(400).json({
        success: false,
        message: 'Este personaje ya está conectado'
      });
    }

    // Marcar como online y actualizar última jugada
    character.state.isOnline = true;
    character.lastPlayed = new Date();
    await character.save();

    res.json({
      success: true,
      message: 'Personaje seleccionado exitosamente',
      data: character
    });
  } catch (error) {
    console.error('Error al seleccionar personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al seleccionar personaje'
    });
  }
};

// @desc    Desconectar personaje
// @route   POST /api/characters/:id/disconnect
// @access  Private
export const disconnectCharacter = async (req, res) => {
  try {
    const character = await Character.findOne({
      _id: req.params.id,
      userId: req.user.userId
    });

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // Guardar estado y marcar como offline
    character.state.isOnline = false;
    character.state.isMeditating = false;
    character.lastPlayed = new Date();
    
    // La posición y los stats finales NO se aceptan del cliente: ya los guarda el servidor durante la partida

    await character.save();

    // IMPORTANTE: Forzar desconexión si el personaje está conectado en otra sesión
    const { io, characterSockets } = await import('../server.js');
    const socketId = characterSockets.get(character._id.toString());
    
    if (socketId) {
      console.log(`🔌 Forzando desconexión del personaje ${character.name} (socketId: ${socketId})`);
      
      // Enviar evento de desconexión forzada al cliente
      io.to(socketId).emit('force_disconnect', {
        message: 'Has sido desconectado del juego',
        reason: 'disconnect_from_lobby'
      });
      
      // Desconectar el socket
      const socket = io.sockets.sockets.get(socketId);
      if (socket) {
        socket.disconnect(true);
      }
      
      // Limpiar del mapeo
      characterSockets.delete(character._id.toString());
    }

    res.json({
      success: true,
      message: 'Personaje desconectado exitosamente'
    });
  } catch (error) {
    console.error('Error al desconectar personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al desconectar personaje'
    });
  }
};

// @desc    Verificar disponibilidad de nombre
// @route   GET /api/characters/check-name/:name
// @access  Private
export const checkNameAvailability = async (req, res) => {
  try {
    const { name } = req.params;

    const exists = await Character.findOne({
      name: { $regex: new RegExp(`^${name}$`, 'i') }
    });

    res.json({
      success: true,
      available: !exists
    });
  } catch (error) {
    console.error('Error al verificar nombre:', error);
    res.status(500).json({
      success: false,
      message: 'Error al verificar nombre'
    });
  }
};

// @desc    Actualizar personaje (solo admin) - para panel de administración
// @route   PUT /api/admin/characters/:characterId
// @access  Private (Admin only)
export const adminUpdateCharacter = async (req, res) => {
  try {
    const { characterId } = req.params;
    const updates = req.body;

    const character = await Character.findById(characterId);
    
    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // Actualizar nombre si se proporciona
    if (updates.name && updates.name !== character.name) {
      // Verificar que el nuevo nombre no esté en uso
      const nameExists = await Character.findOne({ 
        name: { $regex: new RegExp(`^${updates.name}$`, 'i') },
        _id: { $ne: characterId }
      });

      if (nameExists) {
        return res.status(400).json({
          success: false,
          message: 'Este nombre ya está en uso por otro personaje'
        });
      }

      character.name = updates.name;
    }

    // Actualizar clase
    if (updates.class) {
      character.class = updates.class;
    }

    // Actualizar stats si se proporcionan
    if (updates.stats) {
      Object.assign(character.stats, updates.stats);
    }

    // Actualizar estado
    if (updates.state) {
      Object.assign(character.state, updates.state);
    }

    // Actualizar apariencia
    if (updates.appearance) {
      Object.assign(character.appearance, updates.appearance);
    }

    // Actualizar posición
    if (updates.position) {
      character.position = updates.position;
    }

    // Actualizar facción
    if (updates.faction) {
      character.faction = updates.faction;
    }

    // Actualizar criminalidad
    if (updates.criminalStatus !== undefined) {
      character.criminalStatus = updates.criminalStatus;
    }

    await character.save();

    res.json({
      success: true,
      message: 'Personaje actualizado exitosamente',
      data: character
    });

  } catch (error) {
    console.error('Error al actualizar personaje:', error);
    res.status(500).json({
      success: false,
      message: 'Error al actualizar personaje'
    });
  }
};
