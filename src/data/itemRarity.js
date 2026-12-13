/**
 * Rareza y propiedades aleatorias de los objetos (estilo Diablo).
 *
 * Un objeto con rareza viaja como un id compuesto, así inventario, banco, comercio y equipo
 * (que guardan strings) funcionan sin cambios:
 *
 *   BASE~RAREZA~afijo+valor.afijo+valor      p. ej.  SWORD_IRON~R~str4.def2
 *
 *   RAREZA: M (mágico, 1 propiedad), R (raro, 2), L (legendario, 3 y valores más altos).
 *   Un objeto normal es el id de siempre (SWORD_IRON).
 *
 * Afijos:
 *   str  Fuerza     +N al daño cuerpo a cuerpo          («del Oso»)
 *   def  Defensa    +N% de reducción de daño (tope común) («de la Tortuga»)
 *   xp   Sabiduría  +N% de experiencia de monstruos      («del Búho»)
 *
 * El mismo formato lo interpreta la web (js/systems/ItemRarity.js) y Godot.
 */

export const RARITY_SEP = '~';

export const RARITIES = {
  M: { key: 'magic', name: 'Mágico', affixes: 1 },
  R: { key: 'rare', name: 'Raro', affixes: 2 },
  L: { key: 'legendary', name: 'Legendario', affixes: 3 }
};

/** Rangos [min, max] por rareza */
export const AFFIXES = {
  str: { name: 'Fuerza', suffix: 'del Oso', M: [1, 3], R: [2, 5], L: [5, 8] },
  def: { name: 'Defensa', suffix: 'de la Tortuga', M: [1, 3], R: [2, 4], L: [4, 6] },
  xp: { name: 'Sabiduría', suffix: 'del Búho', M: [3, 6], R: [5, 10], L: [10, 15] }
};
const AFFIX_KEYS = Object.keys(AFFIXES);

/** Probabilidad de cada rareza al soltar un arma/armadura (el resto, normal) */
export const RARITY_CHANCES = { L: 0.02, R: 0.10, M: 0.28 };

/** Tope de experiencia extra sumando todo el equipo */
export const MAX_XP_BONUS = 50;

/** Parte un id: { baseId, rarity: 'M'|'R'|'L'|null, affixes: {str, def, xp} }. Valores fuera de rango se recortan. */
export function parseItemId(id) {
  const s = String(id ?? '');
  const [baseId, r, list] = s.split(RARITY_SEP);
  const out = { baseId, rarity: null, affixes: {} };
  if (!RARITIES[r]) return out;
  out.rarity = r;
  for (const part of String(list || '').split('.')) {
    const m = /^([a-z]+)(\d+)$/.exec(part);
    if (!m || !AFFIXES[m[1]]) continue;
    const max = AFFIXES[m[1]].L[1];
    out.affixes[m[1]] = Math.min(max, Math.max(0, parseInt(m[2], 10)));
  }
  return out;
}

export function baseItemId(id) {
  return String(id ?? '').split(RARITY_SEP)[0];
}

export function buildItemId(baseId, rarity, affixes) {
  if (!RARITIES[rarity]) return baseId;
  const list = AFFIX_KEYS.filter(k => affixes[k] > 0).map(k => `${k}${affixes[k]}`).join('.');
  return `${baseId}${RARITY_SEP}${rarity}${RARITY_SEP}${list}`;
}

/** Tira la rareza de un objeto equipable: devuelve el id (compuesto o el normal) */
export function rollRarity(baseId, rng = Math.random) {
  const roll = rng();
  let rarity = null, acc = 0;
  for (const r of ['L', 'R', 'M']) {
    acc += RARITY_CHANCES[r];
    if (roll < acc) { rarity = r; break; }
  }
  if (!rarity) return baseId;
  // Elegir N afijos distintos al azar
  const pool = [...AFFIX_KEYS];
  const affixes = {};
  for (let i = 0; i < RARITIES[rarity].affixes && pool.length; i++) {
    const k = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    const [min, max] = AFFIXES[k][rarity];
    affixes[k] = min + Math.floor(rng() * (max - min + 1));
  }
  return buildItemId(baseId, rarity, affixes);
}

/** Suma de afijos de todo el equipo ({ slot: itemId }) */
export function equipmentAffixes(equipment) {
  const total = { str: 0, def: 0, xp: 0 };
  if (!equipment || typeof equipment !== 'object') return total;
  if (typeof equipment.toObject === 'function') equipment = equipment.toObject();
  for (const id of Object.values(equipment)) {
    if (typeof id !== 'string' || !id.includes(RARITY_SEP)) continue;
    const { affixes } = parseItemId(id);
    for (const k of AFFIX_KEYS) total[k] += affixes[k] || 0;
  }
  total.xp = Math.min(MAX_XP_BONUS, total.xp);
  return total;
}
