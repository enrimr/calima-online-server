/**
 * Flechas del modo online.
 *
 * El cliente gasta la flecha en su inventario y la reporta en update_stats; el servidor
 * no se fía: cada disparo con arco exige una flecha disponible y la anota como pendiente.
 *  - Disponibles = flechas del inventario guardado − disparos pendientes.
 *  - Cuando el cliente reporta menos flechas, esas bajadas saldan los pendientes.
 *  - Los pendientes que el cliente no reporta en AMMO_GRACE_MS se quitan a la fuerza del
 *    inventario (y al desconectar), así no se puede disparar sin gastar flechas.
 */
export const ARROW_ID = 'ARROW';
export const AMMO_GRACE_MS = 15000;

export const arrowCount = inv => (Array.isArray(inv) ? inv : [])
  .filter(it => it && it.itemId === ARROW_ID)
  .reduce((n, it) => n + Math.max(0, Number(it.quantity) || 0), 0);

const pendingOf = player => player.arrowShots || (player.arrowShots = []);

export function availableArrows(player, inventory) {
  return Math.max(0, arrowCount(inventory) - pendingOf(player).length);
}

/** Intenta gastar una flecha para un disparo. @returns {boolean} */
export function useArrow(player, inventory, now = Date.now()) {
  if (availableArrows(player, inventory) < 1) return false;
  pendingOf(player).push(now);
  return true;
}

/**
 * Concilia un reporte de inventario.
 * @param {object} player
 * @param {Array} before  inventario guardado antes del reporte
 * @param {Array} after   inventario aceptado (se modifica si hay que quitar flechas)
 * @returns {{ inventory: Array, forced: number }} forced = flechas quitadas a la fuerza
 */
export function settleArrows(player, before, after, now = Date.now()) {
  const pending = pendingOf(player);
  const reportedUse = Math.max(0, arrowCount(before) - arrowCount(after));
  pending.splice(0, Math.min(reportedUse, pending.length));
  let forced = 0;
  while (pending.length && now - pending[0] >= AMMO_GRACE_MS) { pending.shift(); forced++; }
  return { inventory: forced ? removeArrows(after, forced) : after, forced };
}

/** Quita n flechas del inventario (desde la última pila) */
export function removeArrows(inventory, n) {
  let left = n;
  const inv = (Array.isArray(inventory) ? inventory : []).map(it => ({ ...it }));
  for (let i = inv.length - 1; i >= 0 && left > 0; i--) {
    if (inv[i].itemId !== ARROW_ID) continue;
    const t = Math.min(left, Math.max(0, Number(inv[i].quantity) || 0));
    inv[i].quantity -= t;
    left -= t;
  }
  return inv.filter(it => !(it.itemId === ARROW_ID && !(it.quantity > 0)));
}

/** Pendientes sin saldar (al desconectar): se vacían y se devuelven */
export function takePendingArrows(player) {
  const n = pendingOf(player).length;
  player.arrowShots = [];
  return n;
}
