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
import { spellDamage } from '../config/balance.js';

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
    if (m.boss) continue;
    const r = fightStats({ level: m.designLevel, typeId: Number(id), weapon: 'SWORD' });
    assert.strictEqual(r.winRate, 1, `tipo ${id} mata al jugador`);
    assert(r.hpLossPct >= 10 && r.hpLossPct <= 40, `tipo ${id}: ${r.hpLossPct.toFixed(1)}%`);
  }
});

test('el jefe es duro pero vencible con buen equipo', () => {
  const r = fightStats({ level: 28, typeId: 10, weapon: 'SWORD_IRON', equipment: { shield: 'SHIELD', helmet: 'HELMET_LEATHER', armor: 'ARMOR_LEATHER' } });
  assert.strictEqual(r.winRate, 1);
  assert(r.hpLossPct >= 35 && r.hpLossPct <= 80, `${r.hpLossPct}`);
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

test('partida simulada de cada clase: sin muertes y ritmo parecido al guerrero', () => {
  const hours = r => r.levels[r.levels.length - 1].totalMinutes / 60;
  const warrior = hours(simulateRun({ targetLevel: 28 }));
  for (const c of SIM_CLASSES) {
    const r = simulateRun({ targetLevel: 28, cls: c });
    assert.strictEqual(r.stats.deaths, 0, `${c} muere`);
    assert.strictEqual(r.stats.priestVisits, 0, `${c} sin oro para curarse`);
    assert(hours(r) <= warrior * 1.5, `${c}: ${hours(r).toFixed(1)} h frente a ${warrior.toFixed(1)} h del guerrero`);
    assert(r.stats.potionGold / r.stats.earned < 0.4, `${c}: pociones`);
  }
});

test('cada clase pierde como mucho un 40% de vida por combate en su zona', () => {
  for (const c of SIM_CLASSES) for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss) continue;
    const r = fightStats({ level: m.designLevel, typeId: Number(id), cls: c, weapon: 'SWORD', spells: ['MAGIC_ARROW', 'FIREBALL'] });
    assert.strictEqual(r.winRate, 1, `${c} pierde contra ${id}`);
    assert(r.hpLossPct <= 40, `${c} vs ${id}: ${r.hpLossPct.toFixed(1)}%`);
  }
});

console.log(`\n${passed} tests OK`);
