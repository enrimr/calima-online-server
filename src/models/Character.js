import mongoose from 'mongoose';
import { getExpForNextLevel } from '../config/experienceTable.js';
import { CLASS_LEVEL_MODS, resolveClass } from '../config/classes.js';
import { SPRITE_VERSIONS } from '../config/spriteVersions.js';
import { FAIRY_ROLES } from '../systems/FairySystem.js';
import { ensureSkillPoints, SKILL_POINTS_PER_LEVEL } from '../systems/SkillTraining.js';

const characterSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: [true, 'El nombre del personaje es obligatorio'],
    unique: true,
    trim: true,
    minlength: [3, 'El nombre debe tener al menos 3 caracteres'],
    maxlength: [20, 'El nombre no puede tener más de 20 caracteres'],
    match: [/^[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ ]+$/, 'El nombre solo puede contener letras y números']
  },
  class: {
    type: String,
    required: true,
    enum: ['warrior', 'mage', 'archer', 'cleric', 'thief', 'bard', 'guerrero', 'mago', 'arquero', 'clerigo', 'asesino', 'paladin', 'bardo', 'ladron', 'bandido', 'cazador', 'druida', 'trabajador', 'pirata', 'trampantojo', 'shapeshifter', 'pastor', 'shepherd'],
    default: 'guerrero'
  },
  faction: {
    type: String,
    enum: ['ciudadano', 'criminal', 'armada', 'caos', 'neutral'],
    default: 'ciudadano'
  },
  // Barca construida con madera: permite navegar por el agua (p. ej. hasta la Isla del Dragón)
  hasBoat: { type: Boolean, default: false },
  // Exp de Herrería hacia el siguiente nivel: la Herrería la sube el servidor (smith_craft), no el cliente
  smithingExp: { type: Number, default: 0, min: 0 },
  // Exp hacia el siguiente nivel de las profesiones que sube el servidor (mining, tailoring… ver Economy.js)
  skillExp: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  // Puntos de habilidad sin gastar: 10 por nivel, los gasta spend_skill_point (null = personaje antiguo, ver SkillTraining.js)
  skillPoints: { type: Number, default: null, min: 0 },
  // Experiencia de descanso acumulada estando desconectado (systems/RestedExp.js)
  restExp: { type: Number, default: 0, min: 0 },
  // Última hoguera en la que descansó (systems/Bonfire.js): de fantasma puede reavivar ahí
  bonfire: {
    type: new mongoose.Schema({
      id: String, map: String, x: Number, y: Number, name: String
    }, { _id: false }),
    default: null
  },
  // Mascota del Domador: animal domado que sigue al jugador y lucha a su lado (null si no tiene)
  pet: {
    type: new mongoose.Schema({
      npcTypeId: { type: Number, required: true },
      name: { type: String, default: '' },
      hp: { type: Number, default: 0 },
      faintedUntil: { type: Date, default: null }
    }, { _id: false }),
    default: null
  },
  
  // Rol del hada de los novatos, sorteado al crear el personaje (systems/FairySystem.js). null = antiguo
  fairyRole: { type: String, enum: [...FAIRY_ROLES, null], default: null },
  // Hada que tiene asignada en el poblado de las hadas (systems/FairyVillage.js). null = aún no ha ido
  villageFairy: { type: Number, min: 0, default: null },

  // Apariencia
  appearance: {
    body: { type: Number, default: 1, min: 1, max: 10 },
    head: { type: Number, default: 1, min: 1, max: 50 },
    heading: { type: Number, default: 3, min: 1, max: 4 }, // Dirección que mira
    race: { type: Number, default: 1, min: 1, max: 8 }, // 1=humano, 2=enano, 3=criatura, 4=tritón, 5=gallotia, 6=elfo, 7=orco, 8=drago
    hairColor: { type: Number, default: 1, min: 1, max: 9 },
    hairStyle: { type: Number, default: 1, min: 1, max: 7 },
    gender: { type: Number, default: 1, enum: [1, 2] }, // 1=masculino, 2=femenino (de momento sin sprite propio)
    // Versión de sprite fijada por un admin ('' = actual). Ver src/config/spriteVersions.js
    spriteVersion: { type: String, default: '', enum: SPRITE_VERSIONS }
  },
  
  // Posición en el mundo
  position: {
    map: { type: String, default: 'newbie_city' },
    x: { type: Number, default: 50, min: 0, max: 99 },
    y: { type: Number, default: 50, min: 0, max: 99 }
  },
  
  // Stats base
  stats: {
    level: { type: Number, default: 1, min: 1, max: 100 },
    experience: { type: Number, default: 0, min: 0 },
    gold: { type: Number, default: 100, min: 0 },
    
    // Atributos principales
    strength: { type: Number, default: 18, min: 1, max: 99 },
    dexterity: { type: Number, default: 18, min: 1, max: 99 },
    intelligence: { type: Number, default: 18, min: 1, max: 99 },
    constitution: { type: Number, default: 18, min: 1, max: 99 },
    charisma: { type: Number, default: 18, min: 1, max: 99 },
    
    // Vida y maná
    hp: { type: Number, default: 100 },
    maxHp: { type: Number, default: 100 },
    mana: { type: Number, default: 50 },
    maxMana: { type: Number, default: 50 },
    stamina: { type: Number, default: 100 },
    maxStamina: { type: Number, default: 100 },
    
    // Stats de combate
    minDamage: { type: Number, default: 1 },
    maxDamage: { type: Number, default: 3 },
    defense: { type: Number, default: 0 },
    magicDefense: { type: Number, default: 0 },
    evasion: { type: Number, default: 0 },
    accuracy: { type: Number, default: 50 }
  },
  
  // Habilidades
  skills: {
    sword: { type: Number, default: 0, min: 0, max: 100 },
    axe: { type: Number, default: 0, min: 0, max: 100 },
    mace: { type: Number, default: 0, min: 0, max: 100 },
    dagger: { type: Number, default: 0, min: 0, max: 100 },
    staff: { type: Number, default: 0, min: 0, max: 100 },
    bow: { type: Number, default: 0, min: 0, max: 100 },
    projectile: { type: Number, default: 0, min: 0, max: 100 },
    shield: { type: Number, default: 0, min: 0, max: 100 },
    meditation: { type: Number, default: 0, min: 0, max: 100 },
    survival: { type: Number, default: 0, min: 0, max: 100 },
    taming: { type: Number, default: 0, min: 0, max: 100 },
    mining: { type: Number, default: 0, min: 0, max: 100 },
    woodcutting: { type: Number, default: 0, min: 0, max: 100 },
    fishing: { type: Number, default: 0, min: 0, max: 100 },
    blacksmithing: { type: Number, default: 0, min: 0, max: 100 },
    carpentry: { type: Number, default: 0, min: 0, max: 100 },
    navigation: { type: Number, default: 0, min: 0, max: 100 },
    // Profesiones nuevas: Sastre, Cocinero, Alquimista y Mercader
    tailoring: { type: Number, default: 0, min: 0, max: 100 },
    cooking: { type: Number, default: 0, min: 0, max: 100 },
    alchemy: { type: Number, default: 0, min: 0, max: 100 },
    trading: { type: Number, default: 0, min: 0, max: 100 },
    lockpicking: { type: Number, default: 0, min: 0, max: 100 },
    stealth: { type: Number, default: 0, min: 0, max: 100 },
    magic: { type: Number, default: 0, min: 0, max: 100 },
    // Skills del web que se suben con puntos de habilidad (SkillTraining.js)
    combat: { type: Number, default: 0, min: 0, max: 100 },
    defense: { type: Number, default: 0, min: 0, max: 100 },
    ranged: { type: Number, default: 0, min: 0, max: 100 },
    wrestling: { type: Number, default: 0, min: 0, max: 100 },
    tactics: { type: Number, default: 0, min: 0, max: 100 },
    leadership: { type: Number, default: 0, min: 0, max: 100 },
    stealing: { type: Number, default: 0, min: 0, max: 100 },
    stabbing: { type: Number, default: 0, min: 0, max: 100 }
  },
  
  // Inventario (slots 1-30; objetos iguales se apilan en un solo hueco)
  inventory: [{
    slot: { type: Number, required: true, min: 1, max: 30 },
    itemId: { type: String, required: true },
    quantity: { type: Number, default: 1, min: 1 }
  }],
  
  // Banco (compartido entre ciudades: cualquier banquero da acceso)
  bank: {
    items: [{
      itemId: { type: String, required: true },
      quantity: { type: Number, default: 1, min: 1 }
    }],
    gold: { type: Number, default: 0, min: 0 }
  },

  // Equipamiento
  equipment: {
    weapon: { type: String, default: null },
    shield: { type: String, default: null },
    helmet: { type: String, default: null },
    armor: { type: String, default: null },
    ring: { type: String, default: null },
    amulet: { type: String, default: null },
    belt: { type: String, default: null }
  },
  
  // Hechizos conocidos
  spells: [{
    spellId: { type: String, required: true },
    slot: { type: Number, required: true, min: 1, max: 10 }
  }],
  // true: los hechizos solo se obtienen comprando su libro (personajes nuevos, o antiguos ya
  // migrados al entrar con los hechizos que antes se regalaban guardados en `spells`)
  spellsPurchaseOnly: { type: Boolean, default: false },
  
  // Estado del personaje
  state: {
    isAlive: { type: Boolean, default: true },
    isOnline: { type: Boolean, default: false },
    isMeditating: { type: Boolean, default: false },
    isParalyzed: { type: Boolean, default: false },
    isPoisoned: { type: Boolean, default: false },
    isInvisible: { type: Boolean, default: false }
  },
  
  // Reputación y criminalidad
  // Puntos de criminalidad (0-100): >= 50 criminal. Los suma el PvP en server.js
  criminalStatus: { type: Number, default: 0, min: 0 },
  reputation: {
    citizens: { type: Number, default: 0 },
    criminals: { type: Number, default: 0 },
    army: { type: Number, default: 0 },
    chaos: { type: Number, default: 0 }
  },
  
  killCount: {
    citizens: { type: Number, default: 0 },
    criminals: { type: Number, default: 0 },
    monsters: { type: Number, default: 0 }
  },
  
  // Guild/Clan
  guild: {
    guildId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guild', default: null },
    rank: { type: String, default: null }
  },
  
  // Estadísticas
  statistics: {
    totalPlayTime: { type: Number, default: 0 }, // en minutos
    deaths: { type: Number, default: 0 },
    questsCompleted: { type: Number, default: 0 },
    itemsCrafted: { type: Number, default: 0 },
    distanceTraveled: { type: Number, default: 0 }
  },
  
  // Misiones secundarias de los NPC dadores (ver systems/SideQuests.js): { [questId]: { status, progress, completions } }
  sideQuests: { type: mongoose.Schema.Types.Mixed, default: {} },

  // Misión de bienvenida «Primeros pasos» (ver systems/Tutorial.js)
  tutorial: {
    step: { type: Number, default: 0 },
    progress: { type: Number, default: 0 },
    done: { type: Boolean, default: false }
  },

  // Flags de sistema
  flags: {
    isNewbie: { type: Boolean, default: true },
    canTrade: { type: Boolean, default: true },
    tutorial: {
      completed: { type: Boolean, default: false },
      step: { type: Number, default: 0 }
    }
  },
  
  // Timestamps
  lastPlayed: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
}, {
  timestamps: true
});

// Índices
characterSchema.index({ 'position.map': 1 });
characterSchema.index({ 'state.isOnline': 1 });

// Método para calcular experiencia necesaria para siguiente nivel
characterSchema.methods.getExpForNextLevel = function() {
  return getExpForNextLevel(this.stats.level);
};

// Método para subir de nivel
characterSchema.methods.levelUp = function() {
  const oldLevel = this.stats.level;
  // Puntos de habilidad: 10 por nivel (los de antes se calculan con el nivel viejo)
  this.skillPoints = ensureSkillPoints(this) + SKILL_POINTS_PER_LEVEL;
  this.stats.level += 1;
  
  // Aumentar stats base según clase (config/classes.js)
  const mods = CLASS_LEVEL_MODS[resolveClass(this.class)];
  
  // Aumentar stats (máximo 99)
  this.stats.strength = Math.min(99, this.stats.strength + mods.str);
  this.stats.dexterity = Math.min(99, this.stats.dexterity + mods.dex);
  this.stats.intelligence = Math.min(99, this.stats.intelligence + mods.int);
  this.stats.constitution = Math.min(99, this.stats.constitution + mods.con);
  this.stats.charisma = Math.min(99, this.stats.charisma + mods.cha);
  
  // Aumentar HP y Mana según clase
  const hpGain = mods.hp + Math.floor(this.stats.constitution / 10);
  const manaGain = mods.mana + Math.floor(this.stats.intelligence / 10);
  
  this.stats.maxHp += hpGain;
  this.stats.maxMana += manaGain;
  this.stats.maxStamina += 5;
  
  // Curar completamente al subir de nivel
  this.stats.hp = this.stats.maxHp;
  this.stats.mana = this.stats.maxMana;
  this.stats.stamina = this.stats.maxStamina;
  
  // Actualizar stats de combate
  this.stats.minDamage = Math.floor(1 + (this.stats.level / 5));
  this.stats.maxDamage = Math.floor(3 + (this.stats.level / 3));
  
  return {
    oldLevel,
    newLevel: this.stats.level,
    hpGained: hpGain,
    manaGained: manaGain,
    newMaxHp: this.stats.maxHp,
    newMaxMana: this.stats.maxMana,
    newStats: {
      strength: this.stats.strength,
      dexterity: this.stats.dexterity,
      intelligence: this.stats.intelligence,
      constitution: this.stats.constitution,
      charisma: this.stats.charisma
    }
  };
};

// Método para añadir experiencia y verificar level ups
characterSchema.methods.addExperience = function(amount) {
  this.stats.experience += amount;
  
  const levelUps = [];
  
  // Verificar si sube de nivel (puede subir múltiples niveles)
  while (this.stats.experience >= this.getExpForNextLevel() && this.stats.level < 50) {
    const expNeeded = this.getExpForNextLevel();
    this.stats.experience -= expNeeded;
    const levelUpInfo = this.levelUp();
    levelUps.push(levelUpInfo);
  }
  
  return {
    expGained: amount,
    levelUps: levelUps,
    currentLevel: this.stats.level,
    currentExp: this.stats.experience,
    expForNext: this.getExpForNextLevel()
  };
};

// Método para verificar si hay espacio en inventario
characterSchema.methods.hasInventorySpace = function() {
  return this.inventory.length < 30;
};

// Método para añadir item al inventario
characterSchema.methods.addItem = function(itemId, quantity = 1) {
  // Buscar si ya existe el item (para items stackeables)
  const existingItem = this.inventory.find(item => item.itemId === itemId);
  
  if (existingItem) {
    existingItem.quantity += quantity;
  } else {
    if (!this.hasInventorySpace()) {
      return false;
    }
    
    // Encontrar primer slot vacío
    const usedSlots = new Set(this.inventory.map(item => item.slot));
    let slot = 1;
    while (usedSlots.has(slot) && slot <= 30) {
      slot++;
    }
    
    if (slot > 30) return false;
    
    this.inventory.push({ slot, itemId, quantity });
  }
  
  return true;
};

// Método para remover item del inventario
characterSchema.methods.removeItem = function(slot, quantity = null) {
  const itemIndex = this.inventory.findIndex(item => item.slot === slot);
  
  if (itemIndex === -1) return false;
  
  if (quantity === null || this.inventory[itemIndex].quantity <= quantity) {
    this.inventory.splice(itemIndex, 1);
  } else {
    this.inventory[itemIndex].quantity -= quantity;
  }
  
  return true;
};

const Character = mongoose.model('Character', characterSchema);

export default Character;