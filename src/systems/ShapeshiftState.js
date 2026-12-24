/**
 * ShapeshiftState.js
 * 🎭 Transformación de los Trampantojos: el jugador adopta la forma de un animal del juego
 * (elegido al azar aquí, en el servidor, entre los que viven en su mapa para no levantar sospechas),
 * un árbol o una piedra (los clientes copian el árbol o la roca más cercanos del mapa). Solo cambia su aspecto;
 * el servidor valida, elige el animal y lo reenvía al mapa.
 * Las formas quietas (árbol, piedra) se pierden al moverse; el animal puede andar.
 */
import { resolveClass } from '../config/classes.js';
import { ANIMAL_TYPES, MONSTER_LOOKS, SPAWN_TABLE, ANIMAL_SPAWN_TABLE } from '../data/onlineSpawns.js';

export const SHAPESHIFT_FORMS = ['animal', 'tree', 'rock'];
export const STILL_FORMS = ['tree', 'rock'];

/** Fieras del juego que son animales (lobo, oso, cabra montés, león, cangrejo...) */
const BEAST_LOOKS = ['wolf', 'bear', 'mountain_goat', 'lion', 'crab', 'scorpion', 'spider', 'bat', 'giant_lizard'];

/**
 * Animales en los que se puede convertir: los animales de ambiente (caballo, gallina, pájaro,
 * gusano, vaca, oveja) y las fieras animales. Todos tienen dibujo (`look`) en web y Godot.
 */
export const SHAPESHIFT_ANIMALS = [...new Set([
  ...ANIMAL_TYPES.map(t => MONSTER_LOOKS[t.npcTypeId]),
  ...BEAST_LOOKS
])].filter(look => Object.values(MONSTER_LOOKS).includes(look));

/**
 * Animales que aparecen en un mapa (fieras y animales de ambiente de sus tablas de aparición)
 * y en los que se puede convertir. Vacío si el mapa no tiene ninguno.
 */
export function mapShapeshiftAnimals(mapId) {
  const ids = [...(SPAWN_TABLE[mapId] || []), ...(ANIMAL_SPAWN_TABLE[mapId] || [])].map(([id]) => id);
  const looks = new Set(ids.map(id => MONSTER_LOOKS[id]));
  return SHAPESHIFT_ANIMALS.filter(a => looks.has(a));
}

/**
 * Animal al azar entre `candidates` (los del mapa) o, si no hay, entre todos;
 * no repite el anterior para que cada transformación sea distinta (salvo que solo haya uno).
 * @param {() => number} rng - generador [0, 1) (Math.random por defecto; inyectable en tests)
 */
export function pickShapeshiftAnimal(rng = Math.random, previous = null, candidates = null) {
  const base = (candidates || []).filter(a => SHAPESHIFT_ANIMALS.includes(a));
  const all = base.length ? base : SHAPESHIFT_ANIMALS;
  const pool = all.length > 1 ? all.filter(a => a !== previous) : all;
  const r = Number(rng());
  const i = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * pool.length)));
  return pool[i];
}

/**
 * 🪶 Objetos que transforman a cualquier jugador (no solo a los Trampantojos) en un animal fijo:
 * las Alas lo convierten en pardela, el ave marina canaria. Solo animal (no andan como árbol o piedra).
 */
export const ITEM_FORMS = { ALAS: 'pardela' };

/** ¿Pide la transformación de un objeto? (devuelve el id del objeto o null) */
export function shapeshiftItem(data) {
  const item = String(data?.item || '').toUpperCase();
  return data?.active === true && ITEM_FORMS[item] ? item : null;
}

/** ¿Puede transformarse esta clase? (clave del servidor o alias del cliente) */
export function canShapeshift(cls) {
  const c = String(cls || '').toLowerCase();
  return !!c && resolveClass(c) === 'trampantojo';
}

/**
 * Valida lo que manda el cliente en 'shapeshift_state' ({ active, form }).
 * Si pide forma animal ('animal'; 'wolf' en clientes antiguos), el servidor elige el animal al azar;
 * entre los de su mapa; si ya era un animal de ese mapa se queda con él (p. ej. al reconectar).
 * Con `data.item` ('ALAS') la forma la da el objeto, si `hasItem` (lo lleva en el inventario).
 * @param {Object|null} current - forma actual del jugador ({ form, animal })
 * @returns {{form:string, animal?:string}|null} null si vuelve a su forma normal, la forma no existe o no puede transformarse
 */
export function sanitizeShapeshiftState(data, player = {}, rng = Math.random, { hasItem = false } = {}) {
  if (!data || data.active !== true) return null;
  const item = shapeshiftItem(data);
  if (item) { // Alas: pardela para cualquiera que lleve el objeto (lo comprueba session.js en el inventario)
    if (!hasItem || player.isGhost || player.isAlive === false) return null;
    return { form: 'animal', animal: ITEM_FORMS[item], item };
  }
  if (!canShapeshift(player.class) || player.isGhost || player.isAlive === false) return null;
  let form = String(data.form || '');
  if (form === 'wolf') form = 'animal';
  if (!SHAPESHIFT_FORMS.includes(form)) return null;
  if (form !== 'animal') return { form };
  const current = player.shapeshift;
  const local = mapShapeshiftAnimals(player.map);
  const fits = (a) => SHAPESHIFT_ANIMALS.includes(a) && (!local.length || local.includes(a));
  if (current?.form === 'animal' && fits(current.animal)) return current;
  return { form, animal: pickShapeshiftAnimal(rng, player.lastShapeshiftAnimal, local) };
}

/** Al moverse: las formas quietas se pierden (devuelve el estado que queda) */
export function shapeshiftAfterMove(shapeshift) {
  return shapeshift && STILL_FORMS.includes(shapeshift.form) ? null : (shapeshift || null);
}
