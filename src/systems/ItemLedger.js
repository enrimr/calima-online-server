/**
 * ItemLedger.js
 * El inventario lo sigue reportando el cliente (update_stats y otros eventos), pero el servidor
 * no acepta objetos que aparecen de la nada: cada unidad nueva tiene que ser un crédito del servidor,
 * es decir, algo que el servidor ha dado él mismo y que el cliente aún no le ha confirmado
 * (p. ej. el botín que rueda al matar un monstruo, npc_loot_dropped).
 *
 * Compras, recolección y fabricación ya no se justifican aquí: las hace el servidor
 * (shop_buy, gather_attempt, craft_item y smith_craft; ver Economy.js y Smithing.js) y escribe el
 * inventario guardado directamente, igual que comercio, banco y barcas.
 * Bajar cantidades (gastar, vender, tirar) siempre se acepta.
 */

export const MAX_CREDITS_PER_ITEM = 10_000;
const plain = it => (it && typeof it.toObject === 'function' ? it.toObject() : { ...it });
const qtyOf = it => Math.max(0, Math.floor(Number(it?.quantity) || 0));

/** itemId -> unidades del inventario (en la web lo equipado sigue en el inventario) */
export function holdings(inventory) {
  const h = {};
  for (const it of inventory || []) {
    if (!it || !it.itemId) continue;
    h[it.itemId] = (h[it.itemId] || 0) + qtyOf(it);
  }
  return h;
}

export function newLedger() {
  return { credits: {} };
}

/** El servidor ha dado estos objetos al jugador (p. ej. botín): [{ itemId, amount|quantity }] */
export function grantCredits(ledger, items) {
  for (const it of items || []) {
    const id = it?.itemId;
    const n = Math.max(0, Math.floor(Number(it?.amount ?? it?.quantity) || 0));
    if (!id || !n) continue;
    ledger.credits[id] = Math.min(MAX_CREDITS_PER_ITEM, (ledger.credits[id] || 0) + n);
  }
}

/**
 * Compara lo guardado con lo que reporta el cliente y quita las ganancias que no se pueden justificar.
 * Modifica `ledger` (gasta los créditos usados).
 * `reportedEquipment` (opcional): se quitan las ranuras con objetos que no están en el inventario.
 * @returns {{ inventory: Array, equipment: Object, rejected: Object<string, number> }}
 */
export function reconcileInventory({ stored, reported, reportedEquipment, ledger }) {
  const before = holdings(stored);
  const after = holdings(reported);
  const rejected = {};
  for (const id of Object.keys(after)) {
    let n = (after[id] || 0) - (before[id] || 0);
    if (n <= 0) continue;
    const c = Math.min(n, ledger.credits[id] || 0);
    if (c) { n -= c; ledger.credits[id] -= c; if (!ledger.credits[id]) delete ledger.credits[id]; }
    if (n > 0) rejected[id] = n;
  }

  let inventory = (Array.isArray(reported) ? reported : []).filter(Boolean).map(plain);
  const equipment = { ...(reportedEquipment || {}) };
  for (const [id, total] of Object.entries(rejected)) {
    let extra = total;
    for (let i = inventory.length - 1; i >= 0 && extra > 0; i--) {
      if (inventory[i].itemId !== id) continue;
      const t = Math.min(extra, qtyOf(inventory[i]));
      inventory[i].quantity = qtyOf(inventory[i]) - t;
      extra -= t;
    }
    inventory = inventory.filter(it => !(it.itemId === id && !(it.quantity > 0)));
  }
  // Solo se puede llevar equipado lo que está en el inventario
  for (const slot of Object.keys(equipment)) {
    const id = equipment[slot];
    if (id && !inventory.some(it => it.itemId === id)) equipment[slot] = null;
  }
  return { inventory, equipment, rejected };
}
