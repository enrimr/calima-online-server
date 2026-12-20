/**
 * ShapeshiftState.js
 * 🎭 Transformación de los Trampantojos: el jugador adopta la forma de un animal (lobo),
 * un árbol o una piedra. Solo cambia su aspecto; el servidor valida y la reenvía al mapa.
 * Las formas quietas (árbol, piedra) se pierden al moverse; el lobo puede andar.
 */
import { resolveClass } from '../config/classes.js';

export const SHAPESHIFT_FORMS = ['wolf', 'tree', 'rock'];
export const STILL_FORMS = ['tree', 'rock'];

/** ¿Puede transformarse esta clase? (clave del servidor o alias del cliente) */
export function canShapeshift(cls) {
  const c = String(cls || '').toLowerCase();
  return !!c && resolveClass(c) === 'trampantojo';
}

/**
 * Valida lo que manda el cliente en 'shapeshift_state' ({ active, form }).
 * @returns {{form:string}|null} null si vuelve a su forma normal, la forma no existe o no puede transformarse
 */
export function sanitizeShapeshiftState(data, player = {}) {
  if (!data || data.active !== true) return null;
  if (!canShapeshift(player.class) || player.isGhost || player.isAlive === false) return null;
  const form = String(data.form || '');
  return SHAPESHIFT_FORMS.includes(form) ? { form } : null;
}

/** Al moverse: las formas quietas se pierden (devuelve el estado que queda) */
export function shapeshiftAfterMove(shapeshift) {
  return shapeshift && STILL_FORMS.includes(shapeshift.form) ? null : (shapeshift || null);
}
