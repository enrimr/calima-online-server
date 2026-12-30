import mongoose from 'mongoose';

/**
 * Bot de servidor: jugador simulado que ven todos los clientes del multijugador.
 * Se gestiona desde el admin (vida, nivel, equipamiento, mapa, resucitar...).
 */
const botSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 24 },
  class: { type: String, default: 'guerrero' },
  race: { type: String, enum: ['human', 'dwarf', 'creature', 'triton', 'gallotia', 'elf', 'orc', 'drago'], default: 'human' },
  faction: { type: String, default: 'ciudadano' },
  level: { type: Number, default: 1, min: 1, max: 100 },
  hp: { type: Number, default: 100, min: 0 },
  maxHp: { type: Number, default: 100, min: 1 },
  equipment: {
    weapon: { type: String, default: null },
    shield: { type: String, default: null },
    helmet: { type: String, default: null },
    armor: { type: String, default: null },
    ring: { type: String, default: null },
    amulet: { type: String, default: null },
    belt: { type: String, default: null }
  },
  appearance: { type: mongoose.Schema.Types.Mixed, default: () => ({ body: 1, head: 1, heading: 3, race: 1 }) },
  map: { type: String, default: 'newbie_city' },
  x: { type: Number, default: 50 },
  y: { type: Number, default: 50 },
  isAlive: { type: Boolean, default: true },
  active: { type: Boolean, default: true },
  behavior: { type: String, enum: ['wander', 'idle'], default: 'wander' },
  // IA (systems/BotBrain.js): carácter para el modelo de lenguaje y si la usa
  ai: { type: Boolean, default: true },
  personality: { type: String, default: '', maxlength: 300 },
  // Para comerciar con los jugadores (TradeSystem.js)
  gold: { type: Number, default: 0, min: 0 },
  inventory: [{ _id: false, slot: Number, itemId: String, quantity: Number }],
  // Progreso como un jugador: experiencia de los monstruos (NPCManager.updatePlayerRewards) y atributos
  experience: { type: Number, default: 0, min: 0 },
  skillPoints: { type: Number, default: null },
  restExp: { type: Number, default: 0 },
  attributes: { type: mongoose.Schema.Types.Mixed, default: null },
  // Criminalidad: mismas reglas que los jugadores (PlayerDamage.pvpCriminalityGain)
  criminalStatus: { type: Number, default: 0, min: 0 }
}, { timestamps: true });

export default mongoose.models.Bot || mongoose.model('Bot', botSchema);
