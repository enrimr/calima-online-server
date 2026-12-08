/**
 * Reglas para cambiar de facción (las mismas que aplicaba la web en local).
 *  - Abandonar (pasar a 'neutral') siempre se puede y es gratis.
 *  - Para unirse a otra facción hay que ser neutral (abandonar antes la actual),
 *    tener nivel mínimo y pagar el coste en oro.
 *  - Ciudadano y Armada no aceptan criminales (criminalidad >= maxCriminalForGood).
 */

export const FACTION_RULE_DEFAULTS = {
  joinCost: 500,
  minLevel: 5,
  maxCriminalForGood: 20,
  goodFactions: ['ciudadano', 'armada']
};

const NAMES = { ciudadano: 'Ciudadano', armada: 'Armada', criminal: 'Criminal', caos: 'Caos', neutral: 'Neutral' };
const nameOf = (id) => NAMES[id] || id;

/**
 * @param {{faction:string, level:number, gold:number, criminalStatus:number}} player
 * @param {string} target id de facción ya normalizado
 * @param {object} [config] GAME_CONFIG.factions
 * @returns {{ok:boolean, cost:number, message:string}}
 */
export function checkFactionChange(player, target, config = {}) {
  const rules = { ...FACTION_RULE_DEFAULTS, ...config };
  const allowed = rules.allowed || Object.keys(NAMES);
  const current = player.faction || 'neutral';
  const fail = (message) => ({ ok: false, cost: 0, message });

  if (!allowed.includes(target)) return fail('Facción no válida');
  if (target === current) {
    return fail(target === 'neutral'
      ? 'No perteneces a ninguna facción.'
      : `Ya perteneces a ${nameOf(target)}.`);
  }
  if (target === 'neutral') {
    return { ok: true, cost: 0, message: `Has abandonado ${nameOf(current)}.` };
  }
  if (current !== 'neutral') {
    return fail(`Ya perteneces a ${nameOf(current)}. Debes abandonarla primero.`);
  }
  const level = Number(player.level) || 1;
  if (level < rules.minLevel) {
    return fail(`Necesitas nivel ${rules.minLevel} para unirte a una facción (tienes nivel ${level}).`);
  }
  const criminal = Number(player.criminalStatus) || 0;
  if (rules.goodFactions.includes(target) && criminal >= rules.maxCriminalForGood) {
    return fail(`No puedes unirte a ${nameOf(target)} siendo criminal (criminalidad ${criminal}, máximo ${rules.maxCriminalForGood - 1}).`);
  }
  const gold = Number(player.gold) || 0;
  if (gold < rules.joinCost) {
    return fail(`Unirse cuesta ${rules.joinCost} de oro (tienes ${gold}).`);
  }
  return { ok: true, cost: rules.joinCost, message: `¡Te has unido a ${nameOf(target)}!` };
}
