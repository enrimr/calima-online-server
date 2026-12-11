/**
 * Monstruos online: tipos y reparto por los mapas del mundo (ver scripts/buildWorld.js).
 *
 * Fuente de verdad en código: al arrancar, NPCManager sincroniza la colección `npcs`
 * (crea los tipos que falten y sustituye `spawnConfig.spawnMaps` de los hostiles), así
 * los puntos de aparición de la BD siguen siempre a los mapas actuales.
 *
 * Los puntos se calculan de forma determinista sobre casillas caminables, lejos de
 * portales, NPCs estáticos, la aparición del jugador y fuera de zonas seguras.
 */

import { applyMonsterBalance } from '../config/balance.js';

const enemy = (npcTypeId, name, description, body, level, hp, minHit, maxHit, defense, evasion, experience, gold, respawnTime, extra = {}) => ({
  npcTypeId, name, description, type: 'enemy',
  appearance: { body, head: 0, heading: 3 },
  stats: { level, hp, maxHp: hp, minHit, maxHit, defense, magicDefense: Math.floor(defense / 2), evasion },
  behavior: { hostile: true, attackable: true, movement: 'random', movementSpeed: 3000, attackRange: 1, chaseRange: 8, canSwim: false, canWalkOnLand: true },
  rewards: { experience, gold, items: [] },
  spawnConfig: { respawnTime, maxInstances: 60, spawnMaps: [] },
  abilities: { canPoison: false, poisonDamage: 0, canParalyze: false, spells: [], ...extra },
  sounds: { idle: 0, attack: 0, death: 0 },
  isActive: true
});
// Los números de cada enemy(...) son orientativos: los definitivos salen de config/balance.js

/**
 * Variantes más fuertes para las zonas nuevas. Reutilizan los cuerpos de los tipos base
 * (301 goblin, 302 araña, 303 lobo) para que web y Godot ya sepan dibujarlos.
 * Los tipos 1-3 (Goblin, Araña Gigante, Lobo Salvaje) y 100 (Sacerdote) vienen de seedNPCs.js.
 */
export const EXTRA_MONSTER_TYPES = [
  enemy(4, 'Goblin Bandido', 'Un goblin armado que asalta caminos y cuevas', 301, 7, 160, 10, 18, 6, 8, 180, 35, 25000),
  enemy(5, 'Lobo Sombrío', 'Un lobo enorme del bosque oscuro', 303, 10, 240, 14, 24, 8, 12, 260, 45, 25000),
  enemy(6, 'Araña de Cueva', 'Una araña venenosa que acecha en la oscuridad', 302, 12, 280, 16, 26, 9, 14, 320, 55, 25000, { canPoison: true, poisonDamage: 4 }),
  enemy(7, 'Orco Guerrero', 'Un orco curtido de las montañas', 301, 17, 420, 22, 34, 14, 10, 480, 80, 30000),
  enemy(8, 'Huargo de Montaña', 'Lobo gigante de las cumbres heladas', 303, 20, 520, 26, 40, 16, 16, 600, 95, 30000),
  enemy(9, 'Tejedora Abisal', 'Araña colosal de las mazmorras profundas', 302, 24, 700, 32, 48, 20, 18, 820, 130, 35000, { canPoison: true, poisonDamage: 8 }),
  enemy(10, 'Señor de la Guerra Orco', 'El caudillo que custodia la cima', 301, 28, 1100, 40, 60, 26, 14, 1400, 250, 60000),
  enemy(13, 'Monoloco', 'Un mono verde chiflado de brazos larguísimos que salta entre los árboles del bosque oscuro', 303, 13, 230, 8, 13, 8, 22, 210, 60, 25000),
  // Criaturas salvajes de los mapas (las mismas que tenía el cliente web en local, ver MONSTER_LOOKS)
  enemy(14, 'Slime', 'Una masa gelatinosa y saltarina, el primer rival de cualquier aventurero', 301, 2, 50, 4, 7, 1, 3, 15, 12, 15000),
  enemy(15, 'Murciélago', 'Revolotea en cuevas y criptas; muerde poco pero es muy rápido', 302, 7, 110, 5, 8, 4, 18, 70, 30, 20000),
  enemy(16, 'Oso Pardo', 'Un oso enorme que defiende su territorio en el bosque oscuro', 303, 11, 210, 8, 13, 10, 6, 190, 60, 25000),
  enemy(17, 'Troll de las Cavernas', 'Un troll corpulento que acecha en cuevas y criptas', 301, 14, 280, 9, 14, 12, 6, 250, 70, 30000),
  enemy(18, 'Cabra Montesa', 'Una cabra de cuernos afilados que embiste en los pasos de montaña', 303, 16, 260, 8, 14, 10, 16, 250, 60, 30000),
  enemy(19, 'Troll', 'Un troll salvaje que merodea por los caminos de montaña y el volcán', 301, 18, 330, 10, 16, 15, 8, 360, 80, 30000),
  enemy(20, 'Troll de Montaña', 'Un troll de piel pétrea que habita las mazmorras de la montaña', 301, 22, 380, 11, 18, 18, 10, 480, 90, 35000),
  enemy(21, 'Gigante de Montaña', 'Un gigante que lanza golpes devastadores en las alturas', 301, 23, 370, 12, 20, 18, 8, 540, 100, 40000),
  enemy(22, 'Gólem de Piedra', 'Un gólem de roca viva, lento pero durísimo', 301, 24, 410, 11, 18, 24, 4, 600, 100, 35000),
  enemy(23, 'Guardián Ancestral', 'Un antiguo guardián que protege lo más profundo de la montaña', 301, 28, 440, 12, 20, 24, 10, 800, 140, 45000),
  enemy(24, 'Dragón', 'Un dragón que anida en la cima de la montaña', 301, 30, 1150, 16, 26, 28, 12, 3500, 450, 120000),
  // Isla del Dragón (solo se llega navegando en barca)
  enemy(11, 'León Fiero', 'Un león enorme y feroz que caza en la Isla del Dragón', 303, 32, 950, 18, 30, 24, 22, 1800, 260, 45000),
  enemy(12, 'Gran Dragón Ancestral', 'Un dragón gigantesco que duerme en la guarida de ceniza de la isla', 301, 40, 4000, 30, 50, 34, 10, 12000, 2500, 300000)
];
EXTRA_MONSTER_TYPES.forEach(applyMonsterBalance);

/**
 * Fauna no hostil (animales de granja y del campo). No atacan por iniciativa propia,
 * pero si les pegas te devuelven el golpe (muy flojo). Pegarles dentro de una ciudad
 * (mapa con safeZone) sube la criminalidad: ver PASSIVE_CRIME_POINTS y server.js (attack_npc).
 * Los pájaros (flying) salen volando si te acercas y vuelven volando al rato.
 */
const critter = (npcTypeId, name, description, level, hp, minHit, maxHit, evasion, experience, respawnTime, extra = {}) => ({
  npcTypeId, name, description, type: 'animal',
  appearance: { body: 303, head: 0, heading: 3 },
  stats: { level, hp, maxHp: hp, minHit, maxHit, defense: 0, magicDefense: 0, evasion },
  behavior: {
    hostile: false, passive: true, retaliates: true, attackable: true,
    movement: 'random', movementSpeed: extra.movementSpeed || 4000, attackRange: 1, chaseRange: 4,
    canSwim: false, canWalkOnLand: true, flying: !!extra.flying
  },
  rewards: { experience, gold: 0, items: [] },
  spawnConfig: { respawnTime, maxInstances: 60, spawnMaps: [] },
  abilities: { canPoison: false, poisonDamage: 0, canParalyze: false, spells: [] },
  sounds: { idle: 0, attack: 0, death: 0 },
  isActive: true
});

export const PASSIVE_CREATURE_TYPES = [
  critter(30, 'Gallina', 'Una gallina que picotea el suelo; si la molestas te da un picotazo', 1, 12, 1, 1, 4, 2, 20000, { movementSpeed: 2500 }),
  critter(31, 'Pájaro', 'Un pajarillo que sale volando en cuanto te acercas y vuelve al rato', 1, 6, 1, 1, 20, 2, 25000, { flying: true, movementSpeed: 2000 }),
  critter(32, 'Gusano', 'Un gusano gordo que se arrastra por la tierra húmeda', 1, 5, 1, 1, 0, 1, 15000, { movementSpeed: 6000 }),
  critter(33, 'Oveja', 'Una oveja lanuda que pasta tranquila', 2, 25, 1, 2, 2, 4, 25000),
  critter(34, 'Vaca', 'Una vaca grande y pacífica; si la enfadas da un cabezazo', 3, 45, 1, 3, 1, 6, 30000, { movementSpeed: 5000 }),
  critter(35, 'Caballo', 'Un caballo que trota libre por los prados; cocea si lo atacas', 3, 40, 2, 3, 8, 6, 30000, { movementSpeed: 3000 })
];

/** Puntos de criminalidad por golpear / matar a un animal dentro de una ciudad */
export const PASSIVE_CRIME_POINTS = { attack: 2, kill: 5 };

/** Criminalidad que gana quien golpea un NPC: solo animales pacíficos en una ciudad */
export function passiveCrimePoints(npcType, inSafeZone, killed) {
  if (!inSafeZone || !npcType?.behavior?.passive) return 0;
  return PASSIVE_CRIME_POINTS.attack + (killed ? PASSIVE_CRIME_POINTS.kill : 0);
}

/**
 * Dibujo que deben usar los clientes (campo `look` en npc_spawned / npc_respawned / listas).
 * Web y Godot eligen el dibujo por este campo, no por número de tipo ni por nombre.
 */
export const MONSTER_LOOKS = {
  1: 'goblin', 2: 'spider', 3: 'wolf',
  4: 'bandit', 5: 'wolf', 6: 'spider', 7: 'orc', 8: 'wolf', 9: 'spider', 10: 'orc',
  11: 'lion', 12: 'great_dragon', 13: 'monoloco',
  14: 'slime', 15: 'bat', 16: 'bear', 17: 'cave_troll', 18: 'mountain_goat', 19: 'troll',
  20: 'mountain_troll', 21: 'mountain_giant', 22: 'cave_golem', 23: 'ancient_guardian', 24: 'dragon',
  30: 'chicken', 31: 'bird', 32: 'worm', 33: 'sheep', 34: 'cow', 35: 'horse',
  100: 'priest'
};
const LOOK_BY_BODY = { 301: 'goblin', 302: 'spider', 303: 'wolf' };

/** @returns {string|null} dibujo del tipo de NPC (por id; si no, por cuerpo base) */
export function getMonsterLook(npcType) {
  if (!npcType) return null;
  if (npcType.look) return npcType.look;
  return MONSTER_LOOKS[npcType.npcTypeId] ||
    LOOK_BY_BODY[npcType.appearance && npcType.appearance.body] || null;
}

/** mapId -> [[npcTypeId, cantidad], ...] (progresión de nivel siguiendo el camino del mundo) */
export const SPAWN_TABLE = {
  training_fields:      [[1, 6], [3, 2], [14, 8]],
  forest_outskirts_2:   [[1, 4], [3, 4], [14, 6]],
  forest_outskirts_1:   [[3, 4], [2, 3], [1, 2], [14, 6]],
  forest_outskirts_3:   [[3, 4], [4, 3]],
  bandit_cave:          [[4, 7], [2, 2], [15, 6]],
  dark_forest_south:    [[5, 4], [2, 4]],
  dark_forest_center:   [[5, 4], [6, 3], [16, 4]],
  dark_forest_east:     [[5, 4], [6, 4], [13, 4]],
  forest_cave:          [[6, 7], [5, 2], [15, 8], [17, 2]],
  dark_forest_north:    [[5, 4], [6, 3], [7, 1], [16, 5]],
  forest_crypt:         [[7, 4], [6, 3], [17, 3], [15, 6]],
  mountain_pass_lower:  [[7, 5], [8, 2], [18, 8], [19, 2]],
  mountain_pass_middle: [[7, 4], [8, 3], [18, 6], [19, 3]],
  mountain_pass_upper:  [[8, 4], [7, 3], [19, 4], [21, 1]],
  mountain_dungeon:     [[8, 4], [9, 3], [20, 6], [22, 4]],
  mountain_dungeon_deep:[[9, 5], [8, 2], [22, 5], [20, 4], [23, 1]],
  mountain_peak:        [[9, 3], [8, 2], [10, 1], [21, 3], [23, 2], [24, 1]],
  sunny_coast:          [[1, 4], [3, 3], [14, 6]],
  desert_ruins:         [[4, 4], [2, 3], [3, 2]],
  volcano_crater:       [[7, 4], [8, 3], [19, 4], [21, 1]],
  dragon_isle:          [[11, 6], [12, 1]]
};

/**
 * mapId -> [[npcTypeId, cantidad], ...] de fauna pacífica. Las ciudades tienen granja
 * (gallinas, ovejas, vacas, caballos) y pájaros; el campo, prados con ganado y gusanos;
 * los bosques, pájaros y gusanos. Nada en cuevas, mazmorras ni cumbres.
 */
export const PASSIVE_SPAWN_TABLE = {
  newbie_city:          [[30, 5], [31, 4], [33, 3], [34, 2], [35, 2]],
  mountain_city:        [[30, 3], [31, 3], [33, 3], [35, 2]],
  training_fields:      [[31, 3], [32, 3], [33, 2]],
  forest_outskirts_1:   [[31, 3], [32, 3], [34, 2], [35, 2]],
  forest_outskirts_2:   [[31, 3], [32, 3], [33, 3], [30, 2]],
  forest_outskirts_3:   [[31, 3], [32, 2], [35, 2]],
  dark_forest_south:    [[31, 3], [32, 3]],
  dark_forest_center:   [[31, 2], [32, 3]],
  dark_forest_east:     [[31, 2], [32, 2]],
  dark_forest_north:    [[31, 2], [32, 2]],
  sunny_coast:          [[31, 4], [30, 2], [35, 2]],
  mountain_pass_lower:  [[31, 2], [33, 3]],
  mountain_pass_middle: [[31, 2]],
  desert_ruins:         [[31, 2], [32, 2]]
};

const MIN_DIST_POI = 5;   // casillas libres alrededor de portales/NPCs/aparición del jugador
const MIN_DIST_SPAWN = 3; // separación entre monstruos

function hashSeed(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function rng(seed) {
  let s = seed || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * Puntos de aparición deterministas para un mapa.
 * @param {string} mapId
 * @param {object} map  JSON del mapa (layers, portals, npcs, playerSpawn, safeZone)
 * @param {(mapId:string,x:number,y:number)=>boolean} isWalkable
 * @param {number} count
 */
export function computeSpawnPoints(mapId, map, isWalkable, count, { allowSafeZone = false, seedSuffix = '' } = {}) {
  if (!map || (map.safeZone === true && !allowSafeZone) || count <= 0) return [];
  const base = map.layers?.base || [];
  const h = base.length, w = base[0]?.length || 0;
  const roofs = Array.isArray(map.layers?.roofs) ? map.layers.roofs : [];
  const pois = [
    ...(map.portals || []).map(p => ({ x: p.x, y: p.y })),
    ...(map.npcs || []).map(n => ({ x: n.x, y: n.y })),
    ...(map.treasures || []).map(t => ({ x: t.x, y: t.y })),
    ...(map.playerSpawn ? [map.playerSpawn] : [])
  ].filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));

  const candidates = [];
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (!isWalkable(mapId, x, y)) continue;
      // La fauna no aparece dentro de las casas (casillas con tejado)
      if (allowSafeZone && roofs[y]?.[x]) continue;
      const p = { x, y };
      if (pois.some(q => cheb(p, q) < MIN_DIST_POI)) continue;
      candidates.push(p);
    }
  }
  const rand = rng(hashSeed(mapId + seedSuffix));
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const out = [];
  for (const minDist of [MIN_DIST_SPAWN, 1]) {
    for (const c of candidates) {
      if (out.length >= count) return out;
      if (out.some(o => cheb(o, c) < minDist)) continue;
      out.push(c);
    }
  }
  return out;
}

/**
 * Construye spawnMaps por tipo: npcTypeId -> [{ mapId, spawnPoints, maxInMap }]
 * @param {(mapId:string)=>object|null} getMap
 * @param {(mapId:string,x:number,y:number)=>boolean} isWalkable
 */
export function buildSpawnMaps(getMap, isWalkable) {
  const byType = new Map();
  addSpawns(byType, SPAWN_TABLE, getMap, isWalkable, {});
  // Fauna pacífica: también en ciudades, con otra semilla para no pisar a los monstruos
  addSpawns(byType, PASSIVE_SPAWN_TABLE, getMap, isWalkable, { allowSafeZone: true, seedSuffix: ':fauna' });
  return byType;
}

function addSpawns(byType, table, getMap, isWalkable, opts) {
  for (const [mapId, entries] of Object.entries(table)) {
    const map = getMap(mapId);
    if (!map) continue;
    const total = entries.reduce((s, [, n]) => s + n, 0);
    const points = computeSpawnPoints(mapId, map, isWalkable, total, opts);
    let i = 0;
    for (const [typeId, n] of entries) {
      const spawnPoints = points.slice(i, i + n);
      i += n;
      if (!spawnPoints.length) continue;
      if (!byType.has(typeId)) byType.set(typeId, []);
      byType.get(typeId).push({ mapId, spawnPoints, maxInMap: spawnPoints.length });
    }
  }
}
