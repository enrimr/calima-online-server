/**
 * Accesorios únicos (anillos, amuletos, cinturones): bonus de stats al equipar, se quitan al
 * desequipar, cuentan en el daño/armadura, vienen de la BD y llegan al cliente.
 * Ejecutar: node src/tests/testAccessories.js
 */
import assert from 'node:assert';
import {
  UNIQUE_ACCESSORIES, ACCESSORY_SLOTS, accessoryBonuses, effectiveStats, filterAccessorySlots, accessoryDropsFor, isAccessory
} from '../config/accessories.js';
import { syncBalanceConfigWithDb, resetBalanceConfig, clientBalanceConfig, defaultBalanceConfig } from '../config/balanceConfig.js';
import { playerMeleeDamage, spellDamage, armorReduction } from '../config/balance.js';
import { rollMonsterLoot } from '../data/monsterLoot.js';

const memStore = (initial = null) => {
  const s = { data: initial };
  s.get = async () => s.data;
  s.insert = async d => { if (s.data == null) s.data = structuredClone(d); };
  return s;
};
const fixed = () => 0;
const base = { level: 10, strength: 30, dexterity: 20, intelligence: 25, constitution: 18, charisma: 15, hp: 80 };

// 1) Hay varios anillos y cinturones (y amuletos) con bonus definidos
const bySlot = slot => Object.values(UNIQUE_ACCESSORIES).filter(d => d.slot === slot);
assert(bySlot('ring').length >= 2, 'varios anillos');
assert(bySlot('belt').length >= 2, 'varios cinturones');
assert(bySlot('amulet').length >= 1);
for (const [id, d] of Object.entries(UNIQUE_ACCESSORIES)) {
  assert(ACCESSORY_SLOTS.includes(d.slot), id);
  assert(d.name && Object.values(d.bonuses).some(v => v > 0), `${id} tiene bonus`);
}

// 2) Equipar suma, desequipar restaura (las stats guardadas no se tocan)
const none = effectiveStats(base, {});
assert.deepStrictEqual(none, base);
const eq = { weapon: 'SWORD', ring: 'RING_BEAR', belt: 'BELT_GIANT', amulet: 'AMULET_TIBICENA' };
const withAcc = effectiveStats(base, eq);
assert.strictEqual(withAcc.strength, 30 + 6 + 8 + 3);
assert.strictEqual(withAcc.dexterity, 20 + 3);
assert.strictEqual(withAcc.constitution, 18 + 2 + 3);
assert.strictEqual(withAcc.intelligence, 25);
assert.strictEqual(withAcc.level, 10);
assert.strictEqual(base.strength, 30, 'no muta las stats base');
assert.deepStrictEqual(effectiveStats(base, { ...eq, ring: null, belt: null, amulet: null }), base);
// Documento de Mongoose (toObject)
assert.strictEqual(effectiveStats({ toObject: () => base }, { toObject: () => eq }).strength, 47);

// 3) Un accesorio fuera de su hueco no cuenta y el servidor lo quita
assert.strictEqual(accessoryBonuses({ belt: 'RING_BEAR' }).strength, 0);
assert.strictEqual(accessoryBonuses({ weapon: 'RING_BEAR' }).strength, 0);
const f = filterAccessorySlots({ weapon: 'SWORD', belt: 'RING_BEAR', ring: 'SWORD', amulet: 'AMULET_GUAYOTA' });
assert.deepStrictEqual(f.removed.sort(), ['RING_BEAR', 'SWORD']);
assert.deepStrictEqual(f.equipment, { weapon: 'SWORD', belt: null, ring: null, amulet: 'AMULET_GUAYOTA' });
assert(isAccessory('RING_SAGE') && !isAccessory('SWORD'));

// 4) Cuentan en el daño (Fuerza, Agilidad, Inteligencia) y en la defensa
const melee = s => playerMeleeDamage(10, 'SWORD', fixed, s);
assert.strictEqual(melee(effectiveStats(base, { belt: 'BELT_GIANT' })) - melee(base), 2); // floor((30+8-15)/3)=7 vs 5
assert(spellDamage('FIREBALL', 10, fixed, effectiveStats(base, { amulet: 'AMULET_GUAYOTA' })) > spellDamage('FIREBALL', 10, fixed, base));
assert(playerMeleeDamage(10, 'BOW', fixed, effectiveStats(base, { ring: 'RING_HAWK' }), { ranged: true })
  > playerMeleeDamage(10, 'BOW', fixed, base, { ranged: true }));
assert.strictEqual(armorReduction({ armor: 'ARMOR_LEATHER', belt: 'BELT_TROLL' }) - armorReduction({ armor: 'ARMOR_LEATHER' }), 3);

// 5) Se pueden conseguir: botín de monstruos
assert(accessoryDropsFor(42).some(d => d.item === 'AMULET_GUAYOTA'));
assert(rollMonsterLoot(42, fixed, new Date(2026, 6, 1)).some(d => d.itemId === 'AMULET_GUAYOTA'));

// 6) BD: se siembran desde el código, la BD manda y llegan al cliente
resetBalanceConfig();
const store = memStore();
await syncBalanceConfigWithDb(store);
assert.deepStrictEqual(store.data.equipment.accessories, defaultBalanceConfig().equipment.accessories);
assert.strictEqual(store.data.equipment.accessories.RING_BEAR.bonuses.strength, 6);

const edited = structuredClone(store.data);
edited.equipment.accessories.RING_BEAR.bonuses.strength = 20;
edited.equipment.accessories.RING_NEW = { name: 'Anillo de prueba', slot: 'ring', bonuses: { intelligence: 9 } };
await syncBalanceConfigWithDb(memStore(edited));
assert.strictEqual(effectiveStats(base, { ring: 'RING_BEAR' }).strength, 50);
assert.strictEqual(effectiveStats(base, { ring: 'RING_NEW' }).intelligence, 34);
const client = clientBalanceConfig();
assert.strictEqual(client.equipment.accessories.RING_NEW.name, 'Anillo de prueba');
assert.strictEqual(client.equipment.accessories.RING_BEAR.bonuses.strength, 20);

// BD antigua sin accesorios: se usan los del código
const old = structuredClone(store.data);
delete old.equipment.accessories;
await syncBalanceConfigWithDb(memStore(old));
assert.strictEqual(effectiveStats(base, { ring: 'RING_BEAR' }).strength, 36);
assert(!isAccessory('RING_NEW'));

resetBalanceConfig();
console.log('✅ testAccessories OK');
