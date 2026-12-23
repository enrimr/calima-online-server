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

// También se entra andando: borde este de la aldea <-> borde oeste del claro, ambos alcanzables desde la llegada
assert.strictEqual(elf.adjacentMaps.east, 'fairy_glade');
assert.strictEqual(glade.adjacentMaps.west, 'elf_village');
const WALK = new Set([0, 2, 8]);
const reach = (m) => {
    const b = m.layers.base, seen = new Set([`${m.playerSpawn.x},${m.playerSpawn.y}`]), q = [m.playerSpawn];
    while (q.length) {
        const { x, y } = q.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
            if (b[ny]?.[nx] !== undefined && WALK.has(b[ny][nx]) && !seen.has(k)) { seen.add(k); q.push({ x: nx, y: ny }); }
        }
    }
    return seen;
};
const elfReach = reach(elf), gladeReach = reach(glade);
for (let y = 18; y <= 23; y++) {
    assert.ok(elfReach.has(`59,${y}`) && elfReach.has(`58,${y}`), `salida este de la aldea en y=${y}`);
    assert.ok(gladeReach.has(`0,${y}`) && gladeReach.has(`1,${y}`), `salida oeste del claro en y=${y}`);
}
const { getInstance: getMapManager } = await import('../systems/MapManager.js');
const mm = getMapManager();
await mm.loadAllMaps();
assert.ok(mm.validateMapChange('elf_village', 59, 20, 'fairy_glade', 1, 20).valid, 'aldea -> claro andando');
assert.ok(mm.validateMapChange('fairy_glade', 0, 20, 'elf_village', 58, 20).valid, 'claro -> aldea andando');

// Casas como las de Ullathorpe: el servidor deja pisar el escalón, la puerta y el interior
const doorCells = [];
glade.layers.doors.forEach((row, y) => row.forEach((v, x) => { if (v) doorCells.push({ x, y }); }));
assert.ok(doorCells.length >= 10, 'cada casa de hada tiene su puerta');
for (const d of doorCells) {
    assert.ok(mm.isWalkable('fairy_glade', d.x, d.y + 1), `escalón ${d.x},${d.y + 1}`);
    assert.ok(mm.isWalkable('fairy_glade', d.x, d.y), `puerta ${d.x},${d.y}`);
    assert.ok(mm.isWalkable('fairy_glade', d.x, d.y - 1), `entrada ${d.x},${d.y - 1}`);
    assert.ok(!mm.isWalkable('fairy_glade', d.x - 1, d.y), `fachada junto a la puerta ${d.x - 1},${d.y}`);
}

console.log('✅ testFairyVillage OK');
