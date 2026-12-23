// node src/tests/testMonsterLoot.js — detección por tipo y botín (pieles, colmillos, equipo) al que remata
import assert from 'assert';
import { MONSTER_LOOT, getDetectionRange, rollMonsterLoot, DEFAULT_DETECTION_RANGE } from '../data/monsterLoot.js';
import { EXTRA_MONSTER_TYPES } from '../data/onlineSpawns.js';
import { parseItemId, buildItemId, rollRarity, equipmentAffixes, baseItemId, AFFIXES, MAX_XP_BONUS } from '../data/itemRarity.js';
import { weaponBonus, armorReduction, MAX_ARMOR_REDUCTION } from '../config/balance.js';
import NPCManagerModule from '../systems/NPCManager.js';

// Fuera de temporada (en Navidad se añade la pieza navideña, ver testSeasonalLoot.js)
const OFF = new Date(2026, 6, 1);

// Todos los monstruos hostiles tienen detección y botín
for (const t of EXTRA_MONSTER_TYPES) {
  assert.ok(MONSTER_LOOT[t.npcTypeId], `botín para ${t.name}`);
  assert.strictEqual(MONSTER_LOOT[t.npcTypeId].name, t.name);
}
for (const id of [1, 2, 3]) assert.ok(MONSTER_LOOT[id], `tipo base ${id}`);
// Cada uno con su distancia: el lobo ve más lejos que el slime
assert.ok(getDetectionRange(3) > getDetectionRange(14));
assert.strictEqual(getDetectionRange(999), DEFAULT_DETECTION_RANGE);
assert.strictEqual(getDetectionRange(999, 5), 5);

// rng = 0 => todo cae con la cantidad mínima; rng ~1 => nada
const wolf = rollMonsterLoot(3, () => 0, OFF);
assert.deepStrictEqual(wolf.map(i => i.itemId), ['PELT', 'FANG']);
assert.deepStrictEqual(rollMonsterLoot(3, () => 0.999, OFF), []);

// dropNPCLoot: solo al socket del que remata
const emitted = [];
const Mgr = NPCManagerModule.default || NPCManagerModule;
const fake = Object.create(Mgr.prototype);
fake.io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
fake.activeNPCs = new Map([['i1', { instance: { position: { x: 1, y: 2, map: 'm' } }, npcType: { npcTypeId: 3, name: 'Lobo Salvaje' } }]]);
process.env.SEASON = 'off'; // sin pieza navideña
const items = await fake.dropNPCLoot('i1', 'sock-killer', () => 0);
delete process.env.SEASON;
assert.strictEqual(items.length, 2);
assert.strictEqual(emitted.length, 1);
assert.strictEqual(emitted[0].room, 'sock-killer');
assert.strictEqual(emitted[0].ev, 'npc_loot_dropped');
assert.strictEqual(emitted[0].data.npcName, 'Lobo Salvaje');
assert.deepStrictEqual(await fake.dropNPCLoot('i1', null, () => 0), []);
// ---- Rareza y propiedades aleatorias ----
{
  const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
  // Normal: id de siempre
  assert.strictEqual(rollRarity('SWORD', seq(0.9)), 'SWORD');
  // Legendario: 3 afijos distintos dentro de su rango
  const leg = rollRarity('SWORD_IRON', seq(0.01, 0, 0.5));
  const p = parseItemId(leg);
  assert.strictEqual(p.baseId, 'SWORD_IRON'); assert.strictEqual(p.rarity, 'L');
  assert.deepStrictEqual(Object.keys(p.affixes).sort(), ['def', 'str', 'xp']);
  for (const [k, v] of Object.entries(p.affixes)) assert(v >= AFFIXES[k].L[0] && v <= AFFIXES[k].L[1], `${k}=${v}`);
  // Mágico (1 afijo) y raro (2)
  assert.strictEqual(Object.keys(parseItemId(rollRarity('SHIELD', seq(0.2, 0.1, 0.5))).affixes).length, 1);
  assert.strictEqual(parseItemId(rollRarity('SHIELD', seq(0.05, 0.1, 0.5))).rarity, 'R');
  assert.strictEqual(Object.keys(parseItemId(rollRarity('SHIELD', seq(0.05, 0.1, 0.5))).affixes).length, 2);
  // Ida y vuelta, valores manipulados se recortan
  assert.strictEqual(buildItemId('SWORD', 'M', { str: 3 }), 'SWORD~M~str3');
  assert.strictEqual(parseItemId('SWORD~L~str999').affixes.str, AFFIXES.str.L[1]);
  assert.strictEqual(parseItemId('SWORD~X~str3').rarity, null);
  assert.strictEqual(baseItemId('SWORD~M~str3'), 'SWORD');
  // Equipo: bonus base + afijos
  assert.strictEqual(weaponBonus('SWORD_IRON~M~str3'), weaponBonus('SWORD_IRON'));
  const eq = { weapon: 'SWORD_IRON~R~str4.xp40', armor: 'ARMOR_LEATHER~M~def3', helmet: 'HELMET_LEATHER~M~xp15', shield: null };
  assert.deepStrictEqual(equipmentAffixes(eq), { str: 4, def: 3, xp: MAX_XP_BONUS > 30 ? 30 : MAX_XP_BONUS });
  assert.strictEqual(armorReduction(eq), 8 + 4 + 3);
  assert.strictEqual(armorReduction({ a: 'ARMOR_PLATE_GOLD~L~def6', b: 'HELMET_GOLD~L~def6', c: 'SHIELD_IRON~L~def6' }), MAX_ARMOR_REDUCTION);
  // Botín: solo las armas/armaduras tiran rareza; una unidad por objeto
  const drops = rollMonsterLoot(10, seq(0, 0.01, 0, 0.5, 0.9), OFF);
  assert(drops.length >= 1 && drops.every(d => d.amount === 1));
  assert(drops.some(d => d.rarity === 'legendary'), JSON.stringify(drops));
  assert(rollMonsterLoot(3, () => 0, OFF).every(d => !d.itemId.includes('~')));
}

console.log('✅ testMonsterLoot OK');
process.exit(0);
