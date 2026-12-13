// node src/tests/testSpawnPlacement.js — los personajes no aparecen uno encima del otro
import assert from 'assert';
import { tilesInZone, pickSpawnTile, resolveOverlap } from '../systems/SpawnPlacement.js';
import { getInstance as getMapManager } from '../systems/MapManager.js';
import { GAME_CONFIG } from '../config/gameConfig.js';

assert.equal(tilesInZone({ x: 0, y: 0 }, 1).length, 9);
assert.deepEqual(tilesInZone({ x: 5, y: 5 }, 2)[0], { x: 5, y: 5 }, 'primero el centro');

// 20 personajes nuevos seguidos en la zona real de newbie_city: todos en casillas distintas y caminables
const mm = getMapManager();
await mm.loadAllMaps();
const { defaultMap, defaultX, defaultY, zoneRadius } = GAME_CONFIG.spawn;
const taken = new Set();
for (let i = 0; i < 20; i++) {
  const t = pickSpawnTile({
    center: { x: defaultX, y: defaultY }, radius: zoneRadius,
    isWalkable: (x, y) => mm.isWalkable(defaultMap, x, y),
    isOccupied: (x, y) => taken.has(`${x},${y}`)
  });
  assert.ok(mm.isWalkable(defaultMap, t.x, t.y), `caminable ${t.x},${t.y}`);
  assert.ok(Math.abs(t.x - defaultX) <= zoneRadius && Math.abs(t.y - defaultY) <= zoneRadius, 'dentro de la zona');
  assert.ok(!taken.has(`${t.x},${t.y}`), 'sin repetir casilla');
  taken.add(`${t.x},${t.y}`);
}

// Zona llena: no revienta, devuelve una caminable
const full = pickSpawnTile({ center: { x: 1, y: 1 }, radius: 1, isOccupied: () => true, random: () => 0 });
assert.deepEqual(full, { x: 1, y: 1 });

// Al entrar: casilla libre → se queda; ocupada → la libre más cercana
const occ = new Set(['25,15']);
assert.deepEqual(resolveOverlap({ pos: { x: 10, y: 10 }, radius: 3, isOccupied: (x, y) => occ.has(`${x},${y}`) }), { x: 10, y: 10 });
const moved = resolveOverlap({ pos: { x: 25, y: 15 }, radius: 3, isOccupied: (x, y) => occ.has(`${x},${y}`) });
assert.notDeepEqual(moved, { x: 25, y: 15 });
assert.equal(Math.max(Math.abs(moved.x - 25), Math.abs(moved.y - 15)), 1, 'a una casilla de distancia');
// Respeta las casillas bloqueadas
const moved2 = resolveOverlap({ pos: { x: 0, y: 0 }, radius: 2, isOccupied: (x, y) => x === 0 && y === 0, isWalkable: (x, y) => x === 2 && y === 2 });
assert.deepEqual(moved2, { x: 2, y: 2 });

console.log('✅ testSpawnPlacement OK');
