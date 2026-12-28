/**
 * Economy.js
 * Compras en tiendas, fabricación (sastre, cocinero, alquimista, carpintero) y recolección
 * (talar, minar, pescar, esquilar) hechas por el servidor, como la herrería en Smithing.js.
 *
 * El cliente solo pide la acción; el servidor comprueba con SU posición, SU inventario guardado,
 * SU oro y SU equipo, tira los dados y escribe el inventario. Datos en src/data/economyData.js.
 */
import { CRAFT_RECIPES, SHOPS, RESOURCES, GATHERING_TOOLS, SHOP_STOCK, SELL_PRICES, CLASS_SKILL_MODS } from '../data/economyData.js';
import { countItem, addOne } from './Smithing.js';

export { CRAFT_RECIPES, SHOPS, RESOURCES, GATHERING_TOOLS, SHOP_STOCK, SELL_PRICES };

export const SHOP_RANGE = 5;          // casillas al mercader (la web abre el comercio estando al lado)
export const GATHER_RANGE = 1;        // casillas al recurso
export const MAX_BUY_QTY = 1000;
export const MAX_CRAFT_QTY = 100;
/** Margen sobre el tiempo de trabajo del web (latencia, temporizadores del navegador) */
export const GATHER_TIME_SLACK = 0.8;

/** Clave de skill del web -> clave guardada en el servidor */
export const SERVER_SKILL = {
  MINING: 'mining', WOODCUTTING: 'woodcutting', FISHING: 'fishing', CARPENTRY: 'carpentry',
  TAILORING: 'tailoring', COOKING: 'cooking', ALCHEMY: 'alchemy', TRADING: 'trading',
  // Las suben navegar y domar (SkillTraining.js)
  NAVIGATION: 'navigation', TAMING: 'taming'
};
/** Skills que sube solo el servidor (lo que reporte el cliente en update_stats se ignora) */
export const SERVER_TRAINED_SKILLS = Object.values(SERVER_SKILL);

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

export function shopKeyOf(type) {
  const t = String(type || '');
  if (SHOPS[t]) return t;
  return Object.keys(SHOPS).find(k => k.startsWith(`${t}_`)) || null;
}

/** Oro de comercio -> exp de Comercio (tradingExp del web) */
export const tradingExp = gold => Math.max(2, Math.min(60, Math.round((Number(gold) || 0) / 5)));

export const RESTOCK_MS = 30 * 60 * 1000;

/**
 * Existencias de cada mercader del mapa (compartidas por todos los jugadores). Empiezan con las del web
 * (SHOP_STOCK) y se reponen RESTOCK_MS después de la primera compra que las bajó.
 */
export class MerchantStock {
  constructor() { this.stocks = new Map(); }
  key(map, npc) { return `${map}:${npc.x}:${npc.y}:${npc.type}`; }
  get(map, npc, now = Date.now()) {
    const k = this.key(map, npc);
    let s = this.stocks.get(k);
    if (s && s.restockAt && now >= s.restockAt) s = null;
    if (!s) {
      s = { items: { ...(SHOP_STOCK[shopKeyOf(npc.type)] || {}) }, restockAt: 0 };
      this.stocks.set(k, s);
    }
    return s;
  }
  take(map, npc, itemId, n, now = Date.now()) {
    const s = this.get(map, npc, now);
    s.items[itemId] = Math.max(0, (s.items[itemId] || 0) - n);
    if (!s.restockAt) s.restockAt = now + RESTOCK_MS;
  }
  give(map, npc, itemId, n, now = Date.now()) {
    const s = this.get(map, npc, now);
    if (s.items[itemId] !== undefined) s.items[itemId] += n;
  }
}

/** Mercaderes del mapa a SHOP_RANGE casillas, del más cercano al más lejano */
export function shopsNear(npcs, pos) {
  if (!validPos(pos)) return [];
  return (npcs || []).filter(n => n && shopOf(n.type) && dist(n, pos) <= SHOP_RANGE).sort((a, b) => dist(a, pos) - dist(b, pos));
}

/**
 * Compra: un mercader del mapa a SHOP_RANGE casillas tiene que vender el objeto y tener existencias;
 * el precio es el del servidor. Si se pasa `stock` (MerchantStock) se descuentan las existencias.
 * @returns {{ ok, reason?, inventory, gold, itemId?, qty?, cost?, npc?, left? }}
 */
export function shopBuy({ itemId, qty, inventory, gold, pos, npcs, stock, map, now = Date.now() }) {
  let inv = cloneInv(inventory);
  const g = Math.max(0, Math.floor(Number(gold) || 0));
  const id = String(itemId || '');
  const n = Math.floor(Number(qty) || 0);
  if (!id || n < 1 || n > MAX_BUY_QTY) return { ok: false, reason: 'bad_qty', inventory: inv, gold: g };
  if (!validPos(pos)) return { ok: false, reason: 'too_far', inventory: inv, gold: g };
  let best = null;
  let have = 0;
  for (const npc of shopsNear(npcs, pos)) {
    const price = shopOf(npc.type)[id];
    if (price === undefined) continue;
    const left = stock ? (stock.get(map, npc, now).items[id] || 0) : Infinity;
    have = Math.max(have, left);
    if (left < n) continue;
    if (!best || price < best.price) best = { npc, price };
  }
  if (!best) {
    return have > 0 || (stock && shopsNear(npcs, pos).some(np => shopOf(np.type)[id] !== undefined))
      ? { ok: false, reason: 'no_stock', have, inventory: inv, gold: g }
      : { ok: false, reason: 'not_sold', inventory: inv, gold: g };
  }
  const cost = best.price * n;
  if (g < cost) return { ok: false, reason: 'no_gold', inventory: inv, gold: g, cost };
  const before = inv.map(it => ({ ...it }));
  if (!addMany(inv, id, n)) return { ok: false, reason: 'full', inventory: before, gold: g };
  inv.sort((a, b) => a.slot - b.slot);
  if (stock) stock.take(map, best.npc, id, n, now);
  return { ok: true, inventory: inv, gold: g - cost, itemId: id, qty: n, cost, npc: best.npc };
}

/** Lo que paga un mercader por un objeto: la mitad de su precio si lo vende; si no, su sellPrice */
export function sellPriceAt(npc, itemId) {
  const shop = shopOf(npc?.type);
  if (!shop) return 0;
  if (shop[itemId] !== undefined) return Math.floor(shop[itemId] * 0.5);
  return SELL_PRICES[itemId] || 0;
}

/**
 * Venta: el servidor quita los objetos del inventario guardado y paga él el oro (precio del servidor,
 * el mejor de los mercaderes a SHOP_RANGE casillas). Lo que el mercader vende vuelve a sus existencias.
 * @returns {{ ok, reason?, inventory, gold, itemId?, qty?, earned?, npc? }}
 */
export function shopSell({ itemId, qty, inventory, gold, pos, npcs, stock, map, now = Date.now() }) {
  let inv = cloneInv(inventory);
  const g = Math.max(0, Math.floor(Number(gold) || 0));
  const id = String(itemId || '');
  const n = Math.floor(Number(qty) || 0);
  if (!id || n < 1 || n > MAX_BUY_QTY) return { ok: false, reason: 'bad_qty', inventory: inv, gold: g };
  let best = null;
  for (const npc of shopsNear(npcs, pos)) {
    const price = sellPriceAt(npc, id);
    if (price > 0 && (!best || price > best.price)) best = { npc, price };
  }
  if (!best) return { ok: false, reason: 'not_bought', inventory: inv, gold: g };
  if (countItem(inv, id) < n) return { ok: false, reason: 'no_items', inventory: inv, gold: g };
  inv = take(inv, id, n);
  const earned = best.price * n;
  if (stock) stock.give(map, best.npc, id, n, now);
  return { ok: true, inventory: inv, gold: g + earned, itemId: id, qty: n, earned, npc: best.npc };
}

// ==================== NIVELES DE LAS PROFESIONES ====================

/** Exp para pasar del nivel L al L+1 (calculateSkillExpRequired del web) */
export const skillExpRequired = level => Math.floor(level * 50 * (1 + level / 100));
/** Modificador de clase de una skill (getSkillModifier del web): >1 sube más despacio */
/** Clases del servidor (en español) -> clases del web */
export const CLASS_TO_WEB = {
  guerrero: 'warrior', mago: 'mage', arquero: 'archer', clerigo: 'cleric', asesino: 'assassin',
  paladin: 'paladin', bardo: 'bard', ladron: 'thief', bandido: 'bandit', cazador: 'hunter',
  druida: 'druid', trabajador: 'worker', pirata: 'pirate', trampantojo: 'shapeshifter', pastor: 'shepherd'
};
export const classModifier = (cls, skill) => {
  const c = String(cls || '').toLowerCase();
  return CLASS_SKILL_MODS[(CLASS_TO_WEB[c] || c).toUpperCase()]?.[skill] || 1;
};

/**
 * Suma `times` veces `baseExp` a una skill guardada (misma fórmula que gainSkillExperience del web).
 * Modifica `skills` y `skillExp` (claves del servidor).
 * @param {string} skill clave del web (MINING, TAILORING…)
 * @returns {{ level, exp, levelsGained, key }}
 */
export function gainSkillExp({ skills, skillExp, cls, skill, baseExp, times = 1 }) {
  const key = SERVER_SKILL[skill] || skill;
  const mod = classModifier(cls, skill);
  let lvl = Math.max(1, Math.min(100, Math.floor(Number(skills[key]) || 0)));
  let xp = Math.max(0, Math.floor(Number(skillExp[key]) || 0));
  const start = Math.max(0, Math.floor(Number(skills[key]) || 0));
  const gained = Math.max(1, Math.floor(baseExp / mod));
  for (let i = 0; i < Math.max(0, Math.floor(Number(times) || 0)); i++) {
    xp += gained;
    if (xp >= Math.floor(skillExpRequired(lvl) * mod)) {
      lvl = Math.min(100, lvl + 1);
      xp = 0;
    }
  }
  skills[key] = lvl;
  skillExp[key] = xp;
  return { level: lvl, exp: xp, levelsGained: Math.max(0, lvl - Math.max(1, start)), key };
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

/** Fórmula cuadrática (calculateSuccessChance del web): éxito si rand(1..n) <= 3 */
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
 * @param {{ resourceType, x, y, map, pos, weapon, skills, inventory, state, isWater?, hasNode?, now?, rng? }} p
 *   hasNode(map, type, x, y): ¿hay de verdad ese árbol o veta en esa casilla? (ResourceNodes.js)
 *   state: { lastAt, nodes: GatherNodes } de la sesión del jugador
 * @returns {{ ok, reason?, inventory, succeeded?, items?, remaining?, total?, depleted?, skill? }}
 */
export function gatherAttempt({ resourceType, x, y, map, pos, weapon, skills, inventory, state, isWater, hasNode, now = Date.now(), rng = Math.random }) {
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
  if (resourceType !== 'FISHING_SPOT' && hasNode && !hasNode(map, resourceType, tx, ty)) return { ok: false, reason: 'no_resource', inventory: inv };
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
