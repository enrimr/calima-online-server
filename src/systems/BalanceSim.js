/**
 * Simulador de partidas para ajustar el equilibrio (config/balance.js, config/experienceTable.js).
 *
 * Reproduce las reglas del servidor:
 *  - el jugador pega cada 1,5 s (CONFIG.COMBAT.ATTACK_COOLDOWN del web) con playerMeleeDamage / spellDamage
 *    y el bonus de atributo de su clase y nivel (Fuerza, Agilidad con arco, Inteligencia en hechizos);
 *  - el golpe del jugador pasa por la esquiva y la defensa del monstruo (applyNpcDefense);
 *  - el NPC pega cada 1 s (NPCManager.COMBAT_CHECK_INTERVAL), reducido por la armadura (applyArmor);
 *  - la vida no se regenera sola: se cura con pociones rojas (o al subir de nivel);
 *  - subida de nivel por clase (config/classes.js = Character.levelUp) y tabla de EXP por nivel;
 *  - cada clase juega según su estilo (CLASS_PLAYSTYLE): cuerpo a cuerpo, arco o hechizos.
 */
import { MONSTER_BALANCE, playerMeleeDamage, applyArmor, applyNpcDefense, SHOP_REFERENCE, SPELL_BALANCE, spellDamage, DRAGON_BREATH, breathDamage } from '../config/balance.js';
import { classMaxStats, resolveClass, canUseSpell } from '../config/classes.js';
import { getExpForNextLevel } from '../config/experienceTable.js';
import { startingKit } from '../config/startingKits.js';

const PLAYER_ATTACK_EVERY = 1.5;
const NPC_ATTACK_EVERY = 1;
const NPC_FIRST_ATTACK = 0.5; // el NPC llega y pega medio segundo después del primer golpe
const WALK_SECONDS_PER_KILL = 10; // buscar al siguiente monstruo
const APPROACH_SECONDS = 2; // a distancia (arco/hechizo) se dispara antes de que el monstruo llegue
const MANA_REGEN_PER_SECOND = 0.05; // meditar: 5% del maná máximo por segundo (MagicSystem del web)
const HEAVY = ['HELMET_FULL', 'SHIELD_IRON', 'ARMOR_PLATE', 'HELMET_GOLD', 'ARMOR_PLATE_GOLD'];
const SHOPPING_ORDER = ['SWORD', 'HELMET_LEATHER', 'SHIELD', 'ARMOR_LEATHER', 'SWORD_IRON',
  'HELMET_FULL', 'SHIELD_IRON', 'ARMOR_PLATE', 'HELMET_GOLD', 'ARMOR_PLATE_GOLD'];
const RANGED_SHOPPING = ['BOW', 'HELMET_LEATHER', 'ARMOR_LEATHER', 'BOW_ELVEN', 'SHIELD'];
const CASTER_SHOPPING = ['HELMET_LEATHER', 'SPELLBOOK_FIREBALL', 'ARMOR_LEATHER', 'SHIELD'];
const EXTRA_PRICES = { BOW: 250, BOW_ELVEN: 1100, SPELLBOOK_FIREBALL: 900 };
const SLOT = { SWORD: 'weapon', SWORD_IRON: 'weapon', BOW: 'weapon', BOW_ELVEN: 'weapon', SHIELD: 'shield', SHIELD_IRON: 'shield',
  HELMET_LEATHER: 'helmet', HELMET_FULL: 'helmet', HELMET_GOLD: 'helmet',
  ARMOR_LEATHER: 'armor', ARMOR_PLATE: 'armor', ARMOR_PLATE_GOLD: 'armor' };

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/**
 * Cómo juega cada clase (Classes.js del web: canUseMagic, canUseHeavyArmor, arma de inicio).
 *  style: melee | ranged (arco) | caster (hechizos; cuerpo a cuerpo sin maná)
 *  heals: se cura con Curar Heridas (maná) antes que con pociones.
 */
export const CLASS_PLAYSTYLE = {
  guerrero:   { style: 'melee',  heavy: true },
  paladin:    { style: 'melee',  heavy: true, heals: true },
  bandido:    { style: 'melee',  heavy: true },
  pirata:     { style: 'melee' },
  trabajador: { style: 'melee' },
  ladron:     { style: 'melee' },
  clerigo:    { style: 'melee',  heals: true },
  asesino:    { style: 'ranged' },
  cazador:    { style: 'ranged' },
  arquero:    { style: 'ranged' },
  mago:       { style: 'caster', heals: true },
  druida:     { style: 'caster', heals: true },
  bardo:      { style: 'caster', heals: true },
  // Frágil a propósito (poca vida y +25% de daño): el simulador no usa la transformación para huir
  trampantojo: { style: 'melee', fragile: true },
  pastor:     { style: 'caster', heals: true }
};
export const SIM_CLASSES = Object.keys(CLASS_PLAYSTYLE);

/** Vida máxima de un guerrero (compatibilidad). */
export function warriorMaxHp(level) {
  return classMaxStats('guerrero', level).maxHp;
}

function priceOf(item) { return EXTRA_PRICES[item] ?? SHOP_REFERENCE[item]; }

function shoppingList(cls) {
  const pl = CLASS_PLAYSTYLE[cls];
  if (pl.style === 'ranged') return RANGED_SHOPPING;
  if (pl.style === 'caster') return CASTER_SHOPPING;
  return pl.heavy ? SHOPPING_ORDER : SHOPPING_ORDER.filter(i => !HEAVY.includes(i));
}

/**
 * Un combate.
 * @returns {{ won: boolean, damageTaken: number, seconds: number, manaUsed: number, arrows: number, hits: number }}
 */
export function fight({ level, hp, weapon = null, equipment = {}, typeId, rand, cls = 'guerrero', mana = 0, spells = ['MAGIC_ARROW'], stats = classMaxStats(cls, level) }) {
  const m = MONSTER_BALANCE[typeId];
  spells = spells.filter(id => canUseSpell(cls, id)); // Bola de fuego / Rayo: solo clases mágicas
  const style = CLASS_PLAYSTYLE[resolveClass(cls)]?.style || 'melee';
  const atRange = style !== 'melee';
  let npcHp = m.hp, t = 0, taken = 0, manaLeft = mana, arrows = 0, hits = 0;
  let nextPlayer = 0, nextNpc = NPC_FIRST_ATTACK + (atRange ? APPROACH_SECONDS : 0);
  const ready = {};
  let nextBreath = 0; // los dragones abren con su llamarada
  while (npcHp > 0 && hp - taken > 0) {
    if (nextPlayer <= nextNpc) {
      t = nextPlayer;
      let dmg = null, magic = false;
      if (style === 'caster') {
        let best = null;
        for (const id of spells) {
          const s = SPELL_BALANCE[id];
          if (s.min === undefined || s.mana > manaLeft || (ready[id] || 0) > t) continue;
          if (!best || s.min + s.max > SPELL_BALANCE[best].min + SPELL_BALANCE[best].max) best = id;
        }
        if (best) { dmg = spellDamage(best, level, rand, stats); magic = true; manaLeft -= SPELL_BALANCE[best].mana; ready[best] = t + SPELL_BALANCE[best].cooldown; }
      }
      if (dmg === null) { dmg = playerMeleeDamage(level, weapon, rand, stats, { ranged: style === 'ranged' }); if (style === 'ranged') arrows++; }
      const mStats = { defense: m.defense, magicDefense: Math.floor(m.defense / 2), evasion: m.evasion };
      npcHp -= applyNpcDefense(dmg, mStats, { level, magic, rand }).damage; hits++; nextPlayer += PLAYER_ATTACK_EVERY;
    } else {
      t = nextNpc;
      const breath = DRAGON_BREATH[typeId];
      if (breath && t >= nextBreath) {
        taken += applyArmor(breathDamage(typeId, m.minHit, m.maxHit, rand), equipment, cls);
        nextBreath = t + breath.cooldownMs / 1000;
      } else {
        const raw = m.minHit + Math.floor(rand() * (m.maxHit - m.minHit + 1));
        taken += applyArmor(raw, equipment, cls);
      }
      nextNpc += NPC_ATTACK_EVERY;
    }
  }
  return { won: npcHp <= 0, damageTaken: taken, seconds: t, manaUsed: mana - manaLeft, arrows, hits };
}

/** Media de n combates a vida y maná llenos. */
export function fightStats({ level, typeId, weapon = null, equipment = {}, n = 500, seed = 7, cls = 'guerrero', spells }) {
  const rand = rng(seed);
  const stats = classMaxStats(cls, level);
  const { maxHp, maxMana } = stats;
  let wins = 0, lost = 0, secs = 0, hits = 0;
  for (let i = 0; i < n; i++) {
    const r = fight({ level, hp: maxHp, weapon, equipment, typeId, rand, cls, mana: maxMana, spells, stats });
    if (r.won) wins++;
    lost += Math.min(r.damageTaken, maxHp); secs += r.seconds; hits += r.hits;
  }
  return { winRate: wins / n, hpLossPct: (lost / n) / maxHp * 100, seconds: secs / n, hits: hits / n, maxHp };
}

/** Monstruo (no jefe ni criatura salvaje) más fuerte cuya zona corresponde al nivel. */
export function zoneMonsterFor(level) {
  let best = null;
  for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss || m.wild || m.designLevel > level) continue;
    if (!best || m.designLevel > MONSTER_BALANCE[best].designLevel) best = Number(id);
  }
  return best;
}

/**
 * Partida completa de una clase de nivel 1 a targetLevel, cazando siempre en su zona,
 * curándose (pociones o Curar Heridas), meditando y comprando equipo con el oro que gana.
 * kit: empieza con los objetos de inicio de su clase (config/startingKits.js); false = sin nada.
 */
export function simulateRun({ targetLevel = 28, seed = 42, startGold = 100, cls = 'guerrero', kit = true } = {}) {
  cls = resolveClass(cls);
  const pl = CLASS_PLAYSTYLE[cls];
  const rand = rng(seed);
  const potion = SHOP_REFERENCE.POTION_RED;
  const heal = SPELL_BALANCE.HEAL_WOUNDS;
  const max0 = classMaxStats(cls, 1);
  const p = { level: 1, exp: 0, ...max0, hp: max0.maxHp, mana: max0.maxMana, gold: startGold, weapon: null, equipment: {}, spells: ['MAGIC_ARROW'] };
  const s = { kills: 0, deaths: 0, potions: 0, potionGold: 0, arrowGold: 0, seconds: 0, restSeconds: 0, earned: 0, priestVisits: 0, heals: 0 };
  const levels = [];
  let levelStart = { kills: 0, seconds: 0 };
  const owned = new Set();
  const shopping = shoppingList(cls);
  let potionStock = 0, arrowStock = 0;
  if (kit) {
    const k = startingKit(cls);
    for (const [slot, id] of Object.entries(k.equipment)) {
      owned.add(id);
      if (slot === 'weapon') p.weapon = id; else p.equipment[slot] = id;
    }
    potionStock = k.items.POTION_RED || 0;
    arrowStock = k.items.ARROW || 0;
  }

  while (p.level < targetLevel && s.kills < 100000) {
    const typeId = zoneMonsterFor(p.level);
    const m = MONSTER_BALANCE[typeId];
    const r = fight({ level: p.level, hp: p.hp, weapon: p.weapon, equipment: p.equipment, typeId, rand, cls, mana: p.mana, spells: p.spells, stats: p });
    s.seconds += r.seconds + WALK_SECONDS_PER_KILL;
    p.hp -= r.damageTaken; p.mana -= r.manaUsed;
    const freeArrows = Math.min(arrowStock, r.arrows); arrowStock -= freeArrows;
    p.gold -= r.arrows - freeArrows; s.arrowGold += r.arrows - freeArrows;
    if (!r.won) { s.deaths++; p.hp = p.maxHp; p.mana = p.maxMana; s.seconds += 60; continue; }

    s.kills++; p.gold += m.gold; s.earned += m.gold; p.exp += m.experience;
    while (p.level < 50 && p.exp >= getExpForNextLevel(p.level)) {
      p.exp -= getExpForNextLevel(p.level); p.level++;
      Object.assign(p, classMaxStats(cls, p.level)); p.hp = p.maxHp; p.mana = p.maxMana;
      levels.push({ level: p.level, kills: s.kills - levelStart.kills, minutes: (s.seconds - levelStart.seconds) / 60,
        totalMinutes: s.seconds / 60, gold: p.gold, monster: typeId, gear: [p.weapon, ...Object.values(p.equipment), ...p.spells.slice(1)].filter(Boolean).join('+') || '-' });
      levelStart = { kills: s.kills, seconds: s.seconds };
    }

    // Curarse antes del siguiente combate si queda menos del 60%
    while (p.hp < p.maxHp * 0.6) {
      if (pl.heals && p.mana >= heal.mana && (pl.style === 'caster' || p.mana >= p.maxMana * 0.5)) {
        p.mana -= heal.mana; s.heals++; s.seconds += heal.cooldown;
        p.hp = Math.min(p.maxHp, p.hp + heal.heal[0] + Math.floor(rand() * (heal.heal[1] - heal.heal[0] + 1)) + heal.healPerLevel * p.level);
      } else if (potionStock > 0) { potionStock--; s.potions++; p.hp = Math.min(p.maxHp, p.hp + potion.heal); }
      else if (p.gold >= potion.price) { p.gold -= potion.price; s.potions++; s.potionGold += potion.price; p.hp = Math.min(p.maxHp, p.hp + potion.heal); }
      else { s.priestVisits++; s.seconds += 90; p.hp = p.maxHp; }
    }
    // Meditar si el maná baja de la mitad (solo quien lo usa)
    if ((pl.style === 'caster' || pl.heals) && p.mana < p.maxMana * 0.5) {
      const rest = (p.maxMana - p.mana) / (p.maxMana * MANA_REGEN_PER_SECOND);
      s.seconds += rest; s.restSeconds += rest; p.mana = p.maxMana;
    }

    // Comprar equipo (guardando 5 pociones de reserva)
    for (const item of shopping) {
      if (owned.has(item)) continue;
      const price = priceOf(item);
      if (p.gold - price < potion.price * 5) break;
      p.gold -= price; owned.add(item);
      if (item.startsWith('SPELLBOOK_')) p.spells.push(item.slice('SPELLBOOK_'.length));
      else if (SLOT[item] === 'weapon') p.weapon = item; else p.equipment[SLOT[item]] = item;
      break;
    }
  }
  return { player: p, stats: s, levels };
}
