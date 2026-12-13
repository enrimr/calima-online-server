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
  { result: 'IRON_INGOT', materials: [{ itemId: 'IRON_ORE', quantity: 3 }], minLevel: 1 },
  { result: 'PICKAXE_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 2 }], minLevel: 5 },
  { result: 'AXE_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 2 }], minLevel: 5 },
  { result: 'SWORD', materials: [{ itemId: 'IRON_INGOT', quantity: 3 }, { itemId: 'WOOD', quantity: 1 }], minLevel: 10 },
  { result: 'SHIELD_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 5 }, { itemId: 'WOOD', quantity: 3 }], minLevel: 15 },
  { result: 'SILVER_INGOT', materials: [{ itemId: 'SILVER_ORE', quantity: 2 }, { itemId: 'COAL', quantity: 1 }], minLevel: 20 },
  { result: 'SWORD_IRON', materials: [{ itemId: 'IRON_INGOT', quantity: 6 }, { itemId: 'COAL', quantity: 2 }], minLevel: 25 },
  { result: 'HELMET_FULL', materials: [{ itemId: 'IRON_INGOT', quantity: 6 }], minLevel: 30 },
  { result: 'SCIMITAR', materials: [{ itemId: 'IRON_INGOT', quantity: 5 }, { itemId: 'SILVER_INGOT', quantity: 3 }], minLevel: 35 },
  { result: 'GOLD_INGOT', materials: [{ itemId: 'GOLD_ORE', quantity: 2 }, { itemId: 'COAL', quantity: 1 }], minLevel: 40 },
  { result: 'ARMOR_PLATE', materials: [{ itemId: 'IRON_INGOT', quantity: 12 }, { itemId: 'COAL', quantity: 3 }], minLevel: 45 },
  { result: 'HELMET_GOLD', materials: [{ itemId: 'IRON_INGOT', quantity: 4 }, { itemId: 'GOLD_INGOT', quantity: 4 }], minLevel: 55 },
  { result: 'ARMOR_PLATE_GOLD', materials: [{ itemId: 'IRON_INGOT', quantity: 8 }, { itemId: 'GOLD_INGOT', quantity: 8 }], minLevel: 70 }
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
function addOne(inv, itemId) {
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
