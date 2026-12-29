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

/**
 * Datos del defensor para un golpe PvP, sacados de memoria (connectedPlayers), sin ir a la BD.
 * Nivel, vida, escudo y criminalidad se mantienen al día en memoria: se cargan al entrar
 * (session.js), el equipo y la criminalidad se actualizan en character_update, la subida de
 * nivel en NPCManager y la vida con cada golpe. Antes cada ataque releía al defensor de la BD.
 * @param {object} player entrada de connectedPlayers
 */
function plainEquipment(eq) {
  if (!eq || typeof eq !== 'object') return {};
  const obj = typeof eq.toObject === 'function' ? eq.toObject() : eq;
  const out = {};
  for (const [slot, id] of Object.entries(obj)) if (slot !== '_id') out[slot] = id ?? null;
  return out;
}

export function defenderFromMemory(player) {
  return {
    stats: {
      level: Number(player?.level) || 1,
      hp: Number(player?.hp) || 0,
      maxHp: Number(player?.maxHp) || 100
    },
    // Todo el equipo (lo usa applyArmor) y la clase (daño recibido según la clase)
    equipment: plainEquipment(player?.equipment),
    class: player?.class ?? null,
    criminalStatus: Number(player?.criminalStatus) || 0
  };
}
