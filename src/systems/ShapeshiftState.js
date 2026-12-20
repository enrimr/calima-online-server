/**
 * ShapeshiftState.js
 * 🎭 Transformación de los Trampantojos: el jugador adopta la forma de un animal del juego
 * (elegido al azar aquí, en el servidor), un árbol o una piedra. Solo cambia su aspecto;
 * el servidor valida, elige el animal y lo reenvía al mapa.
 * Las formas quietas (árbol, piedra) se pierden al moverse; el animal puede andar.
 */
import { resolveClass } from '../config/classes.js';
import { ANIMAL_TYPES, MONSTER_LOOKS } from '../data/onlineSpawns.js';

export const SHAPESHIFT_FORMS = ['animal', 'tree', 'rock'];
export const STILL_FORMS = ['tree', 'rock'];

/** Fieras del juego que son animales (lobo, oso, cabra montés, león, cangrejo...) */
const BEAST_LOOKS = ['wolf', 'bear', 'mountain_goat', 'lion', 'crab', 'scorpion', 'spider', 'bat'];

/**
 * Animales en los que se puede convertir: los animales de ambiente (caballo, gallina, pájaro,
 * gusano, vaca, oveja) y las fieras animales. Todos tienen dibujo (`look`) en web y Godot.
 */
export const SHAPESHIFT_ANIMALS = [...new Set([
  ...ANIMAL_TYPES.map(t => MONSTER_LOOKS[t.npcTypeId]),
  ...BEAST_LOOKS
])].filter(look => Object.values(MONSTER_LOOKS).includes(look));

/**
 * Animal al azar; no repite el anterior para que cada transformación sea distinta.
 * @param {() => number} rng - generador [0, 1) (Math.random por defecto; inyectable en tests)
 */
export function pickShapeshiftAnimal(rng = Math.random, previous = null) {
  const pool = SHAPESHIFT_ANIMALS.filter(a => a !== previous);
  const r = Number(rng());
  const i = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * pool.length)));
  return pool[i];
}

/** ¿Puede transformarse esta clase? (clave del servidor o alias del cliente) */
export function canShapeshift(cls) {
  const c = String(cls || '').toLowerCase();
  return !!c && resolveClass(c) === 'trampantojo';
}

/**
 * Valida lo que manda el cliente en 'shapeshift_state' ({ active, form }).
 * Si pide forma animal ('animal'; 'wolf' en clientes antiguos), el servidor elige el animal al azar;
 * si ya era animal se queda con el que tenía (p. ej. al reconectar).
 * @param {Object|null} current - forma actual del jugador ({ form, animal })
 * @returns {{form:string, animal?:string}|null} null si vuelve a su forma normal, la forma no existe o no puede transformarse
 */
export function sanitizeShapeshiftState(data, player = {}, rng = Math.random) {
  if (!data || data.active !== true) return null;
  if (!canShapeshift(player.class) || player.isGhost || player.isAlive === false) return null;
  let form = String(data.form || '');
  if (form === 'wolf') form = 'animal';
  if (!SHAPESHIFT_FORMS.includes(form)) return null;
  if (form !== 'animal') return { form };
  const current = player.shapeshift;
  if (current?.form === 'animal' && SHAPESHIFT_ANIMALS.includes(current.animal)) return current;
  return { form, animal: pickShapeshiftAnimal(rng, player.lastShapeshiftAnimal) };
}

/** Al moverse: las formas quietas se pierden (devuelve el estado que queda) */
export function shapeshiftAfterMove(shapeshift) {
  return shapeshift && STILL_FORMS.includes(shapeshift.form) ? null : (shapeshift || null);
}
