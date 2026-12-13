/**
 * Validación de inventario y hechizos editados desde el panel de admin.
 * El catálogo de objetos/hechizos vive en el web (js/systems/ItemTypes.js y SpellTypes.js),
 * así que aquí solo se valida el formato y los límites del modelo Character.
 */
export const MAX_INVENTORY_SLOTS = 30;
export const MAX_SPELL_SLOTS = 10;
export const MAX_STACK = 1000000;

const ID_RE = /^[A-Z0-9_]{1,64}$/;

/**
 * Normaliza el inventario: [{ slot?, itemId, quantity }] -> [{ slot 1..30, itemId, quantity >= 1 }].
 * Respeta los slots válidos y no repetidos; al resto les asigna el primer slot libre.
 * @returns {{ ok: true, value: Array } | { ok: false, error: string }}
 */
export function sanitizeInventory(input) {
  if (!Array.isArray(input)) return { ok: false, error: 'El inventario debe ser una lista' };
  if (input.length > MAX_INVENTORY_SLOTS) return { ok: false, error: `Máximo ${MAX_INVENTORY_SLOTS} objetos en el inventario` };
  const used = new Set();
  const pending = [];
  const out = [];
  for (const entry of input) {
    const itemId = String(entry?.itemId ?? '').trim();
    if (!ID_RE.test(itemId)) return { ok: false, error: `Objeto no válido: "${itemId}"` };
    const quantity = Math.floor(Number(entry?.quantity ?? 1));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_STACK) {
      return { ok: false, error: `Cantidad no válida para ${itemId}` };
    }
    const slot = Number(entry?.slot);
    const item = { slot, itemId, quantity };
    if (Number.isInteger(slot) && slot >= 1 && slot <= MAX_INVENTORY_SLOTS && !used.has(slot)) {
      used.add(slot);
      out.push(item);
    } else {
      pending.push(item);
    }
  }
  let next = 1;
  for (const item of pending) {
    while (used.has(next)) next++;
    item.slot = next;
    used.add(next);
    out.push(item);
  }
  out.sort((a, b) => a.slot - b.slot);
  return { ok: true, value: out };
}

export const EQUIPMENT_SLOTS = ['weapon', 'shield', 'helmet', 'armor', 'ring', 'amulet'];

/**
 * Quita del equipamiento los objetos que ya no están en el inventario.
 * @returns {{ value: Object, removed: Array<{ slot: string, itemId: string }> }}
 */
export function pruneEquipment(equipment, inventory) {
  const owned = new Set((Array.isArray(inventory) ? inventory : []).map(i => i?.itemId));
  const value = {};
  const removed = [];
  for (const slot of EQUIPMENT_SLOTS) {
    const itemId = equipment?.[slot] ?? null;
    if (itemId && !owned.has(itemId)) {
      removed.push({ slot, itemId });
      value[slot] = null;
    } else {
      value[slot] = itemId || null;
    }
  }
  return { value, removed };
}

/**
 * Normaliza los hechizos: ['KEY'] o [{ spellId, slot? }] -> [{ spellId, slot 1..10 }] sin duplicados.
 * @returns {{ ok: true, value: Array } | { ok: false, error: string }}
 */
export function sanitizeSpells(input) {
  if (!Array.isArray(input)) return { ok: false, error: 'Los hechizos deben ser una lista' };
  const seen = new Set();
  const ids = [];
  for (const entry of input) {
    const spellId = String((typeof entry === 'string' ? entry : entry?.spellId) ?? '').trim();
    if (!ID_RE.test(spellId)) return { ok: false, error: `Hechizo no válido: "${spellId}"` };
    if (seen.has(spellId)) continue;
    seen.add(spellId);
    ids.push(spellId);
  }
  if (ids.length > MAX_SPELL_SLOTS) return { ok: false, error: `Máximo ${MAX_SPELL_SLOTS} hechizos` };
  return { ok: true, value: ids.map((spellId, i) => ({ spellId, slot: i + 1 })) };
}

/** Skills del modelo Character (0..100). */
export const SKILL_KEYS = [
  'sword', 'axe', 'mace', 'dagger', 'staff', 'bow', 'projectile', 'shield', 'meditation',
  'survival', 'taming', 'mining', 'woodcutting', 'fishing', 'blacksmithing', 'carpentry',
  'navigation', 'tailoring', 'cooking', 'alchemy', 'trading',
  'lockpicking', 'stealth', 'magic',
  // Skills del web sin equivalente antiguo (se suben con puntos de habilidad)
  'combat', 'defense', 'ranged', 'wrestling', 'tactics', 'leadership', 'stealing', 'stabbing'
];
export const MAX_SKILL = 100;

/**
 * Valida skills: { sword: 50, ... } -> solo claves conocidas, enteros 0..100.
 * Las claves que no vengan no se tocan (actualización parcial).
 * @returns {{ ok: true, value: Object } | { ok: false, error: string }}
 */
export function sanitizeSkills(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Las skills deben ser un objeto' };
  }
  const value = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!SKILL_KEYS.includes(key)) return { ok: false, error: `Skill desconocida: "${String(key).slice(0, 40)}"` };
    const n = Number(raw);
    if (raw === null || raw === '' || !Number.isFinite(n) || n < 0 || n > MAX_SKILL) {
      return { ok: false, error: `Valor no válido para ${key} (0-${MAX_SKILL})` };
    }
    value[key] = Math.floor(n);
  }
  return { ok: true, value };
}
