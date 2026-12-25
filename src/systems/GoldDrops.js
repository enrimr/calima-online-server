/**
 * Oro en el suelo (usa los mismos montones compartidos que GroundItems, con itemId GOLD_ITEM).
 *
 * - Tirar oro: el jugador deja parte de su oro en su casilla; lo recoge cualquiera (también él).
 *   La cantidad la valida el servidor: entera, > 0 y no más de la que tiene.
 * - Oro extra de los monstruos: al morir pueden soltar un montón de oro junto al botín. Cuanto más
 *   nivel tiene el monstruo (stats.level de su tipo), más probable y más oro.
 */
import { PICKUP_RANGE } from './Smithing.js';
import { MONSTER_BALANCE } from '../config/balance.js';

/** itemId de los montones de oro (no es un objeto de inventario: al recogerlo suma oro) */
export const GOLD_ITEM = 'GOLD';
/** Máximo de un montón (evita números absurdos) */
export const MAX_GOLD_DROP = 1_000_000;

export const isGoldDrop = (d) => d?.itemId === GOLD_ITEM;

/** Quita `amount` del oro del jugador y devuelve el montón a poner en su posición */
export function dropGold({ gold, amount, pos, map }) {
  const have = Math.max(0, Math.floor(Number(gold) || 0));
  const raw = Number(amount);
  if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1 || raw > MAX_GOLD_DROP) {
    return { ok: false, reason: 'bad_qty', gold: have };
  }
  if (raw > have) return { ok: false, reason: 'no_gold', gold: have, have, need: raw };
  if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) {
    return { ok: false, reason: 'no_position', gold: have };
  }
  return {
    ok: true,
    gold: have - raw,
    drop: { itemId: GOLD_ITEM, qty: raw, map: map ?? null, x: Number(pos.x), y: Number(pos.y) }
  };
}

/** Suma al oro del jugador un montón de oro si está en su mapa y a `range` casillas */
export function pickupGold({ gold, drop, pos, map, range = PICKUP_RANGE }) {
  const have = Math.max(0, Math.floor(Number(gold) || 0));
  if (!isGoldDrop(drop)) return { ok: false, reason: 'unknown', gold: have };
  if (String(drop.map ?? '') !== String(map ?? '') || !pos ||
      Math.max(Math.abs(drop.x - pos.x), Math.abs(drop.y - pos.y)) > range) {
    return { ok: false, reason: 'too_far', gold: have };
  }
  return { ok: true, gold: have + Math.max(0, Math.floor(Number(drop.qty) || 0)) };
}

/**
 * Probabilidad y rango de oro extra según el nivel del monstruo (los jefes: siempre y el doble).
 * Nivel 1: 17,5 % de 2-5 oro · nivel 10: 40 % de 20-50 · nivel 30+: 90 % · jefe nivel 40: 100 % de 160-400.
 */
export function bonusGoldTable(level, { boss = false } = {}) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const mult = boss ? 2 : 1;
  return {
    chance: boss ? 1 : Math.min(0.9, 0.15 + lv * 0.025),
    min: lv * 2 * mult,
    max: lv * 5 * mult
  };
}

/** Nivel y si es jefe: la tabla de balance (fuente de verdad) o, si no está, los stats del tipo */
export function monsterDifficulty(npcType) {
  const b = MONSTER_BALANCE[npcType?.npcTypeId];
  return { level: b?.level ?? npcType?.stats?.level ?? npcType?.level ?? 1, boss: !!(b?.boss || npcType?.boss) };
}

/**
 * Tira el oro extra de un tipo de monstruo. Devuelve 0 si no suelta.
 * @param {number|object} level nivel del monstruo, o su tipo (npcTypeId/stats)
 */
export function rollBonusGold(level, rng = Math.random) {
  const d = typeof level === 'object' && level ? monsterDifficulty(level) : { level, boss: false };
  const t = bonusGoldTable(d.level, { boss: d.boss });
  if (rng() >= t.chance) return 0;
  return t.min + Math.floor(rng() * (t.max - t.min + 1));
}
