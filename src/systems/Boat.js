/**
 * Barca: se construye con madera (BOAT_WOOD_COST) y permite navegar por el agua.
 * Mismo coste que js/systems/Boat.js del cliente web.
 */
export const BOAT_WOOD_COST = 10000;

/** Total de madera común (itemId WOOD) en un inventario [{ slot, itemId, quantity }] */
export function countWood(inventory) {
  return (inventory || []).reduce((n, it) => n + (it && it.itemId === 'WOOD' ? Number(it.quantity) || 0 : 0), 0);
}

/**
 * Quita `amount` de madera repartida en las pilas que haga falta.
 * @returns {{ ok: boolean, have: number, inventory: Array }}
 */
export function consumeWood(inventory, amount) {
  const have = countWood(inventory);
  if (have < amount) return { ok: false, have, inventory };
  let left = amount;
  const out = [];
  for (const it of inventory) {
    const item = it && typeof it.toObject === 'function' ? it.toObject() : { ...it };
    if (item.itemId === 'WOOD' && left > 0) {
      const take = Math.min(left, item.quantity);
      left -= take;
      item.quantity -= take;
      if (item.quantity <= 0) continue;
    }
    out.push(item);
  }
  return { ok: true, have, inventory: out };
}
