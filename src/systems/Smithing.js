/**
 * Herrería validada por el servidor (como en AO: solo junto a la fragua y el yunque de un herrero).
 *
 * El cliente pide `smith_craft` y el servidor comprueba, con su posición y los NPCs de su mapa:
 *  - que hay un herrero a FORGE_RANGE casillas o menos,
 *  - el nivel de Herrería, los materiales y el sitio en la mochila.
 * Gasta los materiales y añade el resultado al inventario guardado.
 *
 * Los lingotes solo se obtienen fundiendo aquí (o por comercio/banco, que también son del servidor), así que
 * `clampSmeltedItems` impide que un `update_stats` del cliente se los invente.
 *
 * Mismas recetas que PROFESSIONS.BLACKSMITH.craftingRecipes en js/systems/Skills.js del web.
 */
import { MAX_INVENTORY_SLOTS } from './Boat.js';

export const FORGE_RANGE = 4;

export const SMITH_RECIPES = [
  { result: 'IRON_INGOT', materials: [{ itemId: 'IRON_ORE', quantity: 3 }], minLevel: 1, exp: 10 },
  { result: 'PICKAXE_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 2 }], minLevel: 5, exp: 30 },
  { result: 'AXE_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 2 }], minLevel: 5, exp: 30 },
  { result: 'SWORD', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 1 }], minLevel: 10, exp: 50 },
  { result: 'SHIELD_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 5 }, { itemId: 'WOOD', quantity: 3 }], minLevel: 15, exp: 60 },
  { result: 'SILVER_INGOT', materials: [{ itemId: 'SILVER_ORE', quantity: 2 }, { itemId: 'COAL', quantity: 1 }], minLevel: 20, exp: 25 },
  { result: 'SWORD_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 6 }, { itemId: 'COAL', quantity: 2 }], minLevel: 25, exp: 100 },
  { result: 'HELMET_FULL', materials: [{ itemId: 'IRON_INGOT', quantity: 6 }], minLevel: 30, exp: 110 },
  { result: 'SCIMITAR', materials: [{ itemId: 'IRON_INGOT', quantity: 5 }, { itemId: 'SILVER_INGOT', quantity: 3 }], minLevel: 35, exp: 130 },
  { result: 'GOLD_INGOT', materials: [{ itemId: 'GOLD_ORE', quantity: 2 }, { itemId: 'COAL', quantity: 1 }], minLevel: 40, exp: 40 },
  { result: 'ARMOR_PLATE', materials: [{ itemId: 'IRON_INGOT', quantity: 12 }, { itemId: 'COAL', quantity: 3 }], minLevel: 45, exp: 180 },
  { result: 'HELMET_GOLD', materials: [{ itemId: 'IRON_INGOT', quantity: 4 }, { itemId: 'GOLD_INGOT', quantity: 4 }], minLevel: 55, exp: 220 },
  { result: 'ARMOR_PLATE_GOLD', materials: [{ itemId: 'IRON_INGOT', quantity: 8 }, { itemId: 'GOLD_INGOT', quantity: 8 }], minLevel: 70, exp: 300 }
];

/** Objetos que solo salen de la fundición (no los venden tiendas ni los sueltan monstruos) */
export const SMELTED_ITEMS = ['IRON_INGOT', 'SILVER_INGOT', 'GOLD_INGOT'];

/** Máximo de unidades por petición (el cliente fabrica en lote con «×N») */
export const MAX_CRAFT_QTY = 100;

/** NPCs que tienen fragua y yunque: herreros y armeros */
export const isForgeNPC = npc => !!npc && /^(blacksmith|armorer)/.test(String(npc.type || ''));

/** Herrero a FORGE_RANGE casillas (distancia de Chebyshev) de la posición, o null */
export function findForge(npcs, pos, range = FORGE_RANGE) {
  if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) return null;
  let best = null;
  let bestDist = Infinity;
  for (const npc of npcs || []) {
    if (!isForgeNPC(npc)) continue;
    const d = Math.max(Math.abs(npc.x - pos.x), Math.abs(npc.y - pos.y));
    if (d <= range && d < bestDist) { best = npc; bestDist = d; }
  }
  return best;
}

const plain = it => (it && typeof it.toObject === 'function' ? it.toObject() : { ...it });

export function countItem(inventory, itemId) {
  return (inventory || []).reduce((n, it) => n + (it && it.itemId === itemId ? Number(it.quantity) || 0 : 0), 0);
}

function take(inv, itemId, amount) {
  let left = amount;
  for (const it of inv) {
    if (left <= 0) break;
    if (it.itemId !== itemId) continue;
    const t = Math.min(left, it.quantity);
    it.quantity -= t;
    left -= t;
  }
  return inv.filter(it => !(it.itemId === itemId && it.quantity <= 0));
}

/** Añade 1 unidad: apila con un montón igual sin rareza o usa el primer hueco libre */
export function addOne(inv, itemId) {
  const stack = inv.find(it => it.itemId === itemId && !it.rarity && !(it.affixes && it.affixes.length));
  if (stack) { stack.quantity += 1; return true; }
  const used = new Set(inv.map(it => Number(it.slot)));
  let slot = 1;
  while (used.has(slot)) slot++;
  if (slot > MAX_INVENTORY_SLOTS) return false;
  inv.push({ slot, itemId, quantity: 1 });
  return true;
}

/**
 * Fabrica en el servidor.
 * @param {{ result: string, qty?: number, inventory: Array, skill: number, pos: {x,y}, npcs: Array }} p
 * @returns {{ ok: boolean, reason?: 'unknown'|'no_forge'|'low_skill'|'no_materials'|'full', made?: number, inventory: Array, have?: number, need?: number }}
 */
export function smithCraft({ result, qty = 1, inventory, skill, pos, npcs }) {
  let inv = (Array.isArray(inventory) ? inventory : []).filter(Boolean).map(plain);
  const recipe = SMITH_RECIPES.find(r => r.result === result);
  if (!recipe) return { ok: false, reason: 'unknown', inventory: inv };
  if (!findForge(npcs, pos)) return { ok: false, reason: 'no_forge', inventory: inv };
  const level = Math.max(1, Math.min(100, Number(skill) || 0));
  if (level < recipe.minLevel) return { ok: false, reason: 'low_skill', have: level, need: recipe.minLevel, inventory: inv };
  const can = () => recipe.materials.every(m => countItem(inv, m.itemId) >= m.quantity);
  if (!can()) return { ok: false, reason: 'no_materials', inventory: inv };
  const want = Math.max(1, Math.min(MAX_CRAFT_QTY, Math.floor(Number(qty) || 1)));
  let made = 0;
  while (made < want && can()) {
    const before = inv.map(it => ({ ...it }));
    for (const m of recipe.materials) inv = take(inv, m.itemId, m.quantity);
    if (!addOne(inv, recipe.result)) { inv = before; break; }
    made++;
  }
  if (made === 0) return { ok: false, reason: 'full', inventory: inv };
  inv.sort((a, b) => a.slot - b.slot);
  return { ok: true, made, inventory: inv };
}

/**
 * El inventario que reporta el cliente no puede tener más lingotes de los que el servidor sabe que tiene
 * (gastar o tirar sí). Recorta los sobrantes empezando por los últimos huecos.
 * @returns {{ inventory: Array, clamped: string[] }}
 */
export function clampSmeltedItems(stored, reported) {
  let out = (Array.isArray(reported) ? reported : []).filter(Boolean).map(plain);
  const clamped = [];
  for (const id of SMELTED_ITEMS) {
    const allowed = countItem(stored, id);
    let extra = countItem(out, id) - allowed;
    if (extra <= 0) continue;
    clamped.push(id);
    for (let i = out.length - 1; i >= 0 && extra > 0; i--) {
      if (out[i].itemId !== id) continue;
      const t = Math.min(extra, Number(out[i].quantity) || 0);
      out[i].quantity -= t;
      extra -= t;
    }
    out = out.filter(it => !(it.itemId === id && !(it.quantity > 0)));
  }
  return { inventory: out, clamped };
}

// ==================== NIVEL DE HERRERÍA (lo sube el servidor) ====================

/** Exp para pasar del nivel L al L+1 (misma fórmula que calculateSkillExpRequired del web) */
export const smithExpRequired = level => Math.floor(level * 50 * (1 + level / 100));

/**
 * Suma la exp de `made` unidades de la receta al nivel y exp guardados (ninguna clase modifica la Herrería).
 * @returns {{ level: number, exp: number, levelsGained: number }}
 */
export function gainSmithingExp({ level, exp, recipe, made }) {
  const r = SMITH_RECIPES.find(x => x.result === recipe);
  let lvl = Math.max(1, Math.min(100, Math.floor(Number(level) || 0)));
  let xp = Math.max(0, Math.floor(Number(exp) || 0));
  const start = lvl;
  if (!r) return { level: lvl, exp: xp, levelsGained: 0 };
  for (let i = 0; i < Math.max(0, Math.floor(Number(made) || 0)); i++) {
    xp += r.exp;
    if (xp >= smithExpRequired(lvl)) {
      if (lvl < 100) lvl += 1;
      xp = 0;
    }
  }
  return { level: lvl, exp: xp, levelsGained: lvl - start };
}

// ==================== OBJETOS EN EL SUELO (empezó con los lingotes) ====================
// El suelo solo existe en el navegador, así que el servidor apunta los lingotes que tira cada jugador
// (dónde y cuántos) para devolvérselos cuando los recoge. Duran lo que la sesión.

export const PICKUP_RANGE = 1;
export const MAX_GROUND_DROPS = 50;

/** Quita `qty` lingotes del inventario guardado y devuelve el montón para apuntarlo en el suelo */
export function dropSmelted({ inventory, itemId, qty, pos, map }) {
  let inv = (Array.isArray(inventory) ? inventory : []).filter(Boolean).map(plain);
  // Vale cualquier objeto: así lo que se tira se puede volver a recoger sin que ItemLedger lo descarte
  if (!itemId || typeof itemId !== 'string') return { ok: false, reason: 'bad_item', inventory: inv };
  const n = Math.floor(Number(qty) || 0);
  if (n < 1) return { ok: false, reason: 'bad_qty', inventory: inv };
  if (countItem(inv, itemId) < n) return { ok: false, reason: 'no_items', inventory: inv };
  if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) return { ok: false, reason: 'no_position', inventory: inv };
  inv = take(inv, itemId, n);
  return { ok: true, inventory: inv, drop: { itemId, qty: n, map: map ?? null, x: Number(pos.x), y: Number(pos.y) } };
}

/** Devuelve al inventario un montón apuntado si el jugador está en su mapa y a PICKUP_RANGE casillas */
export function pickupSmelted({ inventory, drop, pos, map }) {
  const inv = (Array.isArray(inventory) ? inventory : []).filter(Boolean).map(plain);
  if (!drop) return { ok: false, reason: 'unknown', inventory: inv };
  if (String(drop.map ?? '') !== String(map ?? '') || !pos ||
      Math.max(Math.abs(drop.x - pos.x), Math.abs(drop.y - pos.y)) > PICKUP_RANGE) {
    return { ok: false, reason: 'too_far', inventory: inv };
  }
  const before = inv.map(it => ({ ...it }));
  for (let i = 0; i < drop.qty; i++) {
    if (!addOne(inv, drop.itemId)) return { ok: false, reason: 'full', inventory: before };
  }
  inv.sort((a, b) => a.slot - b.slot);
  return { ok: true, inventory: inv };
}
