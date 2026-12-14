/**
 * Validates the world graph in src/data/maps: every portal/edge leads to an existing,
 * walkable place, borders are symmetric, every point of interest is reachable inside
 * its map, and every map can be reached from newbie_city (start) — including the end.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WALKABLE } from '../scripts/buildWorld.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const dir = path.join(__dirname, '../data/maps');
const maps = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) maps[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

// boat = true: el agua (1) también es navegable (rutas marítimas, p. ej. sunny_coast ⇄ dragon_isle)
const walk = (m, x, y, boat = false) => {
  const row = m.layers.base[y];
  return !!row && x >= 0 && x < row.length && (WALKABLE.has(row[x]) || (boat && row[x] === 1));
};
const OPP = { north: 'south', south: 'north', east: 'west', west: 'east' };

function reachable(m, start, boat = false) {
  const seen = new Set([`${start.x},${start.y}`]);
  const q = [start];
  while (q.length) {
    const { x, y } = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (!seen.has(k) && walk(m, x + dx, y + dy, boat)) { seen.add(k); q.push({ x: x + dx, y: y + dy }); }
    }
  }
  return seen;
}

function edgeTiles(m, dir, boat = false) {
  const b = m.layers.base, h = b.length, w = b[0].length, out = [];
  for (let i = 0; i < (dir === 'north' || dir === 'south' ? w : h); i++) {
    const [x, y] = dir === 'north' ? [i, 0] : dir === 'south' ? [i, h - 1] : dir === 'east' ? [w - 1, i] : [0, i];
    if (walk(m, x, y, boat)) out.push({ x, y });
  }
  return out;
}

const graph = {};
let problems = 0;
for (const [id, m] of Object.entries(maps)) {
  if (id === 'guard_test_arena') continue;
  graph[id] = new Set();
  const spawn = m.playerSpawn;
  assert.ok(walk(m, spawn.x, spawn.y), `${id}: playerSpawn caminable`);
  const area = reachable(m, spawn);
  const areaBoat = reachable(m, spawn, true);
  const must = [];
  for (const p of m.portals || []) {
    assert.ok(maps[p.targetMap], `${id}: portal a mapa inexistente ${p.targetMap}`);
    assert.ok(walk(m, p.x, p.y), `${id}: portal ${p.name} en casilla caminable`);
    assert.ok(walk(maps[p.targetMap], p.targetX, p.targetY), `${id}: destino de ${p.name} caminable en ${p.targetMap}`);
    assert.ok(p.targetX !== undefined && (maps[p.targetMap].portals || []).every(q => q.x !== p.targetX || q.y !== p.targetY), `${id}: ${p.name} no aterriza sobre otro portal`);
    must.push(p);
    graph[id].add(p.targetMap);
  }
  for (const n of m.npcs || []) must.push(n);
  for (const t of m.treasures || []) must.push(t);
  for (const [dir, target] of Object.entries(m.adjacentMaps || {})) {
    if (!target) continue;
    assert.ok(maps[target], `${id}: adyacente ${dir} inexistente ${target}`);
    assert.strictEqual(maps[target].adjacentMaps?.[OPP[dir]], id, `${id} ${dir}→${target} debe ser recíproco`);
    let tiles = edgeTiles(m, dir);
    // Sin salida a pie: debe ser una ruta por mar (solo con barca)
    const boat = tiles.length === 0;
    if (boat) tiles = edgeTiles(m, dir, true).map(t => ({ ...t, boat }));
    assert.ok(tiles.length > 0, `${id}: salida ${dir} abierta`);
    // Arriving on the other side keeps the coordinate along the border (como los clientes)
    for (const t of tiles) {
      const b = maps[target].layers.base;
      const tx = dir === 'east' ? 1 : dir === 'west' ? b[0].length - 2 : t.x;
      const ty = dir === 'south' ? 1 : dir === 'north' ? b.length - 2 : t.y;
      assert.ok(walk(maps[target], tx, ty, boat), `${id} ${dir}: llegada (${tx},${ty}) a ${target} caminable`);
      if (!boat) assert.ok(reachable(maps[target], maps[target].playerSpawn).has(`${tx},${ty}`), `${id} ${dir}: llegada (${tx},${ty}) a ${target} no queda encerrada`);
    }
    must.push(tiles[0]);
    graph[id].add(target);
  }
  for (const p of must) {
    // NPCs stand on their tile; it's enough to reach a neighbour
    const ok = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (p.boat ? areaBoat : area).has(`${p.x + dx},${p.y + dy}`));
    if (!ok) { problems++; console.error(`❌ ${id}: (${p.x},${p.y}) ${p.name || p.type || ''} no es alcanzable desde el spawn`); }
  }
}
assert.strictEqual(problems, 0, 'todos los puntos de interés son alcanzables');

// Open borders between fields: the whole shared edge leads across, not only the 4-tile gate
const openTiles = (id, dir) => edgeTiles(maps[id], dir).length;
assert.ok(openTiles('fields_west', 'north') > 20 && openTiles('fields_northwest', 'south') > 20, 'borde abierto entre campos');
assert.ok(openTiles('training_fields', 'south') > 20, 'borde abierto entre los Campos de Entrenamiento y el arroyo');
assert.strictEqual(openTiles('newbie_city', 'west'), 4, 'las ciudades mantienen sus puertas');

// Whole world reachable from the start, and the start reachable back from the end
const reach = (from) => { const s = new Set([from]); const q = [from]; while (q.length) for (const n of graph[q.pop()] || []) if (!s.has(n)) { s.add(n); q.push(n); } return s; };
const fromStart = reach('newbie_city');
for (const id of Object.keys(graph)) assert.ok(fromStart.has(id), `${id} alcanzable desde newbie_city`);
for (const id of Object.keys(graph)) assert.ok(reach(id).has('newbie_city'), `desde ${id} se puede volver a newbie_city`);

// Caves, dungeons and waystones exist
const types = Object.values(maps).map(m => m.type);
assert.ok(types.filter(t => t === 'dungeon').length >= 4, 'hay cuevas y mazmorras');
const waystones = Object.values(maps).flatMap(m => (m.portals || []).filter(p => p.name.includes('Piedra de viaje')));
assert.ok(waystones.length >= 6, 'hay piedras de viaje');
for (const city of ['newbie_city', 'mountain_city', 'dark_forest_center', 'desert_city', 'elf_village']) {
  assert.ok((maps[city].npcs || []).some(n => n.type.startsWith('priest')), `${city} tiene sacerdote`);
}
console.log(`✅ Mundo coherente: ${Object.keys(graph).length} mapas conectados, ${waystones.length} piedras de viaje`);
