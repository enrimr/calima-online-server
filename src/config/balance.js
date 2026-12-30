/**
 * Equilibrio de juego (online): monstruos, daño del jugador y armaduras.
 *
 * Valores ajustados con el simulador (npm run sim:balance, systems/BalanceSim.js):
 *  - Un guerrero con arma básica, al nivel de diseño de cada zona, pierde ~22-42% de vida
 *    por combate contra el monstruo de esa zona (el jefe final ~85%).
 *  - Subir de nivel en la zona que toca cuesta ~5 combates a nivel 1 y ~40 a nivel 28.
 *  - El oro por combate cubre las pociones que gasta y deja ~40-60% para equipo.
 *
 * Fuente de verdad: al arrancar, NPCManager.syncOnlineSpawns copia estos valores a la BD.
 */
import { classDamageTaken } from './classes.js';

/**
 * npcTypeId -> stats, recompensas y reaparición.
 * designLevel: nivel del jugador para el que está pensada la zona (no lo usa el juego, solo el simulador).
 * wild: criatura salvaje de los mapas; el simulador de progresión no la toma como monstruo de referencia.
 */
export const MONSTER_BALANCE = {
  1:  { designLevel: 1,  level: 1,  hp: 75,  minHit: 4,  maxHit: 7,  defense: 2,  evasion: 5,  experience: 20,   gold: 18,  respawnTime: 15000 }, // Goblin
  3:  { designLevel: 2,  level: 2,  hp: 75,  minHit: 5,  maxHit: 9,  defense: 3,  evasion: 6,  experience: 28,   gold: 22,  respawnTime: 18000 }, // Lobo Salvaje
  2:  { designLevel: 3,  level: 3,  hp: 100,  minHit: 5,  maxHit: 8,  defense: 4,  evasion: 6,  experience: 40,   gold: 30,  respawnTime: 20000 }, // Araña Gigante
  4:  { designLevel: 6,  level: 6,  hp: 140, minHit: 5,  maxHit: 9,  defense: 6,  evasion: 8,  experience: 75,   gold: 40,  respawnTime: 25000 }, // Goblin Bandido
  5:  { designLevel: 9,  level: 9,  hp: 170, minHit: 7,  maxHit: 11, defense: 8,  evasion: 12, experience: 120,  gold: 50,  respawnTime: 25000 }, // Lobo Sombrío
  6:  { designLevel: 12, level: 12, hp: 240, minHit: 7,  maxHit: 12, defense: 9,  evasion: 14, experience: 180,  gold: 65,  respawnTime: 25000 }, // Araña de Cueva
  7:  { designLevel: 16, level: 16, hp: 290, minHit: 9,  maxHit: 15, defense: 14, evasion: 10, experience: 280,  gold: 70,  respawnTime: 30000 }, // Orco Guerrero
  8:  { designLevel: 20, level: 20, hp: 390, minHit: 9,  maxHit: 15, defense: 16, evasion: 16, experience: 400,  gold: 80,  respawnTime: 30000 }, // Huargo de Montaña
  9:  { designLevel: 24, level: 24, hp: 440, minHit: 11, maxHit: 19, defense: 20, evasion: 18, experience: 560,  gold: 95,  respawnTime: 35000 }, // Tejedora Abisal
  10: { designLevel: 28, level: 28, hp: 870, minHit: 14, maxHit: 24, defense: 26, evasion: 14, experience: 2500, gold: 300, respawnTime: 60000, boss: true }, // Señor de la Guerra Orco
  13: { designLevel: 13, level: 13, hp: 230, minHit: 8,  maxHit: 13, defense: 8,  evasion: 22, experience: 210,  gold: 60,  respawnTime: 25000 }, // Monoloco (ágil: esquiva mucho)
  // Criaturas salvajes de los mapas (antes solo existían en local en el cliente web)
  14: { designLevel: 1,  level: 2,  hp: 80,  minHit: 4,  maxHit: 7,  defense: 1,  evasion: 3,  experience: 15,  gold: 12,  respawnTime: 15000, wild: true }, // Slime
  15: { designLevel: 7,  level: 7,  hp: 150, minHit: 5,  maxHit: 8,  defense: 4,  evasion: 18, experience: 70,  gold: 30,  respawnTime: 20000, wild: true }, // Murciélago (rápido, esquiva)
  16: { designLevel: 11, level: 11, hp: 225, minHit: 8,  maxHit: 13, defense: 10, evasion: 6,  experience: 190, gold: 60,  respawnTime: 25000, wild: true }, // Oso Pardo
  17: { designLevel: 14, level: 14, hp: 260, minHit: 9,  maxHit: 14, defense: 12, evasion: 6,  experience: 250, gold: 70,  respawnTime: 30000, wild: true }, // Troll de las Cavernas
  18: { designLevel: 16, level: 16, hp: 290, minHit: 8,  maxHit: 14, defense: 10, evasion: 16, experience: 250, gold: 60,  respawnTime: 30000, wild: true }, // Cabra Montesa
  19: { designLevel: 18, level: 18, hp: 310, minHit: 10, maxHit: 16, defense: 15, evasion: 8,  experience: 360, gold: 80,  respawnTime: 30000, wild: true }, // Troll
  20: { designLevel: 22, level: 22, hp: 380, minHit: 11, maxHit: 18, defense: 18, evasion: 10, experience: 480, gold: 90,  respawnTime: 35000, wild: true }, // Troll de Montaña
  21: { designLevel: 22, level: 23, hp: 370, minHit: 12, maxHit: 20, defense: 18, evasion: 8,  experience: 540, gold: 100, respawnTime: 40000, wild: true }, // Gigante de Montaña
  22: { designLevel: 24, level: 24, hp: 410, minHit: 11, maxHit: 18, defense: 24, evasion: 4,  experience: 600, gold: 100, respawnTime: 35000, wild: true }, // Gólem de Piedra
  23: { designLevel: 27, level: 28, hp: 440, minHit: 12, maxHit: 20, defense: 24, evasion: 10, experience: 800, gold: 140, respawnTime: 45000, wild: true }, // Guardián Ancestral
  24: { designLevel: 30, level: 30, hp: 1500, minHit: 18, maxHit: 30, defense: 30, evasion: 12, experience: 4500, gold: 600, respawnTime: 120000, boss: true, wild: true }, // Dragón (cima de la montaña, aliento de fuego)
  // Nuevos enemigos
  31: { designLevel: 15, level: 15, hp: 270, minHit: 9,  maxHit: 15, defense: 12, evasion: 8,  experience: 260, gold: 65,  respawnTime: 30000 }, // Esqueleto
  32: { designLevel: 6,  level: 6,  hp: 140, minHit: 5,  maxHit: 9,  defense: 7,  evasion: 6,  experience: 75,  gold: 40,  respawnTime: 25000 }, // Escorpión Gigante (veneno)
  33: { designLevel: 3,  level: 3,  hp: 95,  minHit: 5,  maxHit: 8,  defense: 5,  evasion: 4,  experience: 38,  gold: 26,  respawnTime: 18000 }, // Cangrejo Gigante
  34: { designLevel: 26, level: 26, hp: 470, minHit: 12, maxHit: 20, defense: 22, evasion: 14, experience: 700, gold: 120, respawnTime: 40000 }, // Elemental de Hielo
  35: { designLevel: 21, level: 21, hp: 360, minHit: 11, maxHit: 18, defense: 17, evasion: 12, experience: 470, gold: 90,  respawnTime: 35000 }, // Demonio de Lava
  36: { designLevel: 25, level: 25, hp: 420, minHit: 11, maxHit: 19, defense: 20, evasion: 16, experience: 640, gold: 110, respawnTime: 40000 }, // Dragoncillo (llamarada)
  37: { designLevel: 34, level: 34, hp: 2000, minHit: 20, maxHit: 32, defense: 30, evasion: 10, experience: 7000, gold: 1200, respawnTime: 180000, boss: true }, // Dragón de Magma (volcán, aliento de fuego)
  41: { designLevel: 24, level: 24, hp: 1300, minHit: 14, maxHit: 24, defense: 22, evasion: 18, experience: 3600, gold: 600,  respawnTime: 150000, boss: true }, // Tibicena (tubo volcánico, salto sombrío)
  42: { designLevel: 28, level: 28, hp: 2600, minHit: 18, maxHit: 30, defense: 28, evasion: 8,  experience: 9000, gold: 1600, respawnTime: 240000, boss: true }, // Guayota (tubo volcánico, erupción de lava en área)
  38: { designLevel: 14, level: 14, hp: 280, minHit: 7,  maxHit: 12, defense: 11, evasion: 4,  experience: 240, gold: 55,  respawnTime: 30000 }, // Lagarto Gigante (canario, lento y duro)
  // Isla del Dragón (solo en barca): zona post-final, muy difícil
  11: { designLevel: 32, level: 32, hp: 950,  minHit: 18, maxHit: 30, defense: 24, evasion: 22, experience: 1800,  gold: 260,  respawnTime: 45000, hardZone: true }, // León Fiero
  12: { designLevel: 40, level: 40, hp: 5500, minHit: 34, maxHit: 56, defense: 36, evasion: 10, experience: 16000, gold: 3500, respawnTime: 300000, boss: true } // Gran Dragón Ancestral
};

/**
 * Aliento de fuego de los dragones: además del mordisco, cada `cooldownMs` lanzan una llamarada
 * que alcanza hasta `range` casillas (también cuerpo a cuerpo) y hace `mult` veces su golpe normal.
 * Antes de soltarla el dragón «toma aire» (`windupMs`): el cliente lo avisa para poder apartarse.
 */
export const DRAGON_BREATH = {
  24: { range: 4, cooldownMs: 9000,  mult: 1.6, windupMs: 900 },  // Dragón
  12: { range: 5, cooldownMs: 8000,  mult: 1.8, windupMs: 900 },  // Gran Dragón Ancestral
  36: { range: 3, cooldownMs: 12000, mult: 1.3, windupMs: 700 },  // Dragoncillo
  37: { range: 5, cooldownMs: 9000,  mult: 1.7, windupMs: 900 },  // Dragón de Magma
  // Jefes guanches del tubo volcánico: mismo ciclo aviso→golpe, con ataque propio
  41: { range: 4, cooldownMs: 8000,  mult: 1.5, windupMs: 700, ability: 'shadow_leap' },            // Tibicena: salta desde la sombra
  42: { range: 6, cooldownMs: 10000, mult: 1.6, windupMs: 1200, ability: 'lava_eruption', aoe: 2 }  // Guayota: erupción en área
};

/** Nombre del ataque especial de un tipo (por defecto, el aliento de fuego de los dragones) */
export function breathAbility(npcTypeId) {
  return DRAGON_BREATH[npcTypeId]?.ability || 'fire_breath';
}

/** ¿Puede escupir fuego ya? (tipo con aliento, objetivo a su alcance y recarga lista) */
export function canBreathe(npcTypeId, distance, lastBreathAt, now = Date.now()) {
  const b = DRAGON_BREATH[npcTypeId];
  if (!b || !(distance <= b.range + 0.5)) return false;
  return !lastBreathAt || now - lastBreathAt >= b.cooldownMs;
}

/** Daño bruto (antes de armadura) de la llamarada */
export function breathDamage(npcTypeId, minHit, maxHit, rand = Math.random) {
  const b = DRAGON_BREATH[npcTypeId];
  const raw = minHit + Math.floor(rand() * (maxHit - minHit + 1));
  return b ? Math.round(raw * b.mult) : raw;
}

/** Copia stats/recompensas/reaparición de MONSTER_BALANCE sobre una definición de tipo de NPC (muta y devuelve def). */
export function applyMonsterBalance(def) {
  const b = MONSTER_BALANCE[def.npcTypeId];
  if (!b) return def;
  def.stats = {
    ...(def.stats || {}),
    level: b.level, hp: b.hp, maxHp: b.hp, minHit: b.minHit, maxHit: b.maxHit,
    defense: b.defense, magicDefense: Math.floor(b.defense / 2), evasion: b.evasion
  };
  def.rewards = { ...(def.rewards || {}), experience: b.experience, gold: b.gold };
  def.spawnConfig = { ...(def.spawnConfig || {}), respawnTime: b.respawnTime };
  return def;
}

import { baseItemId, equipmentAffixes } from '../data/itemRarity.js';
import { accessoryBonuses } from './accessories.js';

/**
 * Daño cuerpo a cuerpo del jugador: 7-13 + 2,4/nivel (redondeado) + bonus del arma equipada.
 * Antes 10-20 + 2/nivel: a nivel 1 se mataba a los monstruos de inicio en 3 golpes
 * (informe de admin «Balanceo»); el +2,4/nivel recupera el daño a partir del nivel ~12.
 */
export const PLAYER_MELEE = { min: 7, max: 13, perLevel: 2.4 };

/** Bonus de daño por arma (ids de js/systems/ItemTypes.js del web). Arma desconocida: DEFAULT_WEAPON_BONUS. */
export const WEAPON_BONUS = {
  SWORD: 5, SWORD_IRON: 10, BOW: 4, BOW_ELVEN: 8,
  AXE: 3, AXE_IRON: 5, PICKAXE: 2, PICKAXE_IRON: 4, FISHING_ROD: 0, FISHING_ROD_GOOD: 0,
  // Exclusivos de Arenaria / Sylvaran
  SCIMITAR: 8, BOW_LONG_ELVEN: 11,
  // Civilizaciones de Calima (lore compartido): en la escala de los objetos de daño parecido
  TEZEZE_MAHO: 6, BANOT_GUANCHE: 7, JOPESH_TIRO: 8, ARCO_TEJO_BRETON: 8,
  FRANCISCA_FRANCA: 9, ESPADA_CASTELLANA: 10, TRIDENTE_ATLANTE: 10,
  // Armas fluorescentes (de noche agrandan el halo de luz)
  SWORD_GLOW: 8, SPEAR_GLOW: 8,
  // Navidad (objetos de temporada, data/seasonalLoot.js)
  CANDY_CANE: 7
};
export let DEFAULT_WEAPON_BONUS = 3;

/** Reducción de daño recibido (%) por pieza equipada. Se suman y se limitan a MAX_ARMOR_REDUCTION. */
export const ARMOR_REDUCTION = {
  SHIELD: 5, SHIELD_IRON: 10,
  ARMOR_LEATHER: 8, ARMOR_PLATE: 15, ARMOR_PLATE_GOLD: 20, ROBE_MAGE: 3,
  HELMET_LEATHER: 4, HELMET_FULL: 7, HELMET_GOLD: 10, HOOD_MAGE: 2,
  // Exclusivos de Arenaria / Sylvaran
  SHIELD_BRONZE: 8, ROBE_DESERT: 11, TURBAN_DESERT: 5, CLOAK_ELVEN: 9, CIRCLET_ELVEN: 5,
  // Civilizaciones de Calima
  PELLICO_MAHO: 7, BONETE_MAHO: 3, TAMARCO_MENCEY: 7, TARJA_DRAGO: 6,
  COTA_CASTELLANA: 14, CELADA_CASTELLANA: 7, CORAZA_ORICALCO: 17, TUNICA_PURPURA: 6,
  BRIGANTINA_BRETONA: 10, LORIGA_FRANCA: 13, ESCUDO_UMBO_FRANCO: 9,
  // Navidad
  SANTA_SUIT: 6, SANTA_HAT: 3, ELF_TUNIC: 7, ELF_HAT: 3
};
export let MAX_ARMOR_REDUCTION = 45;

export function weaponBonus(weaponId) {
  if (!weaponId) return 0;
  return WEAPON_BONUS[baseItemId(weaponId)] ?? DEFAULT_WEAPON_BONUS;
}

/**
 * Bonus de daño por atributo: floor((valor - 15) / 3). 15 es el atributo «neutro» (0);
 * sin dato se toma 15 (sin bonus). Fuerza 92 -> +25, Inteligencia 94 -> +26, Fuerza 12 -> -1.
 */
export let ATTRIBUTE_NEUTRAL = 15;
/** Puntos de atributo por cada +1 de daño (el 3 de la fórmula). */
export let ATTRIBUTE_DIVISOR = 3;
export function attributeBonus(value) {
  const v = Number(value);
  return Math.floor(((Number.isFinite(v) ? v : ATTRIBUTE_NEUTRAL) - ATTRIBUTE_NEUTRAL) / ATTRIBUTE_DIVISOR);
}

/**
 * Valores sueltos (no tablas) que puede cambiar la configuración de balanceo en BD
 * (config/balanceConfig.js). Las tablas se cambian en su sitio, así que los imports ven siempre el valor vigente.
 */
export function setBalanceScalars({ defaultWeaponBonus, maxArmorReduction, attributeNeutral, attributeDivisor } = {}) {
  const num = (v, fallback, min = -Infinity) => (Number.isFinite(v) && v >= min ? v : fallback);
  DEFAULT_WEAPON_BONUS = num(defaultWeaponBonus, DEFAULT_WEAPON_BONUS);
  MAX_ARMOR_REDUCTION = num(maxArmorReduction, MAX_ARMOR_REDUCTION, 0);
  ATTRIBUTE_NEUTRAL = num(attributeNeutral, ATTRIBUTE_NEUTRAL);
  ATTRIBUTE_DIVISOR = num(attributeDivisor, ATTRIBUTE_DIVISOR, 0.0001);
}
export const balanceScalars = () => ({
  defaultWeaponBonus: DEFAULT_WEAPON_BONUS, maxArmorReduction: MAX_ARMOR_REDUCTION,
  attributeNeutral: ATTRIBUTE_NEUTRAL, attributeDivisor: ATTRIBUTE_DIVISOR
});

/**
 * Bonus de atributo de un ataque: cuerpo a cuerpo usa la Fuerza, las flechas la Agilidad
 * (dexterity) y los hechizos la Inteligencia.
 * @param {{strength?:number, dexterity?:number, intelligence?:number}|null} stats
 * @param {'melee'|'ranged'|'magic'} kind
 */
export function attackAttributeBonus(stats, kind = 'melee') {
  if (!stats) return 0;
  if (kind === 'magic') return attributeBonus(stats.intelligence);
  if (kind === 'ranged') return attributeBonus(stats.dexterity);
  return attributeBonus(stats.strength);
}

/**
 * Golpe físico del jugador (cuerpo a cuerpo o flecha): base + nivel + arma + atributo (mínimo 1).
 * @param {number} level @param {string|null} weaponId @param {() => number} rand
 * @param {object|null} stats stats del personaje (strength/dexterity); null = sin bonus de atributo
 * @param {{ranged?: boolean}} opts ranged: flecha (usa la Agilidad en lugar de la Fuerza)
 */
export function playerMeleeDamage(level, weaponId, rand = Math.random, stats = null, { ranged = false } = {}) {
  const { min, max, perLevel } = PLAYER_MELEE;
  const dmg = min + Math.floor(rand() * (max - min + 1)) + Math.round(perLevel * (level || 1)) + weaponBonus(weaponId)
    + attackAttributeBonus(stats, ranged ? 'ranged' : 'melee');
  return Math.max(1, dmg);
}

/** % de reducción de daño por el equipo (objeto { slot: itemId }; se ignoran los slots desconocidos). */
export function armorReduction(equipment) {
  if (!equipment || typeof equipment !== 'object') return 0;
  let total = 0;
  for (const id of Object.values(equipment)) {
    if (typeof id === 'string') total += ARMOR_REDUCTION[baseItemId(id)] || 0;
  }
  // Defensa extra de los objetos con rareza (data/itemRarity.js), dentro del mismo tope
  total += equipmentAffixes(equipment).def;
  // Defensa de los accesorios únicos (config/accessories.js)
  total += accessoryBonuses(equipment).defense;
  return Math.min(MAX_ARMOR_REDUCTION, total);
}

/** Daño de un NPC tras la armadura del objetivo (mínimo 1). */
export function applyArmor(damage, equipment, cls = null) {
  const pct = armorReduction(equipment);
  // Clases frágiles (Trampantojo) reciben más daño: config/classes.js CLASS_DAMAGE_TAKEN
  const taken = cls ? classDamageTaken(cls) : 1;
  return Math.max(1, Math.round(damage * taken * (100 - pct) / 100));
}

/**
 * Defensa y esquiva de los monstruos (MONSTER_BALANCE.defense / evasion).
 *  - Esquiva: % de fallar = evasion - nivel del atacante (entre 0 y MAX_MISS_PCT): un monstruo
 *    ágil esquiva mucho a jugadores de su nivel y casi nada a los que le superan.
 *    Los hechizos no se esquivan.
 *  - Defensa: resta defense * DEFENSE_FACTOR al golpe físico (cuerpo a cuerpo y flechas);
 *    los hechizos restan magicDefense (= defense / 2) con el mismo factor. Mínimo 1 de daño.
 * Al activarlas (antes el servidor las ignoraba) se bajó la vida de los trolls 17 y 19 (muy acorazados).
 */
export const NPC_DEFENSE = { DEFENSE_FACTOR: 0.25, MAX_MISS_PCT: 35 };

/** Probabilidad (0..1) de que el monstruo esquive un ataque físico. */
export function npcMissChance(evasion, attackerLevel) {
  const pct = (evasion || 0) - (attackerLevel || 1);
  return Math.max(0, Math.min(NPC_DEFENSE.MAX_MISS_PCT, pct)) / 100;
}

/**
 * Aplica esquiva y defensa del monstruo a un golpe del jugador.
 * @param {number} damage daño bruto
 * @param {{defense?:number, magicDefense?:number, evasion?:number}} stats stats del monstruo
 * @param {{level?:number, magic?:boolean, rand?:() => number}} opts
 * @returns {{ damage: number, missed: boolean }}
 */
export function applyNpcDefense(damage, stats, { level = 1, magic = false, rand = Math.random } = {}) {
  const s = stats || {};
  if (!magic && rand() < npcMissChance(s.evasion, level)) return { damage: 0, missed: true };
  const def = magic ? (s.magicDefense ?? Math.floor((s.defense || 0) / 2)) : (s.defense || 0);
  return { damage: Math.max(1, Math.round(damage - def * NPC_DEFENSE.DEFENSE_FACTOR)), missed: false };
}

/** Precios de tienda que usa el simulador (deben coincidir con js/entities/NPCTypes.js del web). */
export const SHOP_REFERENCE = {
  POTION_RED: { price: 20, heal: 50 },
  SWORD: 250, SWORD_IRON: 900,
  SHIELD: 200, SHIELD_IRON: 1200,
  HELMET_LEATHER: 150, HELMET_FULL: 1000, HELMET_GOLD: 4000,
  ARMOR_LEATHER: 400, ARMOR_PLATE: 2500, ARMOR_PLATE_GOLD: 8000,
  // Tiendas de Arenaria (armorer_arenaria) y Sylvaran (bowyer/druid_sylvaran)
  SCIMITAR: 600, SHIELD_BRONZE: 650, TURBAN_DESERT: 300, ROBE_DESERT: 800,
  BOW_LONG_ELVEN: 2600, CLOAK_ELVEN: 1500, CIRCLET_ELVEN: 900
};

/**
 * Hechizos (valores de js/systems/SpellTypes.js del web): daño = min..max + perLevel * nivel.
 * Ofensivos a +3/nivel (con +1 los magos tardaban 3x en subir y morían). Curar Heridas cura
 * heal + healPerLevel*nivel: la calcula el cliente (MagicSystem web / NPCController Godot).
 */
export const SPELL_BALANCE = {
  MAGIC_ARROW: { min: 8,  max: 15, perLevel: 3, mana: 10, cooldown: 2 },
  FIREBALL:    { min: 15, max: 25, perLevel: 3, mana: 20, cooldown: 3 },
  LIGHTNING:   { min: 25, max: 40, perLevel: 3, mana: 35, cooldown: 4 },
  POISON:      { min: 3,  max: 5,  perLevel: 0, mana: 22, cooldown: 8 },
  HEAL_WOUNDS: { heal: [15, 25], healPerLevel: 3, mana: 15, cooldown: 3 }
};

/**
 * Daño de un hechizo ofensivo, o null si no es ofensivo/no existe.
 * Con `stats` suma el bonus de Inteligencia (attributeBonus); mínimo 1.
 */
export function spellDamage(spellId, level, rand = Math.random, stats = null) {
  const s = SPELL_BALANCE[spellId];
  if (!s || s.min === undefined) return null;
  return Math.max(1, s.min + Math.floor(rand() * (s.max - s.min + 1)) + Math.round(s.perLevel * (level || 1))
    + attackAttributeBonus(stats, 'magic'));
}
