/**
 * Informe de equilibrio para el panel de admin (GET /api/admin/balance) y la consola
 * (npm run sim:report). Simula combates (systems/BalanceSim.js, mismas reglas que el servidor)
 * de TODOS los monstruos contra un jugador de varios niveles con cada arma y hechizo,
 * y la progresión completa de cada clase.
 */
import { MONSTER_BALANCE, PLAYER_MELEE, WEAPON_BONUS, SPELL_BALANCE } from '../config/balance.js';
import { EXTRA_MONSTER_TYPES } from '../data/onlineSpawns.js';
import { fightStats, simulateRun, SIM_CLASSES, CLASS_PLAYSTYLE } from './BalanceSim.js';
import { classMaxStats } from '../config/classes.js';

const BASE_NAMES = { 1: 'Goblin', 2: 'Araña Gigante', 3: 'Lobo Salvaje' };
export const MONSTER_NAMES = Object.fromEntries([
  ...Object.entries(BASE_NAMES),
  ...EXTRA_MONSTER_TYPES.map(t => [t.npcTypeId, t.name])
]);

export const REPORT_LEVELS = [1, 2, 3, 5, 8, 10, 12, 15, 20, 25, 30, 35, 40];

/**
 * Armas y hechizos a comparar. Clase de referencia: guerrero (cuerpo a cuerpo),
 * arquero (arcos) y mago (hechizos; con el hechizo en enfriamiento pega con los puños).
 */
export const LOADOUTS = [
  { id: 'fists', name: 'Sin arma', kind: 'melee', cls: 'guerrero', weapon: null },
  { id: 'AXE', name: 'Hacha', kind: 'melee', cls: 'guerrero', weapon: 'AXE' },
  { id: 'SWORD', name: 'Espada', kind: 'melee', cls: 'guerrero', weapon: 'SWORD' },
  { id: 'SCIMITAR', name: 'Cimitarra', kind: 'melee', cls: 'guerrero', weapon: 'SCIMITAR' },
  { id: 'SWORD_IRON', name: 'Espada de hierro', kind: 'melee', cls: 'guerrero', weapon: 'SWORD_IRON' },
  { id: 'BOW', name: 'Arco', kind: 'ranged', cls: 'arquero', weapon: 'BOW' },
  { id: 'BOW_ELVEN', name: 'Arco élfico', kind: 'ranged', cls: 'arquero', weapon: 'BOW_ELVEN' },
  { id: 'BOW_LONG_ELVEN', name: 'Arco largo élfico', kind: 'ranged', cls: 'arquero', weapon: 'BOW_LONG_ELVEN' },
  { id: 'MAGIC_ARROW', name: 'Flecha mágica', kind: 'spell', cls: 'mago', spells: ['MAGIC_ARROW'] },
  { id: 'FIREBALL', name: 'Bola de fuego', kind: 'spell', cls: 'mago', spells: ['FIREBALL'] },
  { id: 'LIGHTNING', name: 'Rayo', kind: 'spell', cls: 'mago', spells: ['LIGHTNING'] }
];

/** Criterio de «sano» para un monstruo a su nivel con el arma de inicio (Espada). */
export const TARGETS = { minHits: 4, maxHits: 12, minLossPct: 15, maxLossPct: 50 };
/** Jefes y la Isla del Dragón: combates largos y duros a propósito. */
export const BOSS_TARGETS = { minHits: 8, maxHits: 40, minLossPct: 30, maxLossPct: 95 };

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** Diagnóstico de un combate a nivel de diseño. */
export function verdict({ hits, hpLossPct, winRate }, t = TARGETS) {
  if (winRate < 1 || hpLossPct > t.maxLossPct) return 'hard';
  if (hits < t.minHits || hpLossPct < t.minLossPct) return 'easy';
  if (hits > t.maxHits) return 'slow';
  return 'ok';
}

/**
 * @param {{ n?: number, levels?: number[], classLevel?: number }} opts
 */
export function buildBalanceReport({ n = 150, levels = REPORT_LEVELS, classLevel = 28 } = {}) {
  const started = Date.now();
  const monsters = Object.entries(MONSTER_BALANCE)
    .map(([id, m]) => ({ id: Number(id), name: MONSTER_NAMES[id] || `Tipo ${id}`, ...m }))
    .sort((a, b) => a.designLevel - b.designLevel || a.id - b.id);

  // matrix[monsterId][loadoutId] = [{ level, hits, seconds, loss, win }, ...] (en el orden de levels)
  const matrix = {};
  for (const m of monsters) {
    matrix[m.id] = {};
    for (const lo of LOADOUTS) {
      matrix[m.id][lo.id] = levels.map(level => {
        const r = fightStats({ level, typeId: m.id, weapon: lo.weapon ?? null, cls: lo.cls, spells: lo.spells, n });
        return { level, hits: round(r.hits), seconds: round(r.seconds), loss: round(r.hpLossPct), win: round(r.winRate * 100, 0) };
      });
    }
  }

  // Cada monstruo a su nivel de diseño con el arma de inicio (Espada) y un mago con Flecha mágica
  const atDesign = monsters.map(m => {
    const sword = fightStats({ level: m.designLevel, typeId: m.id, weapon: 'SWORD', cls: 'guerrero', n });
    const spell = fightStats({ level: m.designLevel, typeId: m.id, cls: 'mago', spells: ['MAGIC_ARROW'], n });
    const t = m.boss || m.hardZone ? BOSS_TARGETS : TARGETS;
    const pack = r => ({ hits: round(r.hits), seconds: round(r.seconds), loss: round(r.hpLossPct), win: round(r.winRate * 100, 0), verdict: verdict(r, t) });
    return { id: m.id, name: m.name, designLevel: m.designLevel, hp: m.hp, boss: !!m.boss, wild: !!m.wild,
      hardZone: !!m.hardZone, sword: pack(sword), magicArrow: pack(spell) };
  });

  const classes = SIM_CLASSES.map(cls => {
    const run = simulateRun({ targetLevel: classLevel, cls });
    const at = L => run.levels.find(l => l.level === L);
    const s = run.stats;
    const last = run.levels[run.levels.length - 1];
    return {
      cls, style: CLASS_PLAYSTYLE[cls].style, hp1: classMaxStats(cls, 1).maxHp,
      minutesTo5: at(5) ? round(at(5).totalMinutes) : null,
      minutesTo10: at(10) ? round(at(10).totalMinutes) : null,
      hoursToTarget: last ? round(last.totalMinutes / 60) : null,
      reached: run.player.level, kills: s.kills, deaths: s.deaths,
      killsPerLevel: run.levels.slice(0, 10).map(l => l.kills)
    };
  });

  const counts = atDesign.reduce((c, r) => { c[r.sword.verdict] = (c[r.sword.verdict] || 0) + 1; return c; }, {});
  const early = atDesign.filter(r => r.designLevel <= 5 && !r.boss);
  const report = {
    generatedAt: new Date().toISOString(),
    fightsPerCell: n,
    levels,
    targets: TARGETS,
    bossTargets: BOSS_TARGETS,
    rules: {
      playerMelee: PLAYER_MELEE, weaponBonus: WEAPON_BONUS, spells: SPELL_BALANCE,
      playerAttackEverySeconds: 1.5, npcAttackEverySeconds: 1,
      notes: 'Jugador sin armadura y con vida y maná llenos. La defensa y la evasión de los monstruos no se aplican en el servidor.'
    },
    loadouts: LOADOUTS.map(({ id, name, kind, cls }) => ({ id, name, kind, cls })),
    monsters: monsters.map(({ id, name, designLevel, level, hp, minHit, maxHit, experience, gold, boss, wild, hardZone }) =>
      ({ id, name, designLevel, level, hp, minHit, maxHit, experience, gold, boss: !!boss, wild: !!wild, hardZone: !!hardZone })),
    matrix,
    atDesign,
    classes,
    summary: {
      verdicts: counts,
      earlyAvgHits: early.length ? round(early.reduce((a, r) => a + r.sword.hits, 0) / early.length) : null,
      earlyAvgLoss: early.length ? round(early.reduce((a, r) => a + r.sword.loss, 0) / early.length) : null
    }
  };
  report.ms = Date.now() - started;
  return report;
}

let cache = null;
/** Informe cacheado (los valores de equilibrio son código: no cambian sin reiniciar). */
export function getBalanceReport({ refresh = false } = {}) {
  if (!cache || refresh) cache = buildBalanceReport();
  return cache;
}
