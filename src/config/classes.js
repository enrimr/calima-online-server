import { baseItemId } from '../data/itemRarity.js';
/**
 * Clases (profesiones): stats iniciales y crecimiento por nivel.
 * Fuente única para characterController (creación), Character.levelUp y el simulador (systems/BalanceSim.js).
 * Claves en español (las que envía el web); CLASS_ALIASES traduce las del cliente Godot.
 */

/** Stats al crear el personaje. */
export const CLASS_START_STATS = {
  guerrero:   { strength: 20, dexterity: 15, intelligence: 12, constitution: 20, charisma: 14, maxHp: 120, maxMana: 40,  minDamage: 2, maxDamage: 5 },
  mago:       { strength: 12, dexterity: 14, intelligence: 22, constitution: 13, charisma: 16, maxHp: 80,  maxMana: 120, minDamage: 1, maxDamage: 3 },
  arquero:    { strength: 14, dexterity: 22, intelligence: 14, constitution: 16, charisma: 15, maxHp: 100, maxMana: 60,  minDamage: 2, maxDamage: 4 },
  clerigo:    { strength: 14, dexterity: 13, intelligence: 18, constitution: 16, charisma: 20, maxHp: 100, maxMana: 100, minDamage: 1, maxDamage: 4 },
  asesino:    { strength: 16, dexterity: 22, intelligence: 14, constitution: 14, charisma: 13, maxHp: 90,  maxMana: 50,  minDamage: 2, maxDamage: 6 },
  paladin:    { strength: 18, dexterity: 14, intelligence: 14, constitution: 20, charisma: 18, maxHp: 115, maxMana: 70,  minDamage: 2, maxDamage: 5 },
  bardo:      { strength: 13, dexterity: 16, intelligence: 16, constitution: 14, charisma: 22, maxHp: 95,  maxMana: 85,  minDamage: 1, maxDamage: 4 },
  ladron:     { strength: 14, dexterity: 22, intelligence: 14, constitution: 13, charisma: 15, maxHp: 90,  maxMana: 40,  minDamage: 2, maxDamage: 5 },
  bandido:    { strength: 18, dexterity: 18, intelligence: 11, constitution: 18, charisma: 13, maxHp: 110, maxMana: 35,  minDamage: 2, maxDamage: 5 },
  cazador:    { strength: 16, dexterity: 21, intelligence: 12, constitution: 16, charisma: 13, maxHp: 100, maxMana: 45,  minDamage: 2, maxDamage: 5 },
  druida:     { strength: 13, dexterity: 13, intelligence: 21, constitution: 14, charisma: 17, maxHp: 90,  maxMana: 110, minDamage: 1, maxDamage: 4 },
  trabajador: { strength: 18, dexterity: 16, intelligence: 13, constitution: 18, charisma: 13, maxHp: 105, maxMana: 30,  minDamage: 2, maxDamage: 4 },
  pirata:     { strength: 17, dexterity: 18, intelligence: 11, constitution: 17, charisma: 14, maxHp: 110, maxMana: 35,  minDamage: 2, maxDamage: 5 },
  // Se transforman en animal, árbol o piedra: a cambio son la clase más frágil (poca vida, poca defensa)
  trampantojo: { strength: 10, dexterity: 16, intelligence: 16, constitution: 8, charisma: 14, maxHp: 55, maxMana: 70, minDamage: 1, maxDamage: 3 },
  // Cuida a los animales: los animales le detectan más tarde y le pegan menos, los cura y los fortalece (systems/AnimalCare.js). Pega poco.
  pastor:     { strength: 12, dexterity: 14, intelligence: 18, constitution: 15, charisma: 20, maxHp: 95, maxMana: 100, minDamage: 1, maxDamage: 3 }
};

/** Subida por nivel. hp/mana: ganancia base, a la que se suma con/10 e int/10. */
export const CLASS_LEVEL_MODS = {
  guerrero:   { str: 3, dex: 1, int: 0, con: 3, cha: 1, hp: 10, mana: 3 },
  mago:       { str: 0, dex: 1, int: 3, con: 1, cha: 2, hp: 7,  mana: 8 },
  arquero:    { str: 1, dex: 3, int: 1, con: 2, cha: 1, hp: 9,  mana: 4 },
  clerigo:    { str: 1, dex: 1, int: 2, con: 2, cha: 3, hp: 8,  mana: 7 },
  asesino:    { str: 2, dex: 3, int: 1, con: 1, cha: 1, hp: 8,  mana: 3 },
  paladin:    { str: 2, dex: 1, int: 1, con: 3, cha: 2, hp: 9,  mana: 5 },
  bardo:      { str: 1, dex: 2, int: 2, con: 1, cha: 3, hp: 8,  mana: 6 },
  ladron:     { str: 1, dex: 4, int: 1, con: 0, cha: 1, hp: 10, mana: 2 },
  bandido:    { str: 2, dex: 2, int: 0, con: 2, cha: 1, hp: 9,  mana: 2 },
  cazador:    { str: 2, dex: 3, int: 0, con: 1, cha: 1, hp: 9,  mana: 3 },
  druida:     { str: 1, dex: 1, int: 3, con: 1, cha: 2, hp: 8,  mana: 7 },
  trabajador: { str: 2, dex: 2, int: 1, con: 2, cha: 1, hp: 9,  mana: 3 },
  pirata:     { str: 2, dex: 2, int: 0, con: 2, cha: 1, hp: 9,  mana: 2 },
  trampantojo: { str: 0, dex: 2, int: 2, con: 0, cha: 1, hp: 4,  mana: 5 },
  pastor:     { str: 0, dex: 1, int: 2, con: 2, cha: 3, hp: 8,  mana: 7 }
};

/**
 * Daño recibido según la clase (1 = normal). El Trampantojo recibe un 25% más:
 * es la desventaja de poder transformarse.
 */
export const CLASS_DAMAGE_TAKEN = { trampantojo: 1.25 };

/** Multiplicador de daño recibido de una clase */
export function classDamageTaken(cls) {
  return CLASS_DAMAGE_TAKEN[resolveClass(cls)] || 1;
}

/** Clases en inglés (cliente Godot / enum del modelo) -> clave en español. */
export const CLASS_ALIASES = {
  warrior: 'guerrero', mage: 'mago', archer: 'arquero', cleric: 'clerigo', thief: 'ladron', bard: 'bardo',
  assassin: 'asesino', bandit: 'bandido', hunter: 'cazador', druid: 'druida', worker: 'trabajador', pirate: 'pirata',
  shapeshifter: 'trampantojo', shepherd: 'pastor'
};

/** Clave en español de una clase (desconocida -> guerrero). */
export function resolveClass(cls) {
  if (CLASS_START_STATS[cls]) return cls;
  return CLASS_ALIASES[cls] || 'guerrero';
}

/** Vida y maná máximos y atributos de daño a un nivel, replicando Character.levelUp. */
export function classMaxStats(cls, level) {
  const key = resolveClass(cls);
  const s = CLASS_START_STATS[key], m = CLASS_LEVEL_MODS[key];
  let hp = s.maxHp, mana = s.maxMana, con = s.constitution, int = s.intelligence;
  let str = s.strength, dex = s.dexterity;
  for (let l = 2; l <= level; l++) {
    con = Math.min(99, con + m.con); int = Math.min(99, int + m.int);
    str = Math.min(99, str + m.str); dex = Math.min(99, dex + m.dex);
    hp += m.hp + Math.floor(con / 10);
    mana += m.mana + Math.floor(int / 10);
  }
  // Atributos de daño (config/balance.js attackAttributeBonus)
  return { maxHp: hp, maxMana: mana, strength: str, dexterity: dex, intelligence: int };
}

/**
 * Restricciones de equipo y magia por clase: canUseHeavyArmor / canUseMagic de js/systems/Classes.js
 * del web (copiados aquí porque el servidor no importa el código del cliente; mantener iguales).
 */
export const CLASS_ABILITIES = {
  guerrero:    { canUseHeavyArmor: true,  canUseMagic: false },
  mago:        { canUseHeavyArmor: false, canUseMagic: true },
  clerigo:     { canUseHeavyArmor: false, canUseMagic: true },
  paladin:     { canUseHeavyArmor: true,  canUseMagic: true },
  asesino:     { canUseHeavyArmor: false, canUseMagic: false },
  ladron:      { canUseHeavyArmor: false, canUseMagic: false },
  bandido:     { canUseHeavyArmor: true,  canUseMagic: false },
  cazador:     { canUseHeavyArmor: false, canUseMagic: false },
  arquero:     { canUseHeavyArmor: false, canUseMagic: false },
  druida:      { canUseHeavyArmor: false, canUseMagic: true },
  bardo:       { canUseHeavyArmor: false, canUseMagic: true },
  trabajador:  { canUseHeavyArmor: false, canUseMagic: false },
  pirata:      { canUseHeavyArmor: false, canUseMagic: false },
  trampantojo: { canUseHeavyArmor: false, canUseMagic: false },
  pastor:      { canUseHeavyArmor: false, canUseMagic: true }
};

/** Armadura pesada (placas, yelmos completos y escudo de hierro): la misma lista que usa BalanceSim. */
export const HEAVY_ARMOR = ['HELMET_FULL', 'SHIELD_IRON', 'ARMOR_PLATE', 'HELMET_GOLD', 'ARMOR_PLATE_GOLD'];

/** Hechizos de daño avanzados: solo para las clases mágicas (canUseMagic). */
export const MAGIC_ONLY_SPELLS = ['FIREBALL', 'LIGHTNING'];

const abilitiesOf = cls => CLASS_ABILITIES[resolveClass(cls)] || CLASS_ABILITIES.guerrero;
export const canUseHeavyArmor = cls => abilitiesOf(cls).canUseHeavyArmor;
export const canUseMagic = cls => abilitiesOf(cls).canUseMagic;

/** ¿Puede la clase equipar el objeto? (los ids con rareza cuentan como su objeto base) */
export function canEquipItem(cls, itemId) {
  if (!itemId || typeof itemId !== 'string') return true;
  const base = baseItemId(itemId);
  return !HEAVY_ARMOR.includes(base) || canUseHeavyArmor(cls);
}

/** ¿Puede la clase aprender/lanzar el hechizo? */
export function canUseSpell(cls, spellId) {
  return !MAGIC_ONLY_SPELLS.includes(spellId) || canUseMagic(cls);
}

/**
 * Quita del equipo reportado lo que la clase no puede llevar (slot -> null).
 * @returns {{ equipment: object, removed: string[] }}
 */
export function filterEquipmentForClass(cls, equipment) {
  if (!equipment || typeof equipment !== 'object') return { equipment, removed: [] };
  const out = { ...equipment }, removed = [];
  for (const [slot, id] of Object.entries(out)) {
    if (!canEquipItem(cls, id)) { out[slot] = null; removed.push(id); }
  }
  return { equipment: out, removed };
}
