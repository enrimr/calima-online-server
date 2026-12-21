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

/** Ficha completa de los tres enemigos base (antes solo estaba en scripts/seedNPCs.js) */
export const BASE_MONSTER_TYPES = [
  enemy(1, 'Goblin', 'Un pequeño y malicioso goblin', 301, 1, 50, 3, 8, 2, 5, 50, 10, 15000),
  enemy(2, 'Araña Gigante', 'Una araña venenosa de gran tamaño', 302, 3, 80, 5, 12, 3, 8, 120, 25, 20000, { canPoison: true, poisonDamage: 5 }),
  enemy(3, 'Lobo Salvaje', 'Un lobo feroz que caza en manada', 303, 2, 60, 4, 10, 2, 10, 80, 15, 18000)
];
Object.assign(BASE_MONSTER_TYPES[1].behavior, { movement: 'chase', movementSpeed: 2500, chaseRange: 10 });
Object.assign(BASE_MONSTER_TYPES[2].behavior, { movement: 'chase', movementSpeed: 2000, chaseRange: 12 });
for (const def of BASE_MONSTER_TYPES) {
  def.spawnConfig.maxInstances = { 1: 20, 2: 15, 3: 18 }[def.npcTypeId];
}
BASE_MONSTER_TYPES.forEach(applyMonsterBalance);

/**
 * Variantes más fuertes para las zonas nuevas. Reutilizan los cuerpos de los tipos base
 * (301 goblin, 302 araña, 303 lobo) para que web y Godot ya sepan dibujarlos.
 * El 100 (Sacerdote) viene de seedNPCs.js.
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
  enemy(24, 'Dragón', 'Un dragón que anida en la cima de la montaña y escupe fuego a distancia', 301, 30, 1500, 18, 30, 30, 12, 4500, 600, 120000),
  // Nuevos enemigos (ver MONSTER_LOOKS para el dibujo)
  enemy(31, 'Esqueleto', 'Huesos animados que custodian criptas y mazmorras con una espada oxidada', 301, 15, 270, 9, 15, 12, 8, 260, 65, 30000),
  enemy(32, 'Escorpión Gigante', 'Un escorpión del tamaño de un perro que acecha bajo la arena; su aguijón envenena', 302, 6, 140, 5, 9, 7, 6, 75, 40, 25000, { canPoison: true, poisonDamage: 3 }),
  enemy(33, 'Cangrejo Gigante', 'Un cangrejo de caparazón duro que pellizca a quien pisa su playa', 302, 3, 95, 5, 8, 5, 4, 38, 26, 18000),
  enemy(34, 'Elemental de Hielo', 'Un espíritu de escarcha que flota por las cumbres heladas', 302, 26, 470, 12, 20, 22, 14, 700, 120, 40000),
  enemy(35, 'Demonio de Lava', 'Un demonio alado que surge de los ríos de lava del volcán', 301, 21, 360, 11, 18, 17, 12, 470, 90, 35000),
  enemy(36, 'Dragoncillo', 'Una cría de dragón, rápida y rabiosa, que ya escupe pequeñas llamaradas', 301, 25, 420, 11, 19, 20, 16, 640, 110, 40000),
  // Fauna canaria: el lagarto gigante (El Hierro, La Gomera, Tenerife) es lento pero muy duro
  enemy(38, 'Lagarto Gigante', 'Un lagarto canario enorme y lento que toma el sol en barrancos y laderas; muerde fuerte', 303, 14, 300, 8, 14, 16, 4, 240, 55, 30000),
  // Jefes guanches del Tubo Volcánico de Echeyde
  enemy(41, 'Tibicena', 'Perro demoníaco de pelo negro y ojos rojos, siervo de Guayota, que salta desde la oscuridad del tubo', 303, 24, 1300, 14, 24, 22, 18, 3600, 600, 150000),
  enemy(42, 'Guayota', 'El demonio del volcán de la leyenda guanche, encerrado en las entrañas del Echeyde; hace brotar la lava a su alrededor', 301, 28, 2600, 18, 30, 28, 8, 9000, 1600, 240000),
  enemy(37, 'Dragón de Magma', 'Un dragón de escamas negras y venas de lava que domina el cráter del volcán', 301, 34, 2000, 20, 32, 30, 10, 7000, 1200, 180000),
  // Isla del Dragón (solo se llega navegando en barca)
  enemy(11, 'León Fiero', 'Un león enorme y feroz que caza en la Isla del Dragón', 303, 32, 950, 18, 30, 24, 22, 1800, 260, 45000),
  enemy(12, 'Gran Dragón Ancestral', 'Un dragón gigantesco que duerme en la guarida de ceniza de la isla; su aliento abrasa a distancia', 301, 40, 5500, 34, 56, 36, 10, 16000, 3500, 300000)
];
EXTRA_MONSTER_TYPES.forEach(applyMonsterBalance);

/**
 * Animales no hostiles (fauna de ambiente). No atacan por iniciativa propia, pero si les
 * pegas te devuelven el golpe (muy flojo). Atacarlos dentro de una ciudad (mapa safeZone)
 * sube la criminalidad (ver ANIMAL_CRIME). Los pájaros (`flies`) salen volando cuando
 * alguien se acerca o les pega, y aterrizan en otro punto del mapa.
 */
const animal = (npcTypeId, name, description, level, hp, minHit, maxHit, defense, evasion, experience, movementSpeed, extra = {}) => ({
  npcTypeId, name, description, type: 'animal',
  appearance: { body: 303, head: 0, heading: 3 },
  stats: { level, hp, maxHp: hp, minHit, maxHit, defense, magicDefense: 0, evasion },
  behavior: { hostile: false, attackable: true, animal: true, retaliates: true, flies: false,
    movement: 'random', movementSpeed, attackRange: 1, chaseRange: 4, canSwim: false, canWalkOnLand: true, ...extra },
  rewards: { experience, gold: 0, items: [] },
  spawnConfig: { respawnTime: 30000, maxInstances: 40, spawnMaps: [] },
  abilities: { canPoison: false, poisonDamage: 0, canParalyze: false, spells: [] },
  sounds: { idle: 0, attack: 0, death: 0 },
  isActive: true
});

export const ANIMAL_TYPES = [
  animal(25, 'Caballo', 'Un caballo tranquilo que pasta en prados y caminos; si le molestas, cocea', 3, 60, 1, 3, 2, 10, 6, 3500),
  animal(26, 'Gallina', 'Una gallina que picotea el suelo de granjas y ciudades', 1, 12, 1, 1, 0, 8, 1, 2200),
  animal(27, 'Pájaro', 'Un pajarillo que picotea semillas y sale volando si te acercas', 1, 8, 1, 1, 0, 30, 1, 2600, { flies: true }),
  animal(28, 'Gusano', 'Un gusano gordo que asoma de la tierra húmeda', 1, 6, 1, 1, 0, 0, 1, 5000),
  animal(29, 'Vaca', 'Una vaca pacífica que rumia en los pastos', 2, 45, 1, 2, 2, 2, 4, 4500),
  animal(30, 'Oveja', 'Una oveja lanuda que bala y pasta en el campo', 2, 30, 1, 2, 1, 4, 3, 4000),
  animal(39, 'Cabra Majorera', 'Una cabra de Fuerteventura de pelaje pinto que ramonea entre tabaibas', 2, 35, 1, 2, 1, 8, 3, 3200),
  animal(40, 'Camello', 'Un dromedario canario de paso tranquilo, acostumbrado a las dunas y al malpaís', 4, 60, 1, 3, 3, 4, 7, 4200),
  // 🌊 Criaturas marinas: solo aparecen y se mueven por casillas de agua (behavior.aquatic)
  animal(43, 'Caballito de mar', 'Un caballito de mar enorme que cabalga las olas; solo un tritón sabe domarlo y montarlo', 3, 50, 1, 3, 2, 12, 6, 2600, { aquatic: true, canSwim: true, canWalkOnLand: false }),
  animal(44, 'Medusa', 'Una medusa translúcida que brilla bajo el agua; si la tocas, pica', 2, 25, 1, 3, 0, 6, 4, 3400, { aquatic: true, canSwim: true, canWalkOnLand: false, tameable: false }),
  animal(45, 'Tortuga marina', 'Una tortuga boba que nada despacio entre las olas', 3, 55, 1, 2, 5, 2, 6, 4800, { aquatic: true, canSwim: true, canWalkOnLand: false, tameable: false })
];

/** ¿Vive en el agua? (solo pisa casillas de agua, nunca tierra) */
export const isAquaticType = (npcType) => !!(npcType && npcType.behavior && npcType.behavior.aquatic);

/** mapId -> [[npcTypeId, cantidad], ...] de criaturas marinas (43 caballito de mar, 44 medusa, 45 tortuga) */
export const SEA_SPAWN_TABLE = {
  sunny_coast:       [[43, 3], [44, 3], [45, 2]],
  dragon_isle:       [[44, 4], [45, 2], [43, 2]],
  maspalomas_dunes:  [[43, 2], [44, 2], [45, 2]],
  fields_coast_road: [[43, 2], [44, 2], [45, 1]],
  fields_far_west:   [[43, 1], [44, 2], [45, 2]],
  fields_mill:       [[43, 1], [44, 2]]
};

/** Criminalidad por atacar a un animal dentro de una ciudad (por golpe y extra si muere) */
export const ANIMAL_CRIME = { perHit: 2, perKill: 5 };

/** Puntos de criminalidad que gana quien golpea a un animal; 0 fuera de ciudad o si no es animal */
export function animalCrimePoints(npcType, inCity, died) {
  if (!inCity || !npcType || !npcType.behavior || !npcType.behavior.animal) return 0;
  return ANIMAL_CRIME.perHit + (died ? ANIMAL_CRIME.perKill : 0);
}

/** Tipos que reparte buildSpawnMaps (monstruos + animales) */
export const isSpawnedType = (npcType) => !!(npcType && npcType.behavior &&
  (npcType.behavior.hostile || npcType.behavior.animal));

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
  31: 'skeleton', 32: 'scorpion', 33: 'crab', 34: 'elemental', 35: 'demon', 36: 'wyrmling', 37: 'magma_dragon',
  38: 'giant_lizard', 39: 'majorera_goat', 40: 'camel', 41: 'tibicena', 42: 'guayota',
  25: 'horse', 26: 'chicken', 27: 'bird', 28: 'worm', 29: 'cow', 30: 'sheep',
  43: 'seahorse', 44: 'jellyfish', 45: 'sea_turtle',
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

/**
 * Variantes de aspecto por dibujo: cada ejemplar de caballo tiene un pelaje y cada pájaro un color.
 * La variante sale del instanceId (FNV-1a), así que es la misma para todos los jugadores,
 * en web y en Godot, y se mantiene al reaparecer. Los clientes la reciben en el campo `variant`.
 */
export const LOOK_VARIANTS = { horse: 6, bird: 7 };

export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** @returns {number|null} índice de variante (0..n-1) o null si el dibujo no tiene variantes */
export function getLookVariant(look, instanceId) {
  const n = LOOK_VARIANTS[look];
  if (!n || instanceId == null) return null;
  return hashString(instanceId) % n;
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
  forest_crypt:         [[7, 4], [6, 3], [17, 3], [15, 6], [31, 5]],
  mountain_pass_lower:  [[7, 5], [8, 2], [18, 8], [19, 2]],
  mountain_pass_middle: [[7, 4], [8, 3], [18, 6], [19, 3]],
  mountain_pass_upper:  [[8, 4], [7, 3], [19, 4], [21, 1], [34, 2]],
  mountain_dungeon:     [[8, 4], [9, 3], [20, 6], [22, 4], [31, 3]],
  mountain_dungeon_deep:[[9, 5], [8, 2], [22, 5], [20, 4], [23, 1]],
  mountain_peak:        [[9, 3], [8, 2], [10, 1], [21, 3], [23, 2], [24, 1], [34, 3], [36, 2]],
  sunny_coast:          [[1, 4], [3, 3], [14, 6], [33, 6]],
  desert_ruins:         [[4, 4], [2, 3], [3, 2], [32, 5]],
  volcano_crater:       [[7, 4], [8, 3], [19, 4], [21, 1], [35, 4], [36, 3], [37, 1]],
  dragon_isle:          [[11, 6], [12, 1], [36, 4]],
  lava_tube:            [[35, 4], [19, 3], [38, 3], [41, 1], [42, 1]],
  // Mapas intermedios inspirados en Canarias
  tamadaba_pines:       [[3, 4], [2, 3], [4, 2], [14, 4]],
  maspalomas_dunes:     [[4, 4], [2, 3], [14, 4], [32, 3], [38, 2]],
  garajonay_forest:     [[6, 3], [5, 3], [13, 3], [16, 3], [38, 1]],
  roque_nublo:          [[5, 3], [16, 4], [18, 5], [7, 2], [38, 2]],
  masca_ravine:         [[7, 4], [18, 6], [19, 2], [35, 2], [38, 4]],
  // Campos alrededor de Ullathorpe (anillo 1: novatos; anillo 2 y llanos del sur: algo más duros;
  // los bosquetes tienen lobos y arañas y las calas de la costa, cangrejos)
  fields_west:          [[14, 6], [1, 2]],
  fields_northwest:     [[14, 6], [1, 2]],
  fields_north:         [[14, 6], [1, 2]],
  fields_farms:         [[14, 6], [1, 2]],
  fields_south:         [[14, 6], [1, 2]],
  fields_brook:         [[14, 6], [1, 2]],
  fields_far_west:      [[33, 4], [14, 4], [1, 2]],
  fields_wheat:         [[14, 4], [1, 3], [3, 2]],
  fields_heath:         [[3, 3], [2, 2], [14, 4]],
  fields_mill:          [[33, 3], [14, 4], [1, 3]],
  fields_high_pasture:  [[3, 4], [2, 3], [14, 3]],
  fields_vineyard:      [[14, 4], [1, 3], [3, 2]],
  fields_east_pasture:  [[3, 4], [2, 3], [14, 3]],
  fields_dryland:       [[3, 3], [1, 3], [32, 1], [14, 3]],
  fields_arenaria:      [[3, 3], [1, 3], [32, 1], [14, 3]],
  fields_tuneras:       [[3, 3], [1, 3], [32, 1], [14, 3]],
  fields_ruins_road:    [[3, 3], [1, 3], [32, 1], [14, 3]],
  fields_coast_road:    [[33, 4], [1, 3], [14, 3]]
};

/**
 * mapId -> [[npcTypeId, cantidad], ...] de animales (25 caballo, 26 gallina, 27 pájaro,
 * 28 gusano, 29 vaca, 30 oveja). Granjas y prados junto a las ciudades, gallinas y pájaros
 * en las ciudades, gusanos en tierra húmeda; nada en cuevas ni mazmorras.
 */
export const ANIMAL_SPAWN_TABLE = {
  newbie_city:          [[26, 5], [27, 4], [25, 2]],
  mountain_city:        [[26, 3], [27, 3], [30, 2]],
  desert_city:          [[26, 3], [25, 2], [39, 3], [40, 2]],
  elf_village:          [[27, 5], [30, 2]],
  training_fields:      [[29, 3], [30, 4], [25, 2], [27, 3], [28, 3]],
  forest_outskirts_1:   [[27, 3], [28, 3], [30, 2]],
  forest_outskirts_2:   [[29, 3], [25, 2], [26, 3], [27, 2]],
  forest_outskirts_3:   [[27, 3], [28, 2]],
  dark_forest_south:    [[27, 3], [28, 3]],
  sunny_coast:          [[27, 4], [26, 2], [25, 2]],
  mountain_pass_lower:  [[30, 4], [27, 2]],
  mountain_pass_middle: [[30, 3]],
  desert_ruins:         [[25, 2], [28, 2]],
  tamadaba_pines:       [[27, 4], [28, 2]],
  garajonay_forest:     [[27, 5], [28, 3]],
  roque_nublo:          [[30, 3], [27, 2], [39, 2]],
  maspalomas_dunes:     [[40, 3], [39, 2]],
  masca_ravine:         [[30, 4], [26, 2], [39, 4]],
  // Campos de Ullathorpe: vacas, ovejas, caballos y aves de granja
  fields_west:          [[29, 3], [30, 3], [27, 2]],
  fields_northwest:     [[30, 4], [25, 2], [28, 2]],
  fields_north:         [[26, 4], [29, 2], [27, 2]],
  fields_farms:         [[25, 3], [30, 2], [28, 2]],
  fields_south:         [[29, 3], [30, 3], [27, 2]],
  fields_brook:         [[30, 4], [25, 2], [28, 2]],
  fields_far_west:      [[27, 4], [30, 2], [26, 2]],
  fields_wheat:         [[25, 3], [30, 2], [28, 2]],
  fields_heath:         [[27, 3], [30, 3], [28, 2]],
  fields_mill:          [[27, 4], [30, 3], [25, 1]],
  fields_high_pasture:  [[27, 4], [28, 2], [25, 1]],
  fields_vineyard:      [[25, 3], [30, 2], [28, 2]],
  fields_east_pasture:  [[27, 4], [28, 2], [25, 1]],
  fields_dryland:       [[30, 4], [25, 2], [28, 2], [39, 3], [40, 1]],
  fields_arenaria:      [[26, 4], [29, 2], [27, 2], [40, 2]],
  fields_tuneras:       [[25, 3], [30, 2], [28, 2], [39, 2], [40, 2]],
  fields_ruins_road:    [[29, 3], [30, 3], [27, 2]],
  fields_coast_road:    [[27, 4], [29, 2], [26, 2]]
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
export function computeSpawnPoints(mapId, map, isWalkable, count, { allowSafeZone = false, minDistPoi = MIN_DIST_POI } = {}) {
  if (!map || (map.safeZone === true && !allowSafeZone) || count <= 0) return [];
  const base = map.layers?.base || [];
  const h = base.length, w = base[0]?.length || 0;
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
      const p = { x, y };
      if (pois.some(q => cheb(p, q) < minDistPoi)) continue;
      candidates.push(p);
    }
  }
  const rand = rng(hashSeed(mapId));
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
export function buildSpawnMaps(getMap, isWalkable, isWater = null) {
  const byType = new Map();
  const add = (typeId, mapId, spawnPoints) => {
    if (!spawnPoints.length) return;
    if (!byType.has(typeId)) byType.set(typeId, []);
    byType.get(typeId).push({ mapId, spawnPoints, maxInMap: spawnPoints.length });
  };
  // 🌊 Criaturas marinas: sus puntos salen solo de casillas de agua
  if (isWater) for (const [mapId, entries] of Object.entries(SEA_SPAWN_TABLE)) {
    const map = getMap(mapId);
    if (!map) continue;
    const total = entries.reduce((s, [, n]) => s + n, 0);
    const points = computeSpawnPoints('sea:' + mapId, map, (m, x, y) => isWater(mapId, x, y), total, { allowSafeZone: true, minDistPoi: 2 });
    let i = 0;
    for (const [typeId, n] of entries) { add(typeId, mapId, points.slice(i, i + n)); i += n; }
  }
  const mapIds = new Set([...Object.keys(SPAWN_TABLE), ...Object.keys(ANIMAL_SPAWN_TABLE)]);
  for (const mapId of mapIds) {
    const map = getMap(mapId);
    if (!map) continue;
    // Monstruos primero (mismos puntos que antes) y luego animales
    const monsters = SPAWN_TABLE[mapId] || [];
    const entries = [...monsters, ...(ANIMAL_SPAWN_TABLE[mapId] || [])];
    const total = entries.reduce((s, [, n]) => s + n, 0);
    // Mapas solo con animales (ciudades): se permite la zona segura y se acercan más a los NPCs
    const onlyAnimals = monsters.length === 0;
    const points = computeSpawnPoints(mapId, map, isWalkable, total,
      onlyAnimals ? { allowSafeZone: true, minDistPoi: 3 } : {});
    let i = 0;
    for (const [typeId, n] of entries) {
      const spawnPoints = points.slice(i, i + n);
      i += n;
      if (!spawnPoints.length) continue;
      if (!byType.has(typeId)) byType.set(typeId, []);
      byType.get(typeId).push({ mapId, spawnPoints, maxInMap: spawnPoints.length });
    }
  }
  return byType;
}
