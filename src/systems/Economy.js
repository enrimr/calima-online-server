/**
 * Economy.js
 * Compras en tiendas, fabricación (sastre, cocinero, alquimista, carpintero) y recolección
 * (talar, minar, pescar, esquilar) hechas por el servidor, como la herrería en Smithing.js.
 *
 * El cliente solo pide la acción; el servidor comprueba con SU posición, SU inventario guardado,
 * SU oro y SU equipo, tira los dados y escribe el inventario. Datos en src/data/economyData.js.
 */
import { CRAFT_RECIPES, SHOPS, RESOURCES, GATHERING_TOOLS } from '../data/economyData.js';
import { countItem, addOne } from './Smithing.js';

export { CRAFT_RECIPES, SHOPS, RESOURCES, GATHERING_TOOLS };

export const SHOP_RANGE = 5;          // casillas al mercader (la web abre el comercio estando al lado)
export const GATHER_RANGE = 1;        // casillas al recurso
export const MAX_BUY_QTY = 1000;
export const MAX_CRAFT_QTY = 100;
/** Margen sobre el tiempo de trabajo del web (latencia, temporizadores del navegador) */
export const GATHER_TIME_SLACK = 0.8;

/** Clave de skill del web -> clave guardada en el servidor */
export const SERVER_SKILL = {
  MINING: 'mining', WOODCUTTING: 'woodcutting', FISHING: 'fishing', CARPENTRY: 'carpentry',
  TAILORING: 'tailoring', COOKING: 'cooking', ALCHEMY: 'alchemy'
};

const plain = it => (it && typeof it.toObject === 'function' ? it.toObject() : { ...it });
const cloneInv = inv => (Array.isArray(inv) ? inv : []).filter(Boolean).map(plain);
const skillLevel = (skills, key) => Math.max(1, Math.min(100, Math.floor(Number(skills?.[SERVER_SKILL[key] || key]) || 0)));
const dist = (a, b) => Math.max(Math.abs(Number(a.x) - Number(b.x)), Math.abs(Number(a.y) - Number(b.y)));
const validPos = p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y));

function take(inv, itemId, amount) {
  let left = amount;
  for (const it of inv) {
    if (left <= 0) break;
    if (it.itemId !== itemId) continue;
    const t = Math.min(left, Number(it.quantity) || 0);
    it.quantity -= t;
    left -= t;
  }
  return inv.filter(it => !(it.itemId === itemId && !(it.quantity > 0)));
}

/** Añade `n` unidades; si no caben, devuelve false (y el inventario hay que descartarlo) */
function addMany(inv, itemId, n) {
  for (let i = 0; i < n; i++) if (!addOne(inv, itemId)) return false;
  return true;
}

// ==================== TIENDAS ====================

/** Tienda de un tipo de NPC del mapa ("merchant" -> merchant_general, "blacksmith" -> blacksmith_ullathorpe…) */
export function shopOf(type) {
  const t = String(type || '');
  if (SHOPS[t]) return SHOPS[t];
  const key = Object.keys(SHOPS).find(k => k.startsWith(`${t}_`));
  return key ? SHOPS[key] : null;
}

/**
 * Compra: un mercader del mapa a SHOP_RANGE casillas tiene que vender el objeto; el precio es el del servidor.
 * @returns {{ ok, reason?, inventory, gold, itemId?, qty?, cost? }}
 */
export function shopBuy({ itemId, qty, inventory, gold, pos, npcs }) {
  let inv = cloneInv(inventory);
  const g = Math.max(0, Math.floor(Number(gold) || 0));
  const id = String(itemId || '');
  const n = Math.floor(Number(qty) || 0);
  if (!id || n < 1 || n > MAX_BUY_QTY) return { ok: false, reason: 'bad_qty', inventory: inv, gold: g };
  if (!validPos(pos)) return { ok: false, reason: 'too_far', inventory: inv, gold: g };
  let price = null;
  for (const npc of npcs || []) {
    const shop = shopOf(npc?.type);
    if (!shop || shop[id] === undefined || dist(npc, pos) > SHOP_RANGE) continue;
    price = price === null ? shop[id] : Math.min(price, shop[id]);
  }
  if (price === null) return { ok: false, reason: 'not_sold', inventory: inv, gold: g };
  const cost = price * n;
  if (g < cost) return { ok: false, reason: 'no_gold', inventory: inv, gold: g, cost };
  const before = inv.map(it => ({ ...it }));
  if (!addMany(inv, id, n)) return { ok: false, reason: 'full', inventory: before, gold: g };
  inv.sort((a, b) => a.slot - b.slot);
  return { ok: true, inventory: inv, gold: g - cost, itemId: id, qty: n, cost };
}

// ==================== FABRICACIÓN ====================

export function findRecipe(profession, result) {
  return CRAFT_RECIPES.find(r => r.profession === profession && (r.result === result || r.id === result)) || null;
}

/**
 * Fabrica `qty` veces una receta conocida con los materiales del inventario guardado.
 * @returns {{ ok, reason?, inventory, made?, produced?, recipe?, have?, need? }}
 */
export function craftItem({ profession, result, qty, inventory, skills }) {
  let inv = cloneInv(inventory);
  const recipe = findRecipe(String(profession || ''), String(result || ''));
  if (!recipe) return { ok: false, reason: 'unknown', inventory: inv };
  if (recipe.profession === 'CARPENTRY_MENU' && countItem(inv, 'CARPENTER_SAW') < 1) return { ok: false, reason: 'no_tool', inventory: inv };
  const level = skillLevel(skills, recipe.skill);
  if (level < recipe.minLevel) return { ok: false, reason: 'low_skill', have: level, need: recipe.minLevel, inventory: inv };
  const mats = Object.entries(recipe.materials);
  const can = () => mats.every(([m, q]) => countItem(inv, m) >= q);
  if (!can()) return { ok: false, reason: 'no_materials', inventory: inv };
  const want = Math.max(1, Math.min(MAX_CRAFT_QTY, Math.floor(Number(qty) || 1)));
  let made = 0;
  while (made < want && can()) {
    const before = inv.map(it => ({ ...it }));
    for (const [m, q] of mats) inv = take(inv, m, q);
    if (!addMany(inv, recipe.result, recipe.yield)) { inv = before; break; }
    made++;
  }
  if (!made) return { ok: false, reason: 'full', inventory: inv };
  inv.sort((a, b) => a.slot - b.slot);
  return { ok: true, inventory: inv, made, produced: made * recipe.yield, recipe };
}

// ==================== RECOLECCIÓN ====================

/** Tiempo entre intentos del web: a más nivel, más rápido (hasta un 50%) */
export const workTime = (base, level) => Math.floor(base * (1 - level / 200));

/** Fórmula cuadrática de AO (calculateSuccessChance del web): éxito si rand(1..n) <= 3 */
const successChance = level => Math.max(1, Math.floor(-0.00125 * level * level - 0.3 * level + 49));

/**
 * Nodos de recurso por jugador (el bosque y las vetas los genera el navegador al entrar en el mapa,
 * así que cada uno tiene los suyos): cantidad restante y reaparición en el servidor.
 */
export class GatherNodes {
  constructor() { this.nodes = new Map(); }
  get(map, type, x, y, now, rng) {
    const key = `${map}:${x}:${y}`;
    const def = RESOURCES[type];
    let n = this.nodes.get(key);
    if (n && n.type !== type) n = null;
    if (n && n.depletedUntil && now >= n.depletedUntil) n = null;
    if (!n) {
      const total = def.minTotal + Math.floor(rng() * (def.maxTotal - def.minTotal + 1));
      n = { type, total, remaining: total, depletedUntil: 0 };
      if (this.nodes.size > 5000) this.nodes.clear();
      this.nodes.set(key, n);
    }
    return n;
  }
}

/**
 * Un intento de recolección (el web lo pide cada `workTime`).
 * @param {{ resourceType, x, y, map, pos, weapon, skills, inventory, state, isWater?, now?, rng? }} p
 *   state: { lastAt, nodes: GatherNodes } de la sesión del jugador
 * @returns {{ ok, reason?, inventory, succeeded?, items?, remaining?, total?, depleted?, skill? }}
 */
export function gatherAttempt({ resourceType, x, y, map, pos, weapon, skills, inventory, state, isWater, now = Date.now(), rng = Math.random }) {
  const inv = cloneInv(inventory);
  const def = RESOURCES[resourceType];
  if (!def) return { ok: false, reason: 'unknown', inventory: inv };
  const tx = Math.floor(Number(x));
  const ty = Math.floor(Number(y));
  if (!validPos(pos) || !Number.isFinite(tx) || !Number.isFinite(ty) || dist(pos, { x: tx, y: ty }) > GATHER_RANGE) {
    return { ok: false, reason: 'too_far', inventory: inv };
  }
  if (!weapon || !(GATHERING_TOOLS[def.tool] || []).includes(weapon)) return { ok: false, reason: 'no_tool', tool: def.tool, inventory: inv };
  if (resourceType === 'FISHING_SPOT' && isWater && !isWater(map, tx, ty)) return { ok: false, reason: 'no_water', inventory: inv };
  const level = skillLevel(skills, def.skill);
  const minGap = workTime(def.baseWorkTime, level) * GATHER_TIME_SLACK;
  if (state.lastAt && now - state.lastAt < minGap) return { ok: false, reason: 'too_fast', inventory: inv };
  const node = state.nodes.get(map, resourceType, tx, ty, now, rng);
  if (node.remaining <= 0) return { ok: false, reason: 'depleted', inventory: inv, remaining: 0, total: node.total };
  state.lastAt = now;

  const succeeded = Math.floor(rng() * successChance(level)) + 1 <= 3;
  const base = { ok: true, succeeded, skill: def.skill, remaining: node.remaining, total: node.total, depleted: false };
  if (!succeeded) return { ...base, inventory: inv, items: [] };

  const extracted = Math.max(def.minPerHit, def.minPerHit + Math.floor((def.maxPerHit - def.minPerHit) * level / 100));
  node.remaining = Math.max(0, node.remaining - extracted);
  const items = [];
  for (const r of def.resources) {
    if (level < r.minLevel || rng() > r.chance) continue;
    const amount = (r.minAmount + Math.floor((r.maxAmount - r.minAmount) * (level / 100) * rng())) * Math.max(1, Math.floor(extracted / 3));
    if (amount > 0) items.push({ itemId: r.itemType, amount });
  }
  if (!items.length && def.resources.length) items.push({ itemId: def.resources[0].itemType, amount: def.resources[0].minAmount });
  for (const it of items) {
    if (!addMany(inv, it.itemId, it.amount)) return { ok: false, reason: 'full', inventory: cloneInv(inventory) };
  }
  if (node.remaining <= 0) node.depletedUntil = def.respawnTime ? now + def.respawnTime : Infinity;
  inv.sort((a, b) => a.slot - b.slot);
  return { ...base, inventory: inv, items, remaining: node.remaining, depleted: node.remaining <= 0 };
}
