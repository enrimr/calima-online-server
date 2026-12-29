/**
 * Equilibrio de juego: combates a nivel de diseño, progresión y economía (systems/BalanceSim.js).
 * Ejecutar: node src/tests/testBalance.js
 */
import assert from 'assert';
import { MONSTER_BALANCE, applyMonsterBalance, armorReduction, applyArmor, playerMeleeDamage, MAX_ARMOR_REDUCTION } from '../config/balance.js';
import { EXPERIENCE_TABLE } from '../config/experienceTable.js';
import { EXTRA_MONSTER_TYPES, SPAWN_TABLE } from '../data/onlineSpawns.js';
import { fightStats, simulateRun, SIM_CLASSES } from '../systems/BalanceSim.js';
import { CLASS_START_STATS, CLASS_LEVEL_MODS, CLASS_ALIASES, resolveClass, classMaxStats } from '../config/classes.js';
import { spellDamage, applyNpcDefense, npcMissChance, NPC_DEFENSE } from '../config/balance.js';
import { CLASS_STARTING_KITS, startingInventory, startingEquipment } from '../config/startingKits.js';
import { CLASS_PLAYSTYLE } from '../systems/BalanceSim.js';
// Clases frágiles a propósito (Trampantojo): no entran en los objetivos de equilibrio
const BALANCED_CLASSES = SIM_CLASSES.filter(c => !CLASS_PLAYSTYLE[c].fragile);
import { GAME_CONFIG } from '../config/gameConfig.js';
import { MONSTER_LOOKS as LOOKS_BOSS, SPAWN_TABLE as SPAWNS_BOSS } from '../data/onlineSpawns.js';
import { DRAGON_BREATH, canBreathe, breathDamage, breathAbility } from '../config/balance.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`✅ ${name}`); };

test('todos los monstruos del reparto tienen equilibrio definido', () => {
  for (const entries of Object.values(SPAWN_TABLE)) for (const [id] of entries) assert(MONSTER_BALANCE[id], `falta tipo ${id}`);
  for (const t of EXTRA_MONSTER_TYPES) {
    const b = MONSTER_BALANCE[t.npcTypeId];
    assert.strictEqual(t.stats.hp, b.hp); assert.strictEqual(t.stats.maxHp, b.hp);
    assert.strictEqual(t.rewards.experience, b.experience); assert.strictEqual(t.rewards.gold, b.gold);
  }
  const goblin = applyMonsterBalance({ npcTypeId: 1, stats: { hp: 1 }, rewards: { items: [1] } });
  assert.strictEqual(goblin.stats.hp, MONSTER_BALANCE[1].hp);
  assert.deepStrictEqual(goblin.rewards.items, [1]);
});

test('cada zona normal cuesta 10-40% de vida con espada a su nivel y nunca mata', () => {
  for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss || m.hardZone) continue; // hardZone: Isla del Dragón, más dura a propósito
    const r = fightStats({ level: m.designLevel, typeId: Number(id), weapon: 'SWORD' });
    assert.strictEqual(r.winRate, 1, `tipo ${id} mata al jugador`);
    assert(r.hpLossPct >= 10 && r.hpLossPct <= 40, `tipo ${id}: ${r.hpLossPct.toFixed(1)}%`);
  }
});

test('Isla del Dragón: el león es muy duro pero vencible a su nivel con buen equipo', () => {
  const r = fightStats({ level: 32, typeId: 11, weapon: 'SWORD_IRON', equipment: { shield: 'SHIELD', helmet: 'HELMET_LEATHER', armor: 'ARMOR_LEATHER' } });
  assert.strictEqual(r.winRate, 1, `${r.winRate}`);
});

test('el jefe es duro pero vencible con buen equipo', () => {
  const r = fightStats({ level: 28, typeId: 10, weapon: 'SWORD_IRON', equipment: { shield: 'SHIELD', helmet: 'HELMET_LEATHER', armor: 'ARMOR_LEATHER' } });
  assert.strictEqual(r.winRate, 1);
  // Con la Fuerza en el daño (guerrero nivel 28: +29) el jefe cae antes: ~31% de vida
  assert(r.hpLossPct >= 25 && r.hpLossPct <= 80, `${r.hpLossPct}`);
});

test('las armas y armaduras ayudan', () => {
  const fixed = () => 0;
  assert(playerMeleeDamage(5, 'SWORD_IRON', fixed) > playerMeleeDamage(5, 'SWORD', fixed));
  assert(playerMeleeDamage(5, 'SWORD', fixed) > playerMeleeDamage(5, null, fixed));
  assert.strictEqual(armorReduction({ shield: 'SHIELD', armor: 'ARMOR_PLATE_GOLD', helmet: 'HELMET_GOLD', weapon: 'SWORD' }), 35);
  assert.strictEqual(armorReduction({ a: 'ARMOR_PLATE_GOLD', b: 'HELMET_GOLD', c: 'SHIELD_IRON', d: 'ARMOR_PLATE' }), MAX_ARMOR_REDUCTION);
  assert.strictEqual(applyArmor(10, null), 10);
  assert.strictEqual(applyArmor(1, { armor: 'ARMOR_PLATE_GOLD' }), 1);
});

test('tabla de EXP creciente', () => {
  for (let l = 3; l <= 50; l++) assert(EXPERIENCE_TABLE[l] > EXPERIENCE_TABLE[l - 1], `nivel ${l}`);
});

test('partida simulada: progresión y economía', () => {
  const { stats, levels } = simulateRun({ targetLevel: 28 });
  assert.strictEqual(stats.deaths, 0);
  const at = l => levels.find(x => x.level === l);
  for (const l of levels) assert(l.kills >= 4 && l.kills <= 60, `nivel ${l.level}: ${l.kills} combates`);
  assert(at(10).totalMinutes >= 20 && at(10).totalMinutes <= 60, `nivel 10 en ${at(10).totalMinutes} min`);
  assert(at(28).totalMinutes / 60 >= 2 && at(28).totalMinutes / 60 <= 6, `nivel 28 en ${at(28).totalMinutes / 60} h`);
  assert(at(5).gear.includes('SWORD'), 'espada antes de nivel 5');
  assert(stats.potionGold / stats.earned < 0.5, 'las pociones se comen más de la mitad del oro');
  assert.strictEqual(stats.priestVisits, 0, 'el oro no alcanza para pociones');
});

test('todas las clases (web y Godot) tienen stats propios', () => {
  const web = ['guerrero', 'mago', 'clerigo', 'paladin', 'asesino', 'ladron', 'bandido', 'cazador', 'druida', 'bardo', 'trabajador', 'pirata'];
  for (const c of [...web, ...Object.keys(CLASS_ALIASES)]) {
    const k = resolveClass(c);
    assert(CLASS_START_STATS[k] && CLASS_LEVEL_MODS[k], `clase ${c}`);
    assert(c === 'guerrero' || c === 'warrior' || k !== 'guerrero', `${c} cae en guerrero`);
  }
  assert.strictEqual(resolveClass('desconocida'), 'guerrero');
  assert(classMaxStats('druida', 1).maxMana > classMaxStats('guerrero', 1).maxMana * 2);
  assert(classMaxStats('guerrero', 20).maxHp > classMaxStats('mago', 20).maxHp);
});

test('los hechizos escalan con el nivel', () => {
  const fixed = () => 0;
  assert.strictEqual(spellDamage('MAGIC_ARROW', 10, fixed), 8 + 30);
  assert.strictEqual(spellDamage('HEAL_WOUNDS', 10, fixed), null);
  assert.strictEqual(spellDamage('NOPE', 10, fixed), null);
});

test('los monstruos esquivan y se defienden (los hechizos no se esquivan)', () => {
  const st = { defense: 20, magicDefense: 10, evasion: 15 };
  assert.deepStrictEqual(applyNpcDefense(50, st, { level: 5, rand: () => 0 }), { damage: 0, missed: true });
  assert.deepStrictEqual(applyNpcDefense(50, st, { level: 5, rand: () => 0.99 }), { damage: 45, missed: false });
  assert.deepStrictEqual(applyNpcDefense(50, st, { level: 5, magic: true, rand: () => 0 }), { damage: 48, missed: false });
  assert.strictEqual(applyNpcDefense(1, st, { rand: () => 0.99 }).damage, 1, 'mínimo 1');
  assert.strictEqual(npcMissChance(15, 5), 0.10);
  assert.strictEqual(npcMissChance(15, 30), 0, 'a nivel alto no esquiva');
  assert.strictEqual(npcMissChance(99, 1), NPC_DEFENSE.MAX_MISS_PCT / 100);
});

test('partida simulada de cada clase: sin muertes y ritmo parecido al guerrero', () => {
  const hours = r => r.levels[r.levels.length - 1].totalMinutes / 60;
  const warrior = hours(simulateRun({ targetLevel: 28 }));
  for (const c of BALANCED_CLASSES) {
    const r = simulateRun({ targetLevel: 28, cls: c });
    assert.strictEqual(r.stats.deaths, 0, `${c} muere`);
    assert.strictEqual(r.stats.priestVisits, 0, `${c} sin oro para curarse`);
    assert(hours(r) <= warrior * 1.5, `${c}: ${hours(r).toFixed(1)} h frente a ${warrior.toFixed(1)} h del guerrero`);
    assert(r.stats.potionGold / r.stats.earned < 0.4, `${c}: pociones`);
  }
});

test('el Trampantojo es claramente más débil que el guerrero', () => {
  const warrior = simulateRun({ targetLevel: 10 });
  const tramp = simulateRun({ targetLevel: 10, cls: 'trampantojo' });
  assert(tramp.stats.deaths > warrior.stats.deaths, 'muere más');
  const lvl = 5, typeId = 1;
  assert(fightStats({ level: lvl, typeId, cls: 'trampantojo' }).winRate <= fightStats({ level: lvl, typeId, cls: 'guerrero' }).winRate);
});

test('cada clase pierde como mucho un 42% de vida por combate en su zona', () => {
  for (const c of BALANCED_CLASSES) for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss || m.hardZone) continue;
    const r = fightStats({ level: m.designLevel, typeId: Number(id), cls: c, weapon: 'SWORD', spells: ['MAGIC_ARROW', 'FIREBALL'] });
    assert.strictEqual(r.winRate, 1, `${c} pierde contra ${id}`);
    // 42%: con la Fuerza en el daño, las clases de poca Fuerza a espada (ladrón) rozan el 40%
    assert(r.hpLossPct <= 42, `${c} vs ${id}: ${r.hpLossPct.toFixed(1)}%`);
  }
});

// Ids de js/systems/ItemTypes.js del web que pueden darse al empezar
const WEB_ITEMS = new Set(['POTION_RED', 'POTION_BLUE', 'ARROW', 'AXE', 'PICKAXE', 'FISHING_ROD', 'SWORD', 'BOW',
  'SHIELD', 'ARMOR_LEATHER', 'ROBE_MAGE', 'HELMET_LEATHER', 'HOOD_MAGE']);
const HEAVY_ITEMS = ['SHIELD_IRON', 'ARMOR_PLATE', 'ARMOR_PLATE_GOLD', 'HELMET_FULL', 'HELMET_GOLD'];

test('cada clase tiene objetos de inicio válidos, equipados y sin equipo de hierro', () => {
  assert.deepStrictEqual(Object.keys(CLASS_STARTING_KITS).sort(), Object.keys(CLASS_START_STATS).sort());
  for (const c of Object.keys(CLASS_START_STATS)) {
    const inv = startingInventory(c, GAME_CONFIG.inventory.initialItems);
    const eq = startingEquipment(c);
    assert(inv.length > 0 && inv.length <= GAME_CONFIG.inventory.maxSlots, `${c}: ${inv.length} slots`);
    assert.deepStrictEqual(inv.map(i => i.slot), inv.map((_, i) => i + 1), `${c}: slots`);
    for (const i of inv) assert(WEB_ITEMS.has(i.itemId) && i.quantity > 0, `${c}: ${i.itemId}`);
    for (const id of Object.values(eq)) if (id) {
      assert(inv.some(i => i.itemId === id), `${c}: ${id} equipado pero no en el inventario`);
      assert(!HEAVY_ITEMS.includes(id), `${c}: ${id} es equipo avanzado`);
    }
    const style = CLASS_PLAYSTYLE[c].style;
    if (style === 'ranged') assert(eq.weapon === 'BOW' && inv.find(i => i.itemId === 'ARROW').quantity >= 100, `${c}: arco y flechas`);
    if (style === 'melee') assert(eq.weapon, `${c}: arma`);
    if (style === 'caster') assert(inv.some(i => i.itemId === 'POTION_BLUE'), `${c}: pociones de maná`);
    assert(inv.some(i => i.itemId === 'POTION_RED'), `${c}: pociones de vida`);
  }
  assert.deepStrictEqual(startingInventory('warrior')[0], { slot: 1, itemId: 'SWORD', quantity: 1 });
});

test('el kit de inicio ayuda sin acelerar la partida ni dar muertes', () => {
  for (const c of BALANCED_CLASSES) {
    const [bare, kit] = [false, true].map(k => simulateRun({ targetLevel: 28, cls: c, kit: k }));
    const h = r => r.levels[r.levels.length - 1].totalMinutes / 60;
    assert.strictEqual(kit.stats.deaths, 0, `${c}: muertes`);
    assert(h(kit) <= h(bare) + 0.05 && h(kit) >= h(bare) * 0.85, `${c}: ${h(bare).toFixed(2)} h -> ${h(kit).toFixed(2)} h`);
  }
});

test('los dragones escupen fuego a distancia con recarga', () => {
  for (const id of [12, 24, 36, 37]) assert(DRAGON_BREATH[id] && MONSTER_BALANCE[id], `dragón ${id} sin aliento`);
  assert(canBreathe(24, 4, 0, 10000));
  assert(!canBreathe(24, 6, 0, 10000), 'fuera de alcance');
  assert(!canBreathe(24, 2, 5000, 10000), 'en recarga');
  assert(canBreathe(24, 2, 1000, 10000));
  assert(!canBreathe(7, 1, 0, 10000), 'un orco no escupe fuego');
  assert.strictEqual(breathDamage(24, 18, 30, () => 0), Math.round(18 * DRAGON_BREATH[24].mult));
  assert.strictEqual(breathDamage(7, 9, 15, () => 0), 9);
});

test('Tibicena y Guayota son jefes con ataque propio', () => {
  assert(MONSTER_BALANCE[41].boss && MONSTER_BALANCE[42].boss);
  assert.strictEqual(breathAbility(41), 'shadow_leap');
  assert.strictEqual(breathAbility(42), 'lava_eruption');
  assert.strictEqual(breathAbility(24), 'fire_breath');
  assert(DRAGON_BREATH[42].aoe > 0, 'la erupción de Guayota es en área');
  assert.strictEqual(LOOKS_BOSS[41], 'tibicena');
  assert.strictEqual(LOOKS_BOSS[42], 'guayota');
  for (const id of [41, 42]) assert(SPAWNS_BOSS.lava_tube.some(([t, n]) => t === id && n === 1));
});

test('los dragones jefe son más duros que antes pero vencibles con buen equipo', () => {
  const gold = { shield: 'SHIELD_IRON', helmet: 'HELMET_FULL', armor: 'ARMOR_PLATE' };
  for (const [id, level] of [[24, 32], [37, 36]]) {
    const r = fightStats({ level, typeId: id, weapon: 'SWORD_IRON', equipment: gold, n: 200 });
    assert(r.winRate >= 0.9, `dragón ${id}: gana ${r.winRate}`);
    assert(r.hpLossPct >= 30, `dragón ${id} demasiado fácil: ${r.hpLossPct.toFixed(1)}%`);
  }
});

console.log(`\n${passed} tests OK`);
