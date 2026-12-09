/**
 * Simulador de partidas para ajustar el equilibrio (config/balance.js, config/experienceTable.js).
 *
 * Reproduce las reglas del servidor:
 *  - el jugador pega cada 1,5 s (CONFIG.COMBAT.ATTACK_COOLDOWN del web) con playerMeleeDamage;
 *  - el NPC pega cada 1 s (NPCManager.COMBAT_CHECK_INTERVAL), reducido por la armadura (applyArmor);
 *  - la vida no se regenera sola: se cura con pociones rojas (o al subir de nivel);
 *  - subida de nivel de un guerrero (Character.levelUp) y tabla de EXP por nivel.
 */
import { MONSTER_BALANCE, playerMeleeDamage, applyArmor, SHOP_REFERENCE } from '../config/balance.js';
import { getExpForNextLevel } from '../config/experienceTable.js';

const PLAYER_ATTACK_EVERY = 1.5;
const NPC_ATTACK_EVERY = 1;
const NPC_FIRST_ATTACK = 0.5; // el NPC llega y pega medio segundo después del primer golpe
const WALK_SECONDS_PER_KILL = 10; // buscar al siguiente monstruo
const SHOPPING_ORDER = ['SWORD', 'HELMET_LEATHER', 'SHIELD', 'ARMOR_LEATHER', 'SWORD_IRON',
  'HELMET_FULL', 'SHIELD_IRON', 'ARMOR_PLATE', 'HELMET_GOLD', 'ARMOR_PLATE_GOLD'];
const SLOT = { SWORD: 'weapon', SWORD_IRON: 'weapon', SHIELD: 'shield', SHIELD_IRON: 'shield',
  HELMET_LEATHER: 'helmet', HELMET_FULL: 'helmet', HELMET_GOLD: 'helmet',
  ARMOR_LEATHER: 'armor', ARMOR_PLATE: 'armor', ARMOR_PLATE_GOLD: 'armor' };

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Vida máxima de un guerrero (100 base; +10 +con/10 por nivel, con empieza en 18 y sube 3). */
export function warriorMaxHp(level) {
  let hp = 100, con = 18;
  for (let l = 2; l <= level; l++) { con += 3; hp += 10 + Math.floor(con / 10); }
  return hp;
}

/** Un combate. @returns {{ won: boolean, damageTaken: number, seconds: number }} */
export function fight({ level, hp, weapon = null, equipment = {}, typeId, rand }) {
  const m = MONSTER_BALANCE[typeId];
  let npcHp = m.hp, t = 0, taken = 0;
  let nextPlayer = 0, nextNpc = NPC_FIRST_ATTACK;
  while (npcHp > 0 && hp - taken > 0) {
    if (nextPlayer <= nextNpc) {
      t = nextPlayer; npcHp -= playerMeleeDamage(level, weapon, rand); nextPlayer += PLAYER_ATTACK_EVERY;
    } else {
      t = nextNpc;
      const raw = m.minHit + Math.floor(rand() * (m.maxHit - m.minHit + 1));
      taken += applyArmor(raw, equipment); nextNpc += NPC_ATTACK_EVERY;
    }
  }
  return { won: npcHp <= 0, damageTaken: taken, seconds: t };
}

/** Media de n combates a vida llena. */
export function fightStats({ level, typeId, weapon = null, equipment = {}, n = 500, seed = 7 }) {
  const rand = rng(seed);
  const maxHp = warriorMaxHp(level);
  let wins = 0, lost = 0, secs = 0;
  for (let i = 0; i < n; i++) {
    const r = fight({ level, hp: maxHp, weapon, equipment, typeId, rand });
    if (r.won) wins++;
    lost += Math.min(r.damageTaken, maxHp); secs += r.seconds;
  }
  return { winRate: wins / n, hpLossPct: (lost / n) / maxHp * 100, seconds: secs / n, maxHp };
}

/** Monstruo (no jefe) más fuerte cuya zona corresponde al nivel. */
export function zoneMonsterFor(level) {
  let best = null;
  for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss || m.designLevel > level) continue;
    if (!best || m.designLevel > MONSTER_BALANCE[best].designLevel) best = Number(id);
  }
  return best;
}

/**
 * Partida completa de un guerrero de nivel 1 a targetLevel, cazando siempre en su zona,
 * comprando pociones y equipo con el oro que gana.
 */
export function simulateRun({ targetLevel = 28, seed = 42, startGold = 100 } = {}) {
  const rand = rng(seed);
  const potion = SHOP_REFERENCE.POTION_RED;
  const p = { level: 1, exp: 0, maxHp: warriorMaxHp(1), hp: warriorMaxHp(1), gold: startGold, weapon: null, equipment: {} };
  const s = { kills: 0, deaths: 0, potions: 0, potionGold: 0, seconds: 0, earned: 0, priestVisits: 0 };
  const levels = [];
  let levelStart = { kills: 0, seconds: 0 };
  const owned = new Set();

  while (p.level < targetLevel && s.kills < 100000) {
    const typeId = zoneMonsterFor(p.level);
    const m = MONSTER_BALANCE[typeId];
    const r = fight({ level: p.level, hp: p.hp, weapon: p.weapon, equipment: p.equipment, typeId, rand });
    s.seconds += r.seconds + WALK_SECONDS_PER_KILL;
    p.hp -= r.damageTaken;
    if (!r.won) { s.deaths++; p.hp = p.maxHp; s.seconds += 60; continue; }

    s.kills++; p.gold += m.gold; s.earned += m.gold; p.exp += m.experience;
    while (p.level < 50 && p.exp >= getExpForNextLevel(p.level)) {
      p.exp -= getExpForNextLevel(p.level); p.level++;
      p.maxHp = warriorMaxHp(p.level); p.hp = p.maxHp;
      levels.push({ level: p.level, kills: s.kills - levelStart.kills, minutes: (s.seconds - levelStart.seconds) / 60,
        totalMinutes: s.seconds / 60, gold: p.gold, monster: typeId, gear: [p.weapon, ...Object.values(p.equipment)].filter(Boolean).join('+') || '-' });
      levelStart = { kills: s.kills, seconds: s.seconds };
    }

    // Curarse antes del siguiente combate si queda menos del 60%
    while (p.hp < p.maxHp * 0.6) {
      if (p.gold >= potion.price) { p.gold -= potion.price; s.potions++; s.potionGold += potion.price; p.hp = Math.min(p.maxHp, p.hp + potion.heal); }
      else { s.priestVisits++; s.seconds += 90; p.hp = p.maxHp; }
    }

    // Comprar equipo (guardando 5 pociones de reserva)
    for (const item of SHOPPING_ORDER) {
      if (owned.has(item)) continue;
      const price = SHOP_REFERENCE[item];
      if (p.gold - price < potion.price * 5) break;
      p.gold -= price; owned.add(item);
      if (SLOT[item] === 'weapon') p.weapon = item; else p.equipment[SLOT[item]] = item;
      break;
    }
  }
  return { player: p, stats: s, levels };
}
