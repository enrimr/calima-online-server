// node src/tests/testBonfire.js — hogueras: descansar de vivo, reavivar de fantasma solo en la tuya
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { findNearbyBonfire, bonfireAction, bonfireRecord } from '../systems/Bonfire.js';
import { BONFIRES } from '../data/bonfires.js';
import { WALKABLE } from '../scripts/buildWorld.js';
import { readServerSource } from './serverSource.js';

const MAPS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/maps');

// Cada hoguera está en su mapa, una sola vez, sobre suelo pisable y con id único
const ids = new Set();
for (const b of BONFIRES) {
  assert.ok(!ids.has(b.id), `id repetido ${b.id}`);
  ids.add(b.id);
  const map = JSON.parse(fs.readFileSync(path.join(MAPS, `${b.map}.json`), 'utf8'));
  const found = map.npcs.filter(n => n.type === 'bonfire');
  assert.strictEqual(found.length, 1, `${b.map} debe tener una hoguera`);
  assert.strictEqual(found[0].id, b.id);
  assert.ok(WALKABLE.has(map.layers.base[found[0].y][found[0].x]), `${b.id} sobre suelo pisable`);
  assert.ok(!map.safeZone, `${b.id} en zona salvaje`);
}
assert.ok(BONFIRES.length >= 10);

// Cerca / lejos
const mapManager = { getMapNPCs: (m) => (m === 'm1' ? [{ type: 'priest', x: 5, y: 5 }, { type: 'bonfire', id: 'b1', x: 10, y: 10, name: 'H' }] : []) };
assert.strictEqual(findNearbyBonfire(mapManager, 'm1', 11, 11).id, 'b1');
assert.strictEqual(findNearbyBonfire(mapManager, 'm1', 13, 10), null);
assert.strictEqual(findNearbyBonfire(mapManager, 'm1', 5, 5), null);
assert.strictEqual(findNearbyBonfire(mapManager, 'm2', 10, 10), null);

// Reglas
const b1 = { id: 'b1', x: 10, y: 10, name: 'H' };
assert.deepStrictEqual(bonfireAction({ bonfire: null, isGhost: false }).ok, false);
assert.deepStrictEqual(bonfireAction({ bonfire: b1, isGhost: false }), { ok: true, action: 'rest' });
assert.deepStrictEqual(bonfireAction({ bonfire: b1, isGhost: true, attunedId: 'b1' }), { ok: true, action: 'rekindle' });
assert.strictEqual(bonfireAction({ bonfire: b1, isGhost: true, attunedId: 'b2' }).ok, false);
assert.strictEqual(bonfireAction({ bonfire: b1, isGhost: true }).ok, false);
assert.deepStrictEqual(bonfireRecord(b1, 'm1'), { id: 'b1', map: 'm1', x: 10, y: 10, name: 'H' });

// El servidor escucha bonfire_use
assert.ok(readServerSource().includes("socket.on('bonfire_use'"));
console.log(`✅ Hogueras: ${BONFIRES.length} colocadas, descanso y reavivado OK`);
