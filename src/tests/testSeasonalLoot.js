/**
 * Botín navideño: solo en temporada (1 dic – 6 ene) y con su probabilidad.
 * Ejecutar con: node src/tests/testSeasonalLoot.js
 */
import assert from 'assert';
import fs from 'fs';
import { isChristmasSeason, rollSeasonalItem, CHRISTMAS_ITEMS, CHRISTMAS_DROP_CHANCE } from '../data/seasonalLoot.js';
import { rollMonsterLoot } from '../data/monsterLoot.js';
import { WEAPON_BONUS, ARMOR_REDUCTION } from '../config/balance.js';

delete process.env.SEASON;
const D = (m, d) => new Date(2026, m - 1, d, 12);

assert.equal(isChristmasSeason(D(11, 30)), false);
assert.equal(isChristmasSeason(D(12, 1)), true);
assert.equal(isChristmasSeason(D(12, 31)), true);
assert.equal(isChristmasSeason(D(1, 6)), true);
assert.equal(isChristmasSeason(D(1, 7)), false);

// Fuera de temporada nunca sale; en temporada, solo por debajo de la probabilidad
assert.equal(rollSeasonalItem(() => 0, D(7, 1)), null);
assert.equal(rollSeasonalItem(() => CHRISTMAS_DROP_CHANCE + 0.01, D(12, 24)), null);
assert(CHRISTMAS_ITEMS.includes(rollSeasonalItem(() => 0, D(12, 24))));

// Lo suelta un monstruo con botín (lobo), además de lo suyo
const xmas = rollMonsterLoot(3, () => 0, D(12, 24)).map(d => d.itemId.split('~')[0]);
assert(xmas.includes('PELT') && xmas.some(id => CHRISTMAS_ITEMS.includes(id)), xmas.join());
assert(!rollMonsterLoot(3, () => 0, D(7, 1)).some(d => CHRISTMAS_ITEMS.includes(d.itemId)));

// Están en el catálogo y en el balance
const items = JSON.parse(fs.readFileSync(new URL('../../content/base/items.json', import.meta.url)));
for (const id of CHRISTMAS_ITEMS) {
  assert(items[id], `falta ${id} en items.json`);
  assert.equal(items[id].seasonal, 'christmas');
  assert(id in WEAPON_BONUS || id in ARMOR_REDUCTION, `falta ${id} en balance.js`);
}
console.log('✓ testSeasonalLoot');
