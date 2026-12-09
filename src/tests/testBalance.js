/**
 * Equilibrio de juego: combates a nivel de diseño, progresión y economía (systems/BalanceSim.js).
 * Ejecutar: node src/tests/testBalance.js
 */
import assert from 'assert';
import { MONSTER_BALANCE, applyMonsterBalance, armorReduction, applyArmor, playerMeleeDamage, MAX_ARMOR_REDUCTION } from '../config/balance.js';
import { EXPERIENCE_TABLE } from '../config/experienceTable.js';
import { EXTRA_MONSTER_TYPES, SPAWN_TABLE } from '../data/onlineSpawns.js';
import { fightStats, simulateRun } from '../systems/BalanceSim.js';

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

test('cada zona normal cuesta 15-40% de vida con espada a su nivel y nunca mata', () => {
  for (const [id, m] of Object.entries(MONSTER_BALANCE)) {
    if (m.boss) continue;
    const r = fightStats({ level: m.designLevel, typeId: Number(id), weapon: 'SWORD' });
    assert.strictEqual(r.winRate, 1, `tipo ${id} mata al jugador`);
    assert(r.hpLossPct >= 15 && r.hpLossPct <= 40, `tipo ${id}: ${r.hpLossPct.toFixed(1)}%`);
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

console.log(`\n${passed} tests OK`);
