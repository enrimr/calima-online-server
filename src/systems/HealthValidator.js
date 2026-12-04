/**
 * Validación de los stats que reporta cada cliente en update_stats.
 *
 * Reglas:
 *  - Nivel, experiencia, máximos (maxHp/maxMana/maxStamina) y atributos los decide SOLO el
 *    servidor (NPCManager.updatePlayerRewards → Character.addExperience). Lo que diga el cliente
 *    se ignora; así un cliente trucado no puede subirse de nivel ni la vida máxima.
 *  - Vida, maná y oro: bajar siempre se acepta (gastos y daño que solo conoce el cliente).
 *    Subir consume un "presupuesto" que se recarga con el tiempo (ver BUDGETS). Así un cliente
 *    legítimo puede curarse con pociones seguidas o vender objetos, pero uno trucado no puede
 *    ponerse la vida, el maná o el oro que quiera.
 *  - Un jugador muerto (fantasma) no puede revivir declarando vida: solo con player_resurrect.
 *
 * Los límites se pueden ajustar sin tocar código con variables de entorno (ver BUDGETS).
 */

const envNum = (name, def) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : def;
};

/**
 * Presupuesto de subida por recurso:
 *  refill/s = max(refillFraction * max, refillFlat)   capacidad = max(capFraction * max, capFlat)
 * Las partes fijas existen porque las pociones curan una cantidad fija (Roja 50 vida, Azul 30 maná):
 * con poca vida máxima un porcentaje se quedaría corto.
 */
const BUDGETS = {
  // Vida: 2 pociones rojas por segundo (100/s), ráfaga de 4 seguidas (200) o la vida máxima
  hp: {
    refillFraction: envNum('HEAL_REFILL_FRACTION', 0.1),
    refillFlat: envNum('HEAL_REFILL_FLAT', 100),
    capFraction: envNum('HEAL_CAP_FRACTION', 1),
    capFlat: envNum('HEAL_CAP_FLAT', 200)
  },
  // Maná: meditar recupera hasta ~7%/s; pociones azules de 30
  mana: {
    refillFraction: envNum('MANA_REFILL_FRACTION', 0.1),
    refillFlat: envNum('MANA_REFILL_FLAT', 60),
    capFraction: envNum('MANA_CAP_FRACTION', 1),
    capFlat: envNum('MANA_CAP_FLAT', 120)
  },
  // Oro que gana el cliente por su cuenta (vender, cofres, oro del suelo). El de los NPCs lo da el servidor.
  gold: {
    refillFraction: 0,
    refillFlat: envNum('GOLD_REFILL_PER_SEC', 10),
    capFraction: 0,
    capFlat: envNum('GOLD_BUDGET_MAX', 5000)
  }
};

// Compatibilidad con el nombre anterior
const HEAL_REFILL_PER_SEC = BUDGETS.hp.refillFraction;

/**
 * Valida un valor que solo puede subir con presupuesto.
 * @param {object} player   jugador en memoria (guarda el presupuesto en player.budgets[key])
 * @param {string} key      'hp' | 'mana' | 'gold'
 * @param {number} current  valor actual según el servidor
 * @param {*}      reported valor reportado por el cliente
 * @param {number} max      máximo permitido (Infinity si no hay)
 * @param {number} now      ms
 * @returns {number} valor aceptado
 */
function validateBudgeted(player, key, current, reported, max, now = Date.now()) {
  const cfg = BUDGETS[key];
  const cur = Math.min(max, Math.max(0, Math.floor(Number(current) || 0)));
  let value = Math.floor(Number(reported));
  if (!Number.isFinite(value)) return cur;
  value = Math.min(max, Math.max(0, value));

  const scale = Number.isFinite(max) ? max : 0;
  const cap = Math.max(cfg.capFraction * scale, cfg.capFlat);
  const refill = Math.max(cfg.refillFraction * scale, cfg.refillFlat);
  if (!player.budgets) player.budgets = {};
  const b = player.budgets[key] || (player.budgets[key] = { amount: cap, at: now });
  const amount = Math.min(cap, b.amount + (Math.max(0, now - b.at) / 1000) * refill);
  b.at = now;

  if (value <= cur) {
    b.amount = amount;
    return value;
  }
  const gain = Math.min(value - cur, Math.floor(amount));
  b.amount = amount - gain;
  return cur + gain;
}

/**
 * Vida reportada. Si el servidor ya considera muerto al jugador (vida 0 o fantasma), sigue en 0.
 */
function validateReportedHp(player, reported, maxHp, now = Date.now()) {
  const max = Math.max(1, Math.floor(Number(maxHp) || 1));
  if (isDead(player)) return 0;
  return validateBudgeted(player, 'hp', player.hp, reported, max, now);
}

function validateReportedMana(player, current, reported, maxMana, now = Date.now()) {
  const max = Math.max(0, Math.floor(Number(maxMana) || 0));
  return validateBudgeted(player, 'mana', current, reported, max, now);
}

function validateReportedGold(player, current, reported, now = Date.now()) {
  return validateBudgeted(player, 'gold', current, reported, Infinity, now);
}

function isDead(player) {
  return !!player && (player.isGhost === true || player.isAlive === false || !(Number(player.hp) > 0));
}

/** Stats que el cliente puede reportar (el resto lo decide el servidor) */
const CLIENT_STATS = ['hp', 'mana', 'stamina', 'gold'];

/**
 * Valida todo el bloque stats de update_stats.
 * @param {object} player jugador en memoria
 * @param {object} dbStats character.stats (valores autoritativos)
 * @param {object} reported data.stats del cliente
 * @returns {{ stats: object, corrected: boolean }} stats a guardar y si hay que corregir al cliente
 */
function validateReportedStats(player, dbStats, reported, now = Date.now()) {
  const stats = {};
  let corrected = false;
  const r = reported || {};

  // Lo que el cliente no puede decidir: si lo manda distinto, se le corrige
  for (const k of ['level', 'experience', 'maxHp', 'maxMana', 'maxStamina']) {
    if (k in r && r[k] != null && Number(r[k]) !== Number(dbStats[k])) corrected = true;
  }

  if ('hp' in r) {
    stats.hp = validateReportedHp(player, r.hp, dbStats.maxHp, now);
    if (Number(r.hp) !== stats.hp) corrected = true;
  }
  if ('mana' in r) {
    stats.mana = validateReportedMana(player, dbStats.mana, r.mana, dbStats.maxMana, now);
    if (Number(r.mana) !== stats.mana) corrected = true;
  }
  if ('stamina' in r) {
    const v = Math.floor(Number(r.stamina));
    if (Number.isFinite(v)) stats.stamina = Math.min(Number(dbStats.maxStamina) || 0, Math.max(0, v));
  }
  if ('gold' in r) {
    stats.gold = validateReportedGold(player, dbStats.gold, r.gold, now);
    if (Number(r.gold) !== stats.gold) corrected = true;
  }
  return { stats, corrected };
}

export {
  validateReportedHp, validateReportedMana, validateReportedGold, validateReportedStats,
  isDead, BUDGETS, CLIENT_STATS, HEAL_REFILL_PER_SEC
};
