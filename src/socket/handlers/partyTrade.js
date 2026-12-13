// ===== GRUPOS (party) Y COMERCIO ENTRE JUGADORES =====
// La lógica está en systems/PartySystem.js y systems/TradeSystem.js; aquí solo se conectan los mensajes.

export default function registerPartyTradeHandlers(socket, ctx) {
  const { partySystem, tradeSystem, connectedPlayers } = ctx;

  // Grupos
  const partyReply = (r, okMsg) => socket.emit('party_message', { message: r.ok ? okMsg : r.reason, error: !r.ok });
  socket.on('party_invite', (data) => {
    const r = partySystem.invite(socket.id, data?.username);
    if (r.ok) partyReply(r, `Invitación enviada a ${r.targetName}`); else partyReply(r);
  });
  socket.on('party_accept', () => { const r = partySystem.accept(socket.id); if (!r.ok) partyReply(r); });
  socket.on('party_decline', () => partySystem.decline(socket.id));
  socket.on('party_leave', () => { const r = partySystem.leave(socket.id); if (r.ok) partyReply(r, 'Has dejado el grupo'); else partyReply(r); });
  socket.on('party_kick', (data) => { const r = partySystem.kick(socket.id, data?.username); if (!r.ok) partyReply(r); });

  // Comercio
  const tradeFail = (r) => { if (r && !r.ok && r.reason) socket.emit('trade_error', { reason: r.reason }); };
  socket.on('trade_request', (data) => {
    let target = data?.targetSocketId;
    if (!target && data?.username) target = partySystem.findByName(data.username);
    const r = tradeSystem.request(socket.id, target);
    if (r.ok && r.pending) socket.emit('trade_pending', { targetUsername: connectedPlayers.get(target)?.username });
    tradeFail(r);
  });
  socket.on('trade_accept', () => tradeFail(tradeSystem.accept(socket.id)));
  socket.on('trade_decline', () => tradeSystem.decline(socket.id));
  socket.on('trade_offer', (data) => tradeFail(tradeSystem.setOffer(socket.id, data)));
  socket.on('trade_confirm', async () => tradeFail(await tradeSystem.confirm(socket.id)));
  socket.on('trade_cancel', () => tradeSystem.cancel(socket.id));
}
