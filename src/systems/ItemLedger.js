/**
 * ItemLedger.js
 * El inventario lo sigue reportando el cliente (update_stats y otros eventos), pero el servidor
 * ya no acepta objetos que aparecen de la nada. Cada unidad nueva del inventario tiene que
 * venir de una fuente que el servidor conoce:
 *
 *  1. Créditos del servidor: el botín que rueda el servidor al matar un monstruo (npc_loot_dropped).
 *  2. Fabricación: una receta conocida cuyos materiales han desaparecido en el mismo informe.
 *  3. Recolección (talar, minar, pescar, esquilar): materias primas, limitadas por ritmo
 *     (GATHER_CAPACITY unidades acumulables, GATHER_RATE por segundo).
 *  4. Tiendas: objetos que vende algún mercader, pagados con oro que el jugador ha gastado.
 *
 * Lo que no encaja en ninguna se descarta. Bajar cantidades (gastar, vender, tirar) siempre se acepta.
 * Lo que el servidor ya hace él mismo (herrería, comercio, banco, barcas) escribe el inventario
 * guardado directamente y no pasa por aquí.
 *
 * Datos sacados de la web: precios mínimos de js/entities/NPCTypes.js, recetas de
 * PROFESSIONS (menos Herrería, que valida Smithing.js) y CARPENTRY_RECIPES (menos barcas, build_boat).
 */

export const SHOP_PRICES = {
  POTION_RED: 20, POTION_BLUE: 15, POTION_GREEN: 12, ARROW: 1, CARPENTER_SAW: 150, SWORD: 250,
  SWORD_IRON: 900, SHIELD: 200, SHIELD_IRON: 1200, ARMOR_LEATHER: 400, ARMOR_PLATE: 2500,
  ARMOR_PLATE_GOLD: 8000, HELMET_LEATHER: 150, HELMET_FULL: 1000, HELMET_GOLD: 4000, BOW: 250,
  BOW_ELVEN: 1100, SPELLBOOK_MAGIC_ARROW: 300, SPELLBOOK_FIREBALL: 900, SPELLBOOK_HEAL_WOUNDS: 500,
  SPELLBOOK_PARALYZE: 1200, SPELLBOOK_STRENGTHEN: 700, SCROLL_LIGHTNING: 150, SCROLL_POISON: 100,
  SCIMITAR: 600, SHIELD_BRONZE: 650, TURBAN_DESERT: 300, ROBE_DESERT: 800, PICKAXE: 80,
  PICKAXE_IRON: 450, COAL: 6, IRON_ORE: 10, BOW_LONG_ELVEN: 2600, AXE: 60, AXE_IRON: 380,
  FISHING_ROD_GOOD: 300, CLOAK_ELVEN: 1500, CIRCLET_ELVEN: 900, ELVEN_WOOD: 30, OAK_WOOD: 5
};

const R = (result, materials, yieldQty = 1) => ({ result, materials, yield: yieldQty });
export const CRAFT_RECIPES = [
  // Carpintero / Carpintería
  R('ARROW', { WOOD: 1, FEATHER: 1 }), R('ARROW', { WOOD: 5 }, 5),
  R('BOW', { WOOD: 15, STRING: 2 }), R('BOW', { WOOD: 40 }),
  R('BOW_ELVEN', { ELVEN_WOOD: 20, STRING: 3 }), R('BOW_ELVEN', { ELVEN_WOOD: 30 }),
  R('FISHING_ROD', { WOOD: 20 }), R('SHIELD', { WOOD: 60 }), R('FISHING_ROD_GOOD', { OAK_WOOD: 30 }),
  // Sastre
  R('LEATHER', { PELT: 2 }), R('HELMET_LEATHER', { PELT: 3 }), R('ARMOR_LEATHER', { PELT: 6, WOOL: 2 }),
  R('ROBE_MAGE', { WOOL: 10 }), R('TURBAN_DESERT', { WOOL: 4, LEATHER: 1 }),
  R('ROBE_DESERT', { WOOL: 8, LEATHER: 3 }), R('HOOD_MAGE', { WOOL: 5, TROLL_HIDE: 1 }),
  R('CLOAK_ELVEN', { SPIDER_SILK: 6, LEATHER: 4 }),
  // Cocinero
  R('FISH_COOKED', { FISH: 1, WOOD: 1 }), R('FISH_BIG_COOKED', { FISH_BIG: 1, WOOD: 2 }),
  R('FISH_RARE_COOKED', { FISH_RARE: 1, WOOD: 3 }),
  // Alquimista
  R('POTION_RED', { FISH: 2 }), R('POTION_BLUE', { FANG: 2 }), R('POTION_GREEN', { FANG: 1, PELT: 1 })
];

/** Materias primas de ResourceGathering.js (web) */
export const GATHERABLE = new Set([
  'WOOD', 'OAK_WOOD', 'ELVEN_WOOD', 'IRON_ORE', 'COAL', 'GOLD_ORE', 'SILVER_ORE', 'WOOL',
  'FISH', 'FISH_BIG', 'FISH_RARE', 'FISH_GOLDEN'
]);
export const GATHER_CAPACITY = 300;
export const GATHER_RATE = 3; // unidades por segundo
export const MAX_SHOP_BUDGET = 1_000_000;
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

export function newLedger(now = Date.now()) {
  return { credits: {}, gatherTokens: GATHER_CAPACITY, gatherAt: now, shopBudget: 0 };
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

/** Oro gastado (bajada de oro aceptada): sirve para justificar compras en tiendas */
export function addShopBudget(ledger, gold) {
  const g = Math.max(0, Math.floor(Number(gold) || 0));
  if (g) ledger.shopBudget = Math.min(MAX_SHOP_BUDGET, ledger.shopBudget + g);
}

function refillGather(ledger, now) {
  const dt = Math.max(0, (now - (ledger.gatherAt || now)) / 1000);
  ledger.gatherTokens = Math.min(GATHER_CAPACITY, (ledger.gatherTokens || 0) + dt * GATHER_RATE);
  ledger.gatherAt = now;
}

/**
 * Compara lo guardado con lo que reporta el cliente y quita las ganancias que no se pueden justificar.
 * Modifica `ledger` (gasta créditos, recolección y presupuesto de tienda).
 * `reportedEquipment` (opcional): se quitan las ranuras con objetos que no están en el inventario.
 * @returns {{ inventory: Array, equipment: Object, rejected: Object<string, number> }}
 */
export function reconcileInventory({ stored, reported, reportedEquipment, ledger, now = Date.now() }) {
  refillGather(ledger, now);
  const before = holdings(stored);
  const after = holdings(reported);
  const pool = {}; // materiales que han desaparecido (gastados al fabricar)
  const gains = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const d = (after[id] || 0) - (before[id] || 0);
    if (d < 0) pool[id] = -d;
    else if (d > 0) gains[id] = d;
  }

  const takeMaterial = (id, n, dry) => {
    const fromPool = Math.min(n, pool[id] || 0);
    const rest = n - fromPool;
    if (rest > 0 && !(GATHERABLE.has(id) && ledger.gatherTokens >= rest)) return false;
    if (!dry) { pool[id] = (pool[id] || 0) - fromPool; if (rest > 0) ledger.gatherTokens -= rest; }
    return true;
  };

  const rejected = {};
  // Primero lo que no se fabrica, para que sus materiales no se los quede otra receta
  const order = Object.keys(gains).sort((a, b) =>
    Number(CRAFT_RECIPES.some(r => r.result === a)) - Number(CRAFT_RECIPES.some(r => r.result === b)));
  for (const id of order) {
    let n = gains[id];
    // 1. Créditos del servidor
    const c = Math.min(n, ledger.credits[id] || 0);
    if (c) { n -= c; ledger.credits[id] -= c; if (!ledger.credits[id]) delete ledger.credits[id]; }
    // 2. Fabricación
    for (const r of CRAFT_RECIPES) {
      if (r.result !== id) continue;
      let guard = 0;
      while (n > 0 && guard++ < 10_000) {
        const mats = Object.entries(r.materials);
        if (!mats.every(([m, q]) => takeMaterial(m, q, true))) break;
        for (const [m, q] of mats) takeMaterial(m, q, false);
        n -= Math.min(n, r.yield);
      }
    }
    // 3. Recolección
    if (n > 0 && GATHERABLE.has(id)) {
      const g = Math.min(n, Math.floor(ledger.gatherTokens));
      n -= g; ledger.gatherTokens -= g;
    }
    // 4. Tiendas
    if (n > 0 && SHOP_PRICES[id]) {
      const k = Math.min(n, Math.floor(ledger.shopBudget / SHOP_PRICES[id]));
      n -= k; ledger.shopBudget -= k * SHOP_PRICES[id];
    }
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
