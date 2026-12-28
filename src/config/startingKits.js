/**
 * Objetos de inicio por clase (ids de js/systems/ItemTypes.js del web).
 * Fuente única para characterController (creación) y el simulador (systems/BalanceSim.js).
 *
 * Criterios (ajustados con `node src/scripts/simulateBalance.js`):
 *  - cada clase empieza con el arma de su estilo equipada (espada, arco o túnica de mago) y nunca
 *    con equipo de hierro: lo siguiente se compra con el oro de los primeros niveles;
 *  - arqueros con flechas para ~1 h de caza; lanzadores con pociones de maná;
 *  - pociones rojas para los primeros combates (los sanadores, menos: se curan con maná);
 *  - el trabajador conserva sus herramientas de recolección.
 *
 * equipment usa los slots del servidor (weapon, shield, helmet, armor).
 */
export const CLASS_STARTING_KITS = {
  guerrero: {
    equipment: { weapon: 'SWORD', shield: 'SHIELD' },
    items: { POTION_RED: 5 }
  },
  paladin: {
    equipment: { weapon: 'SWORD', shield: 'SHIELD' },
    items: { POTION_RED: 3, POTION_BLUE: 3 }
  },
  bandido: {
    equipment: { weapon: 'SWORD', helmet: 'HELMET_LEATHER' },
    items: { POTION_RED: 5 }
  },
  pirata: {
    equipment: { weapon: 'SWORD', helmet: 'HELMET_LEATHER' },
    items: { POTION_RED: 5, FISHING_ROD: 1 }
  },
  ladron: {
    equipment: { weapon: 'SWORD', helmet: 'HELMET_LEATHER' },
    items: { POTION_RED: 5 }
  },
  trabajador: {
    equipment: { weapon: 'AXE' },
    items: { PICKAXE: 1, FISHING_ROD: 1, POTION_RED: 5 }
  },
  clerigo: {
    equipment: { weapon: 'SWORD' },
    items: { POTION_RED: 3, POTION_BLUE: 3 }
  },
  asesino: {
    equipment: { weapon: 'BOW' },
    items: { ARROW: 150, POTION_RED: 5 }
  },
  cazador: {
    equipment: { weapon: 'BOW' },
    items: { ARROW: 150, POTION_RED: 5, AXE: 1 }
  },
  arquero: {
    equipment: { weapon: 'BOW' },
    items: { ARROW: 200, POTION_RED: 5 }
  },
  mago: {
    equipment: { armor: 'ROBE_MAGE', helmet: 'HOOD_MAGE' },
    items: { POTION_BLUE: 5, POTION_RED: 3 }
  },
  druida: {
    equipment: { armor: 'ROBE_MAGE' },
    items: { POTION_BLUE: 5, POTION_RED: 3 }
  },
  bardo: {
    equipment: { armor: 'ROBE_MAGE' },
    items: { POTION_BLUE: 5, POTION_RED: 3 }
  },
  // Frágiles: más pociones rojas para compensar la poca vida
  trampantojo: {
    equipment: { weapon: 'SWORD' },
    items: { POTION_RED: 8 }
  },
  pastor: {
    equipment: { armor: 'ROBE_MAGE' },
    items: { POTION_BLUE: 6, POTION_RED: 3 }
  }
};

/** Kit de una clase ya resuelta (clave en español); clase desconocida -> guerrero. */
export function startingKit(cls) {
  return CLASS_STARTING_KITS[cls] || CLASS_STARTING_KITS.guerrero;
}

/**
 * Inventario inicial en formato del modelo ({slot, itemId, quantity}): primero lo equipado,
 * luego los objetos del kit y por último los extra (GAME_CONFIG.inventory.initialItems).
 */
export function startingInventory(cls, extraItems = []) {
  const kit = startingKit(cls);
  const counts = new Map();
  const add = (itemId, quantity) => {
    if (!itemId || !(quantity > 0)) return;
    counts.set(itemId, (counts.get(itemId) || 0) + quantity);
  };
  for (const id of Object.values(kit.equipment)) add(id, 1);
  for (const [id, q] of Object.entries(kit.items)) add(id, q);
  for (const { itemId, quantity } of extraItems) add(itemId, quantity);
  return [...counts].map(([itemId, quantity], i) => ({ slot: i + 1, itemId, quantity }));
}

/** Equipamiento inicial en formato del modelo (slots sin objeto a null). */
export function startingEquipment(cls) {
  const { equipment } = startingKit(cls);
  return {
    weapon: equipment.weapon || null,
    shield: equipment.shield || null,
    helmet: equipment.helmet || null,
    armor: equipment.armor || null
  };
}
