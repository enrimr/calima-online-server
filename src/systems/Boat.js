/**
 * Barca: se construye con madera (BOAT_WOOD_COST) y permite navegar por el agua.
 * Mismo coste que js/systems/Boat.js del cliente web.
 */
export const BOAT_WOOD_COST = 10000;
/** Herramienta de construcción necesaria en el inventario y nivel mínimo de Carpintería (igual que el web) */
export const BOAT_TOOL = 'CARPENTER_SAW';
export const BOAT_MIN_CARPENTRY = 10;

/**
 * Comprueba herramienta y Carpintería antes de gastar madera.
 * @param {Array} inventory [{ itemId, quantity }]
 * @param {number} carpentry nivel de Carpintería
 * @returns {{ ok: true } | { ok: false, reason: 'no_tool'|'low_skill', have?: number, need?: number }}
 */
export function checkBoatRequirements(inventory, carpentry) {
  if (!(inventory || []).some(it => it && it.itemId === BOAT_TOOL)) return { ok: false, reason: 'no_tool' };
  const level = Math.max(0, Math.min(100, Number(carpentry) || 0));
  if (level < BOAT_MIN_CARPENTRY) return { ok: false, reason: 'low_skill', have: level, need: BOAT_MIN_CARPENTRY };
  return { ok: true };
}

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

/** Objeto «Barca» del inventario (mismo id que ItemTypes.js del web y game_data.json de Godot) */
export const BOAT_ITEM = 'BOAT';

/**
 * Embarcaciones construibles (mismos valores que VESSELS en js/systems/Boat.js del web).
 * navigation/attack/defense los aplica el cliente; aquí se valida la construcción.
 */
export const VESSELS = {
  BOAT: { name: 'Barca', wood: BOAT_WOOD_COST, carpentry: BOAT_MIN_CARPENTRY, navigation: 0, attack: 0, defense: 0 },
  CARAVEL: { name: 'Carabela', wood: 15000, carpentry: 20, navigation: 10, attack: 3, defense: 5 },
  NAO: { name: 'Nao', wood: 25000, carpentry: 30, navigation: 25, attack: 6, defense: 10 },
  PIRATE_SHIP: { name: 'Barco pirata', wood: 40000, carpentry: 40, navigation: 40, attack: 10, defense: 15, pirateOnly: true }
};
export const isVessel = id => Object.prototype.hasOwnProperty.call(VESSELS, id);
/** Navegantes = clase Pirata */
export const isSailorClass = cls => /^(pirata|pirate)$/i.test(String(cls || ''));

/**
 * Requisitos para construir una embarcación concreta.
 * @returns {{ ok: true } | { ok: false, reason: 'unknown'|'no_tool'|'not_sailor'|'low_skill', have?: number, need?: number }}
 */
export function checkVesselRequirements(vessel, inventory, carpentry, characterClass) {
  const v = isVessel(vessel) ? VESSELS[vessel] : null;
  if (!v) return { ok: false, reason: 'unknown' };
  if (!(inventory || []).some(it => it && it.itemId === BOAT_TOOL)) return { ok: false, reason: 'no_tool' };
  if (v.pirateOnly && !isSailorClass(characterClass)) return { ok: false, reason: 'not_sailor' };
  const level = Math.max(0, Math.min(100, Number(carpentry) || 0));
  if (level < v.carpentry) return { ok: false, reason: 'low_skill', have: level, need: v.carpentry };
  return { ok: true };
}
export const MAX_INVENTORY_SLOTS = 20;

const plain = it => (it && typeof it.toObject === 'function' ? it.toObject() : { ...it });

/** ¿Tiene alguna embarcación en el inventario? */
export const hasAnyVessel = inventory => (inventory || []).some(it => it && isVessel(it.itemId));

/**
 * Añade el objeto «Barca» (o la embarcación `itemId`) al inventario si no lo tiene (en el primer hueco libre).
 * @returns {{ added: boolean, inventory: Array }} inventory es una copia en objetos planos
 */
export function addBoatItem(inventory, itemId = BOAT_ITEM) {
  const out = (Array.isArray(inventory) ? inventory : []).filter(Boolean).map(plain);
  if (out.some(it => it.itemId === itemId)) return { added: false, inventory: out };
  const used = new Set(out.map(it => Number(it.slot)));
  let slot = 1;
  while (used.has(slot)) slot++;
  if (slot > MAX_INVENTORY_SLOTS) return { added: false, inventory: out };
  out.push({ slot, itemId, quantity: 1 });
  out.sort((a, b) => a.slot - b.slot);
  return { added: true, inventory: out };
}
