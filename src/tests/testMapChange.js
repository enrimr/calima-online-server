/**
 * Test de la validación de cambios de mapa (anti-teletransporte), sin base de datos.
 * Uso: node src/tests/testMapChange.js
 */
import assert from 'assert';
import { getInstance as getMapManager } from '../systems/MapManager.js';

const mm = getMapManager();
await mm.loadAllMaps();
const ok = (...a) => mm.validateMapChange(...a).valid;

// Bordes conectados (newbie_city: east -> training_fields; 60x40)
assert.ok(ok('newbie_city', 59, 20, 'training_fields', 1, 20), 'cruzar el borde este');
assert.ok(ok('newbie_city', 58, 20, 'training_fields', 1, 20), 'último paso sin sincronizar');
assert.ok(ok('newbie_city', 59, 20, 'training_fields', 3, 22), 'llegada recolocada cerca');
assert.ok(ok('training_fields', 0, 15, 'newbie_city', 58, 15), 'vuelta por el borde oeste');
assert.ok(ok('training_fields', 30, 0, 'forest_outskirts_1', 30, 38), 'borde norte');

// Portales (newbie_city (26,25) -> dark_forest_center (28,24))
assert.ok(ok('newbie_city', 26, 25, 'dark_forest_center', 28, 24), 'pisar la piedra de viaje');
assert.ok(ok('newbie_city', 27, 26, 'dark_forest_center', 29, 25), 'portal recolocado/llegada cercana');

// Teletransportes que deben rechazarse
assert.ok(!ok('newbie_city', 30, 20, 'training_fields', 1, 20), 'lejos del borde');
assert.ok(!ok('newbie_city', 59, 20, 'training_fields', 40, 20), 'llegada lejos del borde opuesto');
assert.ok(!ok('newbie_city', 59, 20, 'dragon_isle', 1, 20), 'borde que no conecta con ese mapa');
assert.ok(!ok('newbie_city', 0, 20, 'training_fields', 58, 20), 'borde oeste no conectado');
assert.ok(!ok('newbie_city', 10, 10, 'dark_forest_center', 28, 24), 'lejos del portal');
assert.ok(!ok('newbie_city', 26, 25, 'dark_forest_center', 5, 5), 'llegada lejos del destino del portal');
assert.ok(!ok('newbie_city', 26, 25, 'mapa_inventado', 1, 1), 'mapa inexistente');
assert.ok(!ok('newbie_city', 59, 20, 'training_fields', 1, 999), 'fuera de límites');
assert.ok(!ok('newbie_city', 59, 20, 'training_fields', '1', 20), 'coordenadas no enteras');
assert.ok(!ok('newbie_city', 59, 20, 'training_fields', 1.5, 20), 'coordenadas decimales');
assert.ok(!ok('newbie_city', undefined, undefined, 'training_fields', 1, 20), 'sin posición previa');

// Todos los portales y bordes reales del mundo siguen funcionando
for (const id of mm.getAllMapIds()) {
  const map = mm.getMap(id);
  for (const p of map.portals || []) {
    if (!mm.getMap(p.targetMap)) continue;
    assert.ok(ok(id, p.x, p.y, p.targetMap, p.targetX, p.targetY), `portal ${id} -> ${p.targetMap}`);
  }
  const { width: w, height: h } = mm.getMapDimensions(id);
  const adj = map.adjacentMaps || {};
  const cases = { north: [20, 0, 20, h - 2], south: [20, h - 1, 20, 1], east: [w - 1, 15, 1, 15], west: [0, 15, w - 2, 15] };
  for (const [dir, [fx, fy, tx, ty]] of Object.entries(cases)) {
    if (!adj[dir] || !mm.getMap(adj[dir])) continue;
    assert.ok(ok(id, fx, fy, adj[dir], tx, ty), `borde ${dir} ${id} -> ${adj[dir]}`);
  }
}

console.log('✅ testMapChange OK');
