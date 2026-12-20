/**
 * Recargar la página / volver a entrar con el mismo personaje.
 *
 * Al recargar, el socket nuevo hace join_game antes (o mientras) el viejo se desconecta. Antes las dos
 * sesiones convivían en connectedPlayers: la vieja seguía siendo objetivo de bichos, guardias y veneno,
 * el chequeo de muertes la mataba (vida 0 → processDeath guardaba al personaje muerto y sin objetos en la
 * BD, que es la misma para las dos) y su desconexión tardía pisaba la posición, ponía isOnline=false y
 * borraba el characterSockets / la mascota de la sesión nueva. Resultado: al recargar entrabas muerto.
 *
 * Ahora la sesión nueva expulsa a las anteriores del mismo personaje: salen de connectedPlayers al momento,
 * quedan marcadas `evicted` (nada de lo que tengan en cola guarda en la BD) y su socket se cierra.
 */

/**
 * Saca de `players` las sesiones de `characterId` que no sean `newSid`.
 * `beforeRemove(sid, player)` se llama aún con la sesión en `players` (p. ej. guardar su hueco del grupo).
 * @returns {Array<[string, object]>} [socketId, player] expulsados (marcados evicted)
 */
export function evictStaleSessions(players, characterId, newSid, beforeRemove = null) {
  const id = String(characterId);
  const out = [];
  for (const [sid, p] of players) {
    if (sid === newSid || !p || p.isBot || String(p.characterId) !== id) continue;
    p.evicted = true;
    if (beforeRemove) beforeRemove(sid, p);
    players.delete(sid);
    out.push([sid, p]);
  }
  return out;
}

/** ¿Es `sid` la sesión vigente del personaje? (si no, no debe tocar su estado compartido) */
export function isCurrentSession(characterSockets, characterId, sid) {
  const cur = characterSockets.get(String(characterId));
  return cur === undefined || cur === sid;
}
