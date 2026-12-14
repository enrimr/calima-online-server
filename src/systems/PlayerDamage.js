/**
 * Daño a un jugador en la BD sin carreras.
 *
 * Antes cada golpe hacía leer → restar → save(): si llegaban dos golpes a la vez, los dos leían
 * la misma vida y el último save() pisaba al primero (se perdía su daño). Ahora la resta es una
 * sola operación atómica ($inc condicional): cada golpe se suma al anterior y solo uno puede matar.
 */

/**
 * @param {object} Character modelo mongoose
 * @param {string} characterId
 * @param {number} damage
 * @returns {Promise<{ ok: true, hp: number, died: boolean } | { ok: false, reason: 'dead' }>}
 */
export async function applyPlayerDamage(Character, characterId, damage) {
  const dmg = Math.max(0, Math.floor(Number(damage) || 0));
  const updated = await Character.findOneAndUpdate(
    { _id: characterId, 'stats.hp': { $gt: 0 } },
    { $inc: { 'stats.hp': -dmg } },
    { new: true, projection: { 'stats.hp': 1 } }
  ).lean();
  if (!updated) return { ok: false, reason: 'dead' }; // ya estaba muerto (otro golpe le ganó)
  const hp = updated.stats.hp;
  if (hp > 0) return { ok: true, hp, died: false };
  // Este golpe lo ha dejado a 0 o menos (solo uno puede: el filtro exige vida > 0 antes)
  await Character.updateOne(
    { _id: characterId, 'stats.hp': { $lte: 0 } },
    { $set: { 'stats.hp': 0, 'state.isAlive': false } }
  );
  return { ok: true, hp: 0, died: true };
}

// Campos del defensor que usa el combate PvP (solo lectura: no hace falta el documento entero)
export const DEFENDER_FIELDS = 'stats.level stats.hp stats.maxHp equipment.shield criminalStatus';

/**
 * Carga atacante y defensor de un golpe PvP en paralelo (antes eran dos lecturas en serie).
 * El atacante es documento completo (se cobra maná/flechas y se guarda la criminalidad);
 * el defensor, solo los campos necesarios y sin hidratar.
 * @returns {Promise<[object|null, object|null]>}
 */
export function loadCombatants(Character, attackerId, defenderId) {
  return Promise.all([
    Character.findById(attackerId),
    Character.findById(defenderId).select(DEFENDER_FIELDS).lean()
  ]);
}
