import assert from 'assert';
import { findNearbyPriest } from '../systems/PriestCheck.js';

const mapManager = {
  getMapNPCs: (id) => id === 'mountain_city'
    ? [{ type: 'guard', x: 57, y: 20 }, { type: 'priest', x: 30, y: 20, name: 'Clérigo Alpino' }]
    : []
};

assert.ok(findNearbyPriest(mapManager, 'mountain_city', 31, 20), 'adyacente al sacerdote');
assert.ok(findNearbyPriest(mapManager, 'mountain_city', 30, 20), 'en su casilla');
assert.ok(findNearbyPriest(mapManager, 'mountain_city', 31, 21), 'margen de 1 casilla por latencia');
assert.strictEqual(findNearbyPriest(mapManager, 'mountain_city', 33, 20), null, 'lejos del sacerdote');
assert.strictEqual(findNearbyPriest(mapManager, 'mountain_city', 57, 21), null, 'un guardia no resucita');
assert.strictEqual(findNearbyPriest(mapManager, 'newbie_city', 31, 20), null, 'otro mapa: el sacerdote del mock no está en newbie_city');
assert.strictEqual(findNearbyPriest(mapManager, 'mountain_city', undefined, 20), null, 'sin posición');

// Con los mapas reales del servidor
const { MapManager } = await import('../systems/MapManager.js');
const mm = new MapManager();
if (typeof mm.loadAllMaps === 'function') await mm.loadAllMaps();
assert.ok(findNearbyPriest(mm, 'mountain_city', 30, 21), 'mapa real: Clérigo Alpino en mountain_city');
console.log('✅ testPriest OK');
