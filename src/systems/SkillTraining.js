/**
 * SkillTraining.js
 * Skills que no son profesiones, subidas por el servidor (antes las subía la web y el servidor solo
 * impedía que bajaran):
 *  - Puntos de habilidad: 10 por nivel de personaje (Character.levelUp). Gastar uno sube 1 nivel una
 *    skill (spend_skill_point). Así suben las de combate, Meditación, Supervivencia…
 *  - Navegación: cada casilla de agua recorrida en barca (player_move), 25 de exp como en la web.
 *  - Domar: cada intento de domar (tame_npc) y cada golpe en el que participa tu mascota.
 * La exp usa Economy.gainSkillExp (misma fórmula y modificadores de clase que el web).
 */
import { SKILL_KEYS, MAX_SKILL } from './AdminCharacterEdit.js';

export const SKILL_POINTS_PER_LEVEL = 10;
export const SAIL_SKILL_EXP = 25;          // Boat.js del web
export const PET_HIT_TAMING_EXP = 4;       // tu mascota golpea
export const PET_HURT_TAMING_EXP = 2;      // tu mascota recibe un golpe

/** Skill del web (MAYÚSCULAS) -> clave guardada en el servidor */
export const WEB_TO_SERVER_SKILL = {
  COMBAT: 'combat', DEFENSE: 'defense', RANGED: 'ranged', WRESTLING: 'wrestling', TACTICS: 'tactics',
  MAGIC: 'magic', MEDITATE: 'meditation', MINING: 'mining', WOODCUTTING: 'woodcutting', FISHING: 'fishing',
  BLACKSMITHING: 'blacksmithing', CARPENTRY: 'carpentry', TAILORING: 'tailoring', COOKING: 'cooking',
  ALCHEMY: 'alchemy', TRADING: 'trading', LEADERSHIP: 'leadership', STEALING: 'stealing', HIDING: 'stealth',
  LOCKPICKING: 'lockpicking', STABBING: 'stabbing', TAMING: 'taming', SURVIVAL: 'survival', NAVIGATION: 'navigation'
};

/** Skills que solo suben con puntos (sirven para calcular los puntos ya gastados de personajes antiguos) */
export const POINT_ONLY_SKILLS = [
  'combat', 'defense', 'ranged', 'wrestling', 'tactics', 'sword', 'axe', 'mace', 'dagger', 'staff', 'bow',
  'projectile', 'shield', 'meditation', 'survival', 'magic', 'leadership', 'stealing', 'stealth', 'lockpicking', 'stabbing'
];

/** Clave del servidor para una skill del web o del servidor; null si no existe */
export function serverSkillKey(skill) {
  const s = String(skill || '');
  if (WEB_TO_SERVER_SKILL[s]) return WEB_TO_SERVER_SKILL[s];
  return SKILL_KEYS.includes(s) ? s : null;
}

/**
 * Puntos para un personaje que aún no los tiene guardados (de antes de este cambio):
 * los ganados por nivel menos lo que ya tiene en skills que solo suben con puntos.
 */
export function initialSkillPoints(character) {
  const level = Math.max(1, Math.floor(Number(character?.stats?.level) || 1));
  const sk = character?.skills || {};
  const spent = POINT_ONLY_SKILLS.reduce((s, k) => s + Math.max(0, Math.floor(Number(sk[k]) || 0) - 1), 0);
  return Math.max(0, (level - 1) * SKILL_POINTS_PER_LEVEL - spent);
}

/** Devuelve los puntos del personaje, inicializándolos si no los tenía */
export function ensureSkillPoints(character) {
  const n = Number(character.skillPoints);
  if (character.skillPoints == null || !Number.isFinite(n)) character.skillPoints = initialSkillPoints(character);
  else character.skillPoints = Math.max(0, Math.floor(n));
  return character.skillPoints;
}

/**
 * Gasta un punto en una skill (spendSkillPoint del web): +1 nivel, sin pasar de 100.
 * Una skill a 0 (nunca entrenada) empieza en 1, como en el web, y el punto la deja en 2.
 * @returns {{ ok, reason?, key?, level?, skillPoints }}
 */
export function spendSkillPoint(character, skill) {
  const points = ensureSkillPoints(character);
  const key = serverSkillKey(skill);
  if (!key) return { ok: false, reason: 'unknown_skill', skillPoints: points };
  if (points <= 0) return { ok: false, reason: 'no_points', skillPoints: points };
  if (!character.skills) character.skills = {};
  const current = Math.max(1, Math.floor(Number(character.skills[key]) || 0));
  if (current >= MAX_SKILL) return { ok: false, reason: 'max_level', key, level: current, skillPoints: points };
  character.skills[key] = current + 1;
  character.skillPoints = points - 1;
  return { ok: true, key, level: current + 1, skillPoints: character.skillPoints };
}

/** Exp de Domar por un intento (tameAttemptExp del web) */
export function tameAttemptExp({ success, reason, level }) {
  const lvl = Number(level) || 1;
  if (success) return 40 + lvl * 5;
  if (reason === 'failed') return 10 + lvl * 5;
  if (reason === 'has_pet') return 5;
  return 0;
}

/**
 * Exp pendiente de guardar (navegar y los golpes de la mascota llegan muy seguidos):
 * se acumula y se guarda de una vez cada pocos segundos.
 */
export class SkillAccrual {
  constructor() { this.pending = new Map(); this.timer = null; }
  add(skill, baseExp, times = 1) {
    if (!(baseExp > 0) || !(times > 0)) return;
    const k = `${skill}|${baseExp}`;
    this.pending.set(k, (this.pending.get(k) || 0) + times);
  }
  get size() { return this.pending.size; }
  /** @returns {{ skill, baseExp, times }[]} y vacía lo pendiente */
  drain() {
    const out = [...this.pending].map(([k, times]) => {
      const [skill, exp] = k.split('|');
      return { skill, baseExp: Number(exp), times };
    });
    this.pending.clear();
    return out;
  }
}
