/**
 * Atributos en el daño, armadura/clase en PvP y restricciones de equipo y hechizos por clase.
 * Ejecutar: node src/tests/testClassCombat.js
 */
import assert from 'node:assert';
import { attributeBonus, attackAttributeBonus, playerMeleeDamage, spellDamage, applyArmor } from '../config/balance.js';
import { classMaxStats, canUseHeavyArmor, canUseMagic, canEquipItem, canUseSpell, filterEquipmentForClass } from '../config/classes.js';
import { checkCast, mergeReportedSpells } from '../systems/SpellRules.js';
import { defenderFromMemory } from '../systems/PlayerDamage.js';

const fixed = () => 0;

// floor((atributo - 15) / 3)
assert.strictEqual(attributeBonus(15), 0);
assert.strictEqual(attributeBonus(18), 1);
assert.strictEqual(attributeBonus(12), -1);
assert.strictEqual(attributeBonus(undefined), 0, 'sin dato: sin bonus');

// Referencia a nivel 25
const war = classMaxStats('guerrero', 25), mage = classMaxStats('mago', 25);
assert.strictEqual(war.strength, 92);
assert.strictEqual(mage.intelligence, 94);
assert.strictEqual(mage.strength, 12);
assert.strictEqual(attackAttributeBonus(war, 'melee'), 25);
assert.strictEqual(attackAttributeBonus(mage, 'magic'), 26);
assert.strictEqual(attackAttributeBonus(mage, 'melee'), -1);
assert.strictEqual(classMaxStats('guerrero', 50).strength, 99, 'tope 99');

// Cuerpo a cuerpo: Fuerza; flechas: Agilidad en lugar de la Fuerza; hechizos: Inteligencia
const base = playerMeleeDamage(25, 'SWORD', fixed);
assert.strictEqual(playerMeleeDamage(25, 'SWORD', fixed, war), base + 25);
assert.strictEqual(playerMeleeDamage(25, 'SWORD', fixed, mage), base - 1);
const archer = { strength: 15, dexterity: 30 };
assert.strictEqual(playerMeleeDamage(25, 'BOW', fixed, archer, { ranged: true }), playerMeleeDamage(25, 'BOW', fixed) + 5);
assert.strictEqual(playerMeleeDamage(25, 'BOW', fixed, { strength: 99, dexterity: 15 }, { ranged: true }), playerMeleeDamage(25, 'BOW', fixed));
assert.strictEqual(spellDamage('FIREBALL', 25, fixed, mage), spellDamage('FIREBALL', 25, fixed) + 26);
assert.strictEqual(spellDamage('HEAL_WOUNDS', 25, fixed, mage), null);
assert.ok(playerMeleeDamage(1, null, fixed, { strength: 1 }) >= 1, 'mínimo 1');

// PvP: el defensor aporta todo su equipo y su clase a applyArmor (ya no son 3 fijos del escudo)
const def = defenderFromMemory({ class: 'trampantojo', equipment: { shield: 'SHIELD', armor: 'ARMOR_PLATE' } });
assert.strictEqual(applyArmor(100, def.equipment, def.class), Math.round(100 * 1.25 * 0.8));
assert.strictEqual(applyArmor(100, defenderFromMemory({ class: 'guerrero', equipment: { armor: 'ARMOR_PLATE_GOLD' } }).equipment, 'guerrero'), 80);
// Equipo de mongoose (con toObject y _id)
const mongooseEq = { toObject: () => ({ _id: 'x', armor: 'ARMOR_LEATHER', shield: null }) };
assert.deepStrictEqual(defenderFromMemory({ equipment: mongooseEq }).equipment, { armor: 'ARMOR_LEATHER', shield: null });

// Clases (Classes.js del web)
for (const c of ['guerrero', 'paladin', 'bandido', 'warrior', 'paladin', 'bandit']) assert.ok(canUseHeavyArmor(c), c);
for (const c of ['mago', 'ladron', 'arquero', 'pastor', 'trampantojo']) assert.ok(!canUseHeavyArmor(c), c);
for (const c of ['mago', 'clerigo', 'paladin', 'druida', 'bardo', 'pastor', 'mage']) assert.ok(canUseMagic(c), c);
for (const c of ['guerrero', 'bandido', 'arquero', 'ladron']) assert.ok(!canUseMagic(c), c);

// Equipo: placas solo Guerrero / Paladín / Bandido (también con rareza)
assert.ok(canEquipItem('guerrero', 'ARMOR_PLATE'));
assert.ok(!canEquipItem('mago', 'ARMOR_PLATE'));
assert.ok(!canEquipItem('arquero', 'ARMOR_PLATE_GOLD'));
assert.ok(canEquipItem('mago', 'ARMOR_LEATHER'));
assert.ok(canEquipItem('mago', null));
const f = filterEquipmentForClass('mago', { armor: 'ARMOR_PLATE', helmet: 'HELMET_LEATHER', shield: 'SHIELD_IRON' });
assert.deepStrictEqual(f.equipment, { armor: null, helmet: 'HELMET_LEATHER', shield: null });
assert.deepStrictEqual(f.removed, ['ARMOR_PLATE', 'SHIELD_IRON']);
assert.deepStrictEqual(filterEquipmentForClass('paladin', { armor: 'ARMOR_PLATE' }).removed, []);

// Hechizos: Bola de fuego y Rayo solo clases mágicas; Flecha mágica para todos
assert.ok(!canUseSpell('guerrero', 'FIREBALL'));
assert.ok(!canUseSpell('arquero', 'LIGHTNING'));
assert.ok(canUseSpell('mago', 'LIGHTNING'));
assert.ok(canUseSpell('guerrero', 'MAGIC_ARROW'));
const known = [{ spellId: 'FIREBALL', slot: 1 }, { spellId: 'MAGIC_ARROW', slot: 2 }];
assert.strictEqual(checkCast({ class: 'guerrero' }, known, 'FIREBALL', 1000).reason, 'Tu clase no puede lanzar ese hechizo');
assert.ok(checkCast({ class: 'guerrero' }, known, 'MAGIC_ARROW', 1000).ok);
assert.ok(checkCast({ class: 'mago' }, known, 'FIREBALL', 1000).ok);
const book = [{ itemId: 'SPELLBOOK_FIREBALL', quantity: 1 }];
let m = mergeReportedSpells({ stored: [], reported: ['FIREBALL'], inventoryBefore: book, inventoryAfter: [], cls: 'bandido' });
assert.deepStrictEqual(m.rejected, ['FIREBALL']);
m = mergeReportedSpells({ stored: [], reported: ['FIREBALL'], inventoryBefore: book, inventoryAfter: [], cls: 'druida' });
assert.deepStrictEqual(m.learned, ['FIREBALL']);

console.log('✅ testClassCombat: OK');
