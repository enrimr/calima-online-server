/**
 * Botín de temporada: en Navidad, Fin de Año y Reyes (1 dic – 6 ene, hora del
 * servidor) cualquier monstruo online puede soltar, además de su botín normal,
 * una pieza navideña (ropa de Papá Noel o de elfo, o el Bastón de Caramelo).
 * Fuera de esas fechas no sale: son objetos de temporada.
 *
 * Mismo calendario que el cliente web (js/systems/Seasons.js).
 */

export const CHRISTMAS_ITEMS = ['SANTA_SUIT', 'SANTA_HAT', 'ELF_TUNIC', 'ELF_HAT', 'CANDY_CANE'];

/** Probabilidad por monstruo abatido de que salga una pieza navideña */
export const CHRISTMAS_DROP_CHANCE = 0.04;

/** ¿Es temporada navideña (Navidad, Fin de Año o Reyes) en esa fecha? */
export function isChristmasSeason(date = new Date()) {
  const forced = process.env.SEASON;
  if (forced === 'off') return false;
  if (forced) return ['christmas', 'newyear', 'reyes'].includes(forced);
  const m = date.getMonth() + 1, d = date.getDate();
  return m === 12 || (m === 1 && d <= 6);
}

/** id de la pieza navideña que sale, o null */
export function rollSeasonalItem(rng = Math.random, date = new Date()) {
  if (!isChristmasSeason(date) || rng() >= CHRISTMAS_DROP_CHANCE) return null;
  return CHRISTMAS_ITEMS[Math.floor(rng() * CHRISTMAS_ITEMS.length) % CHRISTMAS_ITEMS.length];
}
