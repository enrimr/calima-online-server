/**
 * Reglas de hechizos del modo online (el servidor decide, el cliente solo propone).
 *
 *  - Hechizos conocidos: solo los guardados en character.spells. Los personajes nuevos empiezan
 *    sin ninguno: se aprenden comprando y usando su libro. El cliente no puede escribir la lista:
 *    solo se añade un hechizo si en el mismo update_stats desaparece del inventario su libro (SPELLBOOK_X).
 *  - Maná: se descuenta en el servidor (de forma atómica en la BD) al lanzar.
 *  - Enfriamiento por hechizo (con margen por latencia).
 *
 * Valores de js/systems/SpellTypes.js del web (maná y enfriamiento en ms).
 */
import { classSpells, ANIMAL_CARER_CLASS } from './AnimalCare.js';
import { canUseSpell } from '../config/classes.js';

export const SPELL_RULES = {
  MAGIC_ARROW: { mana: 10, cooldown: 2000 },
  FIREBALL:    { mana: 20, cooldown: 3000 },
  LIGHTNING:   { mana: 35, cooldown: 4000 },
  HEAL_WOUNDS: { mana: 15, cooldown: 3000 },
  PARALYZE:    { mana: 25, cooldown: 10000 },
  POISON:      { mana: 22, cooldown: 8000 },
  STRENGTHEN:  { mana: 18, cooldown: 15000 },
  ANTIDOTE:    { mana: 12, cooldown: 5000 },
  // Solo del Pastor (systems/AnimalCare.js)
  HEAL_ANIMAL:    { mana: 12, cooldown: 2500 },
  EMPOWER_ANIMAL: { mana: 40, cooldown: 20000 }
};

// Hechizos que antes se regalaban al crear personaje. Ya no se dan a los nuevos: solo se usan para
// conservárselos a los personajes antiguos que no los tenían guardados (ver legacySpellList)
export const STARTER_SPELLS = ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE'];
export const MAX_SPELLS = 10;

/**
 * Solo para personajes antiguos (sin spellsPurchaseOnly): la lista guardada con los hechizos que
 * antes se regalaban delante si faltan ([{spellId, slot}]), para que no pierdan ninguno.
 * Con `cls`, también los propios de la clase (el Pastor: Curar y Fortalecer Animal).
 */
export function withStarterSpells(spells, cls) {
  const list = (Array.isArray(spells) ? spells : []).filter(s => SPELL_RULES[idOf(s)]).map(s => idOf(s));
  const starters = [...STARTER_SPELLS, ...classSpells(cls)];
  const ids = [...starters.filter(id => !list.includes(id)), ...list].slice(0, MAX_SPELLS);
  return ids.map((spellId, i) => ({ spellId, slot: i + 1 }));
}
/**
 * Al entrar en partida: un personaje antiguo (sin spellsPurchaseOnly) guarda los hechizos que
 * antes se regalaban, para no perder ninguno, y pasa a aprenderlos solo comprando.
 * Los nuevos ya tienen spellsPurchaseOnly y no reciben nada. Devuelve true si ha cambiado.
 */
export function migrateLegacySpells(character) {
  if (!character || character.spellsPurchaseOnly) return false;
  character.spells = withStarterSpells(character.spells, character.class);
  character.spellsPurchaseOnly = true;
  return true;
}

// Se acepta el lanzamiento si ha pasado este porcentaje del enfriamiento (latencia)
export const COOLDOWN_SLACK = 0.8;

// Palabras mágicas (spell_words): como mucho una cada este intervalo por jugador (anti-spam)
export const SPELL_WORDS_INTERVAL_MS = 400;

/**
 * Valida un aviso de palabras mágicas. Solo se reenvía el id de un hechizo conocido del juego
 * (nunca texto libre); el cliente saca de él las palabras y el color.
 * @returns {{socketId, spellId}|null} mensaje a difundir al mapa o null si se descarta
 */
export function spellWordsMessage(player, socketId, data, now = Date.now()) {
  const spellId = data?.spellId;
  if (!player || typeof spellId !== 'string' || !Object.hasOwn(SPELL_RULES, spellId)) return null;
  if (now - (player.lastSpellWordsAt || 0) < SPELL_WORDS_INTERVAL_MS) return null;
  player.lastSpellWordsAt = now;
  return { socketId, spellId };
}

// Hechizos que solo puede aprender una clase (los del Pastor)
const isClassOnlySpell = id => classSpells(ANIMAL_CARER_CLASS).includes(id);

const BOOK_PREFIX = 'SPELLBOOK_';
export const spellBookFor = spellId => BOOK_PREFIX + spellId;

const idOf = s => String((s && typeof s === 'object' ? s.spellId : s) ?? '');

/** Ids de los hechizos guardados ([{spellId, slot}] o ['KEY']) */
export function storedSpellIds(spells) {
  return (Array.isArray(spells) ? spells : []).map(idOf).filter(id => SPELL_RULES[id]);
}

export function knowsSpell(spells, spellId) {
  if (!SPELL_RULES[spellId]) return false;
  return storedSpellIds(spells).includes(spellId);
}

const countOf = (inv, id) => (Array.isArray(inv) ? inv : [])
  .filter(it => it && it.itemId === id)
  .reduce((n, it) => n + Math.max(0, Number(it.quantity) || 0), 0);

/**
 * Hechizos a guardar tras un update_stats.
 * Se conservan los guardados; de los reportados solo se añaden aquellos cuyo libro se ha gastado
 * (había más en el inventario guardado que en el aceptado). Los de clase (Pastor) solo para su clase.
 * @returns {{ spells: [{spellId, slot}], learned: string[], rejected: string[], changed: boolean }}
 */
export function mergeReportedSpells({ stored, reported, inventoryBefore, inventoryAfter, cls }) {
  const ids = [...new Set(storedSpellIds(stored))];
  const learned = [], rejected = [];
  const booksUsed = {};
  for (const id of (Array.isArray(reported) ? reported : []).map(idOf)) {
    if (!SPELL_RULES[id] || ids.includes(id)) continue;
    if (ids.length >= MAX_SPELLS) { rejected.push(id); continue; }
    if (isClassOnlySpell(id) && !classSpells(cls).includes(id)) { rejected.push(id); continue; }
    // Bola de fuego y Rayo: solo clases mágicas (config/classes.js canUseMagic)
    if (cls && !canUseSpell(cls, id)) { rejected.push(id); continue; }
    const book = spellBookFor(id);
    const spent = countOf(inventoryBefore, book) - countOf(inventoryAfter, book) - (booksUsed[book] || 0);
    if (spent > 0) {
      booksUsed[book] = (booksUsed[book] || 0) + 1;
      ids.push(id);
      learned.push(id);
    } else {
      rejected.push(id);
    }
  }
  const before = storedSpellIds(stored);
  const changed = ids.length !== before.length || ids.some((id, i) => id !== before[i]) ||
    (Array.isArray(stored) && stored.length !== before.length);
  return { spells: ids.map((spellId, i) => ({ spellId, slot: i + 1 })), learned, rejected, changed };
}

/**
 * ¿Puede lanzar el hechizo ahora? (permitido a su clase, conocido y fuera de enfriamiento; el maná se mira en la BD)
 * @param {object} player jugador en memoria (guarda player.spellCasts[spellId] = ms)
 * @returns {{ ok: true, cost: number } | { ok: false, reason: string }}
 */
export function checkCast(player, spells, spellId, now = Date.now(), cls = player?.class) {
  const rule = SPELL_RULES[spellId];
  if (!rule) return { ok: false, reason: 'Hechizo desconocido' };
  if (cls && !canUseSpell(cls, spellId)) return { ok: false, reason: 'Tu clase no puede lanzar ese hechizo' };
  if (!knowsSpell(spells, spellId)) return { ok: false, reason: 'No conoces ese hechizo' };
  const last = player.spellCasts?.[spellId];
  if (last && now - last < rule.cooldown * COOLDOWN_SLACK) {
    return { ok: false, reason: 'El hechizo aún no está listo' };
  }
  return { ok: true, cost: rule.mana };
}

export function markCast(player, spellId, now = Date.now()) {
  if (!player.spellCasts) player.spellCasts = {};
  player.spellCasts[spellId] = now;
}

/**
 * Valida y cobra un hechizo: conocido, sin enfriamiento y con maná suficiente.
 * El maná se descuenta en la BD con una sola operación condicional (sin carreras).
 * @param {object} Character modelo mongoose
 * @returns {Promise<{ ok: true, mana: number } | { ok: false, reason: string, mana?: number }>}
 */
export async function chargeSpell(Character, player, spellId, now = Date.now()) {
  const doc = await Character.findById(player.characterId).select('spells stats.mana class').lean();
  if (!doc) return { ok: false, reason: 'Personaje no encontrado' };
  const check = checkCast(player, doc.spells, spellId, now, doc.class ?? player.class);
  if (!check.ok) return check;
  const updated = await Character.findOneAndUpdate(
    { _id: player.characterId, 'stats.mana': { $gte: check.cost } },
    { $inc: { 'stats.mana': -check.cost } },
    { new: true, projection: { 'stats.mana': 1 } }
  ).lean();
  if (!updated) return { ok: false, reason: 'No tienes suficiente maná', mana: doc.stats?.mana ?? 0 };
  markCast(player, spellId, now);
  return { ok: true, mana: updated.stats.mana };
}

/** Devuelve maná (si el hechizo no llegó a aplicarse por un motivo del servidor) */
export async function refundSpell(Character, player, spellId) {
  const rule = SPELL_RULES[spellId];
  if (!rule) return;
  await Character.updateOne({ _id: player.characterId }, [
    { $set: { 'stats.mana': { $min: ['$stats.maxMana', { $add: ['$stats.mana', rule.mana] }] } } }
  ]);
  if (player.spellCasts) delete player.spellCasts[spellId];
}
