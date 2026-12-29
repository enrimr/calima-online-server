/**
 * Balanceo en BD: siembra con los valores del código, la BD manda y las reglas usan sus valores.
 * Ejecutar: node src/tests/testBalanceConfig.js
 */
import assert from 'node:assert';
import {
  syncBalanceConfigWithDb, defaultBalanceConfig, resetBalanceConfig, clientBalanceConfig, currentBalanceConfig, RACE_BALANCE
} from '../config/balanceConfig.js';
import { attributeBonus, playerMeleeDamage, spellDamage, applyArmor, armorReduction, MAX_ARMOR_REDUCTION } from '../config/balance.js';
import { canUseHeavyArmor, canUseMagic, canEquipItem, canUseSpell, classDamageTaken, classMaxStats } from '../config/classes.js';

const memStore = (initial = null) => {
  const s = { data: initial, inserts: 0 };
  s.get = async () => s.data;
  s.insert = async d => { s.inserts++; if (s.data == null) s.data = structuredClone(d); };
  return s;
};
const fixed = () => 0;

// 1) BD vacía: se crea con los valores del código y nada cambia en las reglas
const empty = memStore();
const r1 = await syncBalanceConfigWithDb(empty);
assert.strictEqual(r1.seeded, true);
assert.strictEqual(empty.inserts, 1);
assert.deepStrictEqual(empty.data, defaultBalanceConfig());
assert.strictEqual(empty.data.classes.abilities.guerrero.canUseHeavyArmor, true);
assert.deepStrictEqual(empty.data.equipment.magicOnlySpells, ['FIREBALL', 'LIGHTNING']);
assert.deepStrictEqual(empty.data.damage.attributeBonus, { neutral: 15, divisor: 3 });
assert.strictEqual(empty.data.races.orc.stats.strengthBonus, 3);
assert.strictEqual(attributeBonus(18), 1);

// 2) Con datos: no se sobrescriben y se aplican
const cfg = defaultBalanceConfig();
cfg.classes.abilities.mago.canUseHeavyArmor = true;
cfg.classes.abilities.guerrero.canUseMagic = true;
cfg.equipment.heavyArmor.push('ARMOR_LEATHER');
cfg.equipment.magicOnlySpells = ['FIREBALL'];
cfg.damage.attributeBonus = { neutral: 10, divisor: 5 };
cfg.damage.playerMelee = { min: 1, max: 1, perLevel: 0 };
cfg.damage.weaponBonus.SWORD = 50;
cfg.damage.spells.MAGIC_ARROW.min = 100;
cfg.damage.maxArmorReduction = 10;
cfg.classes.damageTaken = { trampantojo: 2 };
cfg.classes.levelMods.guerrero.hp = 100;
cfg.races.orc.stats.strengthBonus = 5;
delete cfg.damage.npcDefense; // clave ausente en BD: se usa la del código
const before = structuredClone(cfg);
const db = memStore(cfg);
const r2 = await syncBalanceConfigWithDb(db);
assert.strictEqual(r2.seeded, false);
assert.strictEqual(db.inserts, 0, 'no se escribe si ya hay datos');
assert.deepStrictEqual(db.data, before, 'la BD no se toca');

assert.strictEqual(canUseHeavyArmor('mago'), true);
assert.strictEqual(canUseMagic('warrior'), true);
assert.strictEqual(canEquipItem('arquero', 'ARMOR_LEATHER'), false);
assert.strictEqual(canUseSpell('guerrero', 'LIGHTNING'), true);
assert.strictEqual(attributeBonus(20), 2, '(20-10)/5');
assert.strictEqual(playerMeleeDamage(10, 'SWORD', fixed, { strength: 20 }), 1 + 50 + 2);
assert.strictEqual(spellDamage('MAGIC_ARROW', 0, fixed), 100 + 3);
assert.strictEqual(MAX_ARMOR_REDUCTION, 10, 'los imports ven el valor vigente');
assert.strictEqual(armorReduction({ body: 'ARMOR_PLATE' }), 10);
assert.strictEqual(classDamageTaken('trampantojo'), 2);
assert.strictEqual(applyArmor(10, null, 'trampantojo'), 20);
assert.strictEqual(RACE_BALANCE.orc.stats.strengthBonus, 5);
assert.ok(classMaxStats('guerrero', 2).maxHp > 120 + 100);
assert.strictEqual(currentBalanceConfig().damage.npcDefense.DEFENSE_FACTOR, 0.25);

// 3) Lo que recibe el cliente
const client = clientBalanceConfig();
assert.strictEqual(client.classes.abilities.mago.canUseHeavyArmor, true);
assert.ok(client.equipment.heavyArmor.includes('ARMOR_LEATHER'));
assert.strictEqual(client.classes.startStats.guerrero.maxHp, 120);
assert.strictEqual(client.classes.aliases.warrior, 'guerrero');
assert.strictEqual(client.races.orc.stats.strengthBonus, 5);

// 4) Vuelta al código
resetBalanceConfig();
assert.strictEqual(canUseHeavyArmor('mago'), false);
assert.strictEqual(attributeBonus(18), 1);
assert.strictEqual(MAX_ARMOR_REDUCTION, 45);
assert.deepStrictEqual(currentBalanceConfig(), defaultBalanceConfig());

console.log('✅ testBalanceConfig OK');
