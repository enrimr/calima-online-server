// ===== BANCO (banquero en cada ciudad) =====
import { applyBankOp } from '../../systems/TradeSystem.js';

const bankItems = (c) => ({ items: (c.bank?.items || []).map(i => ({ itemId: i.itemId, quantity: i.quantity })), gold: c.bank?.gold || 0 });

export default function registerBankHandlers(socket, ctx) {
  const { mapManager, tradeSystem, syncInventory, characterAction } = ctx;
  const bankError = (reason) => socket.emit('bank_error', { reason });
  const inCity = (player) => mapManager.isSafeZone(player.map) || (bankError('Solo hay banqueros en las ciudades'), false);

  // Solo lectura: no hace falta esperar en la cola del socket
  socket.on('bank_open', characterAction('bank_open', ({ character }) => {
    socket.emit('bank_state', bankItems(character));
  }, { before: inCity, queue: false }));

  socket.on('bank_op', characterAction('bank_op', ({ character: c, data }) => {
    const r = applyBankOp(c, data);
    if (!r.ok) return bankError(r.reason);
    c.inventory = r.inventory;
    c.bank = r.bank;
    c.stats.gold = r.gold;
    return () => {
      syncInventory(socket.id, c);
      socket.emit('bank_state', r.bank);
    };
  }, {
    before: (player) => {
      if (!inCity(player)) return false;
      if (player.isGhost) return bankError('Los fantasmas no pueden usar el banco'), false;
      if (tradeSystem.trades.has(socket.id)) return bankError('Termina el comercio antes de usar el banco'), false;
    },
    onError: () => bankError('Error del servidor')
  }));
}
