/**
 * Expulsa en el momento todas las sesiones de juego abiertas de una cuenta
 * (navegadores por Socket.io y clientes Godot por el WebSocket puro).
 * Se usa al banear: sin esto, el baneado seguía jugando hasta reconectar.
 */

/** Mensaje de expulsión por ban (mismo texto que el login) */
export function banKickPayload(user) {
  const reason = user?.banReason || 'Sin especificar';
  const message = user?.bannedUntil
    ? `Tu cuenta ha sido baneada hasta ${new Date(user.bannedUntil).toLocaleString()}. Razón: ${reason}`
    : `Tu cuenta ha sido baneada permanentemente. Razón: ${reason}`;
  return { message, reason: 'banned' };
}

/**
 * @param {object} deps
 * @param {object} deps.io        servidor Socket.io
 * @param {object} [deps.wsBridge] PureWebSocketBridge (clientes Godot)
 * @param {string} userId
 * @param {{message:string, reason:string}} payload evento 'force_disconnect' que reciben los clientes
 * @returns {number} sesiones expulsadas
 */
export function kickUserSessions({ io, wsBridge }, userId, payload) {
  const uid = String(userId);
  let kicked = 0;

  for (const socket of io?.sockets?.sockets?.values?.() || []) {
    if (socket.userId != null && String(socket.userId) === uid) {
      socket.emit('force_disconnect', payload);
      // disconnect(true) vacía el buffer antes de cerrar: el aviso llega al cliente
      socket.disconnect(true);
      kicked++;
    }
  }

  if (wsBridge?.disconnectUser) kicked += wsBridge.disconnectUser(uid, 'force_disconnect', payload);

  return kicked;
}
