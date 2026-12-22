// node src/tests/testFairyVillage.js — poblado de las hadas: población según las liberadas y hada asignada estable
import assert from 'assert';
import fs from 'fs';
import mongoose from 'mongoose';
import Character from '../models/Character.js';
import {
  villagePopulation, hashId, assignedFairy, villageFor, createFreedCounter, freedQuery,
  FAIRY_VILLAGE_BASE, FAIRY_VILLAGE_MAX, FREED_CACHE_MS
} from '../systems/FairyVillage.js';

// Población proporcional a las hadas liberadas, con base y tope
assert.strictEqual(villagePopulation(0), FAIRY_VILLAGE_BASE);
assert.strictEqual(villagePopulation(10), FAIRY_VILLAGE_BASE + 10);
assert.ok(villagePopulation(50) > villagePopulation(10));
assert.strictEqual(villagePopulation(10000), FAIRY_VILLAGE_MAX);
assert.strictEqual(villagePopulation(-3), FAIRY_VILLAGE_BASE);

// Hash FNV-1a: mismo valor que el cliente (js/world/FairyVillage.js)
assert.strictEqual(hashId(''), 0x811c9dc5);
assert.strictEqual(hashId('a'), 0xe40c292c);
assert.strictEqual(assignedFairy('u1', 7), hashId('u1') % 7);

// Asignación: la primera vez se calcula y se guarda; luego es la misma aunque el poblado crezca
const first = villageFor(null, 'user-42', 5);
assert.strictEqual(first.changed, true);
assert.ok(first.assigned < first.population);
const later = villageFor(first.assigned, 'user-42', 90);
assert.strictEqual(later.assigned, first.assigned);
assert.strictEqual(later.changed, false);
assert.strictEqual(later.population, villagePopulation(90));
// Si la población baja (personajes borrados) su hada sigue allí
assert.strictEqual(villageFor(40, 'x', 0).population, 41);

// Contador con caché: no consulta la BD en cada petición; invalidate fuerza el recuento
let calls = 0, t = 0, value = 4;
const counter = createFreedCounter(async () => { calls++; return value; }, () => t);
assert.strictEqual(await counter.get(), 4);
value = 6;
assert.strictEqual(await counter.get(), 4);
assert.strictEqual(calls, 1);
counter.invalidate();
assert.strictEqual(await counter.get(), 6);
t += FREED_CACHE_MS + 1; value = 7;
assert.strictEqual(await counter.get(), 7);
assert.deepStrictEqual(freedQuery(), { 'stats.level': { $gt: 7 } });

// Modelo: villageFairy null por defecto
const c = new Character({ userId: new mongoose.Types.ObjectId(), name: 'Prueba', class: 'guerrero' });
assert.strictEqual(c.villageFairy, null);

// Mapa: existe, es zona segura, tiene casas (BUILDING) y portales en los dos sentidos
const glade = JSON.parse(fs.readFileSync(new URL('../data/maps/fairy_glade.json', import.meta.url)));
const elf = JSON.parse(fs.readFileSync(new URL('../data/maps/elf_village.json', import.meta.url)));
assert.strictEqual(glade.safeZone, true);
assert.strictEqual(glade.layers.base.length, 40);
assert.ok(glade.layers.base.flat().filter(v => v === 5).length >= 40, 'casas de hadas');
assert.ok(glade.portals.some(p => p.targetMap === 'elf_village'));
assert.ok(elf.portals.some(p => p.targetMap === 'fairy_glade'));

console.log('✅ testFairyVillage OK');
