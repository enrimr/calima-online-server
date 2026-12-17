/**
 * Envío de `player_moved` por cercanía (área de interés).
 *
 * Cada paso se manda solo a los jugadores del mismo mapa que están a `radius` casillas o menos.
 * Los que están más lejos reciben la posición como mucho cada `farIntervalMs` (y siempre la última,
 * con un envío diferido), así el minimapa y la lista de jugadores no se quedan con posiciones viejas.
 */
export function createMoveBroadcaster({ io, connectedPlayers, radius = 18, farIntervalMs = 2000, now = () => Date.now() }) {
  function sendToMap(socketId, player) {
    player._farSentAt = now();
    if (player._farTimer) { clearTimeout(player._farTimer); player._farTimer = null; }
    io.to(player.map).except(socketId).emit('player_moved', { socketId, position: player.position });
  }

  /** @param {string} socketId  @param {object} player  @param {{force?: boolean}} [opts] */
  function broadcast(socketId, player, { force = false } = {}) {
    const elapsed = now() - (player._farSentAt || 0);
    if (force || elapsed >= farIntervalMs) return sendToMap(socketId, player);

    const { x, y } = player.position;
    const near = [];
    for (const [sid, p] of connectedPlayers) {
      if (sid === socketId || p.map !== player.map || !p.position) continue;
      if (Math.abs(p.position.x - x) <= radius && Math.abs(p.position.y - y) <= radius) near.push(sid);
    }
    if (near.length) io.to(near).emit('player_moved', { socketId, position: player.position });

    // Los lejanos reciben la última posición aunque el jugador se pare
    if (!player._farTimer) {
      player._farTimer = setTimeout(() => {
        player._farTimer = null;
        if (connectedPlayers.get(socketId) === player) sendToMap(socketId, player);
      }, farIntervalMs - elapsed);
      player._farTimer.unref?.();
    }
  }

  function forget(player) {
    if (player?._farTimer) { clearTimeout(player._farTimer); player._farTimer = null; }
  }

  return { broadcast, forget };
}
