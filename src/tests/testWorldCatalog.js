/**
 * Catálogo del mundo del admin (systems/WorldCatalog.js, GET /api/admin/world).
 * Ejecutar: node src/tests/testWorldCatalog.js
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildWorldCatalog, levelRange } from '../systems/WorldCatalog.js';
import { MONSTER_BALANCE } from '../config/balance.js';
import { ANIMAL_TYPES, SPAWN_TABLE } from '../data/onlineSpawns.js';
import { getWorld } from '../controllers/worldController.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`✅ ${name}`); };

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/maps');
const maps = new Map(fs.readdirSync(dir).filter(f => f.endsWith('.json'))
  .map(f => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]));
const w = buildWorldCatalog(maps);

test('incluye todos los mapas, también los nuevos de Canarias', () => {
  assert.strictEqual(w.maps.length, maps.size);
  for (const id of ['tamadaba_pines', 'roque_nublo', 'masca_ravine', 'garajonay_forest', 'maspalomas_dunes']) {
    const m = w.maps.find(x => x.id === id);
    assert(m, `falta ${id}`);
    assert(m.levels && m.levels[0] > 0, `sin niveles: ${id}`);
    assert(m.monsters.length > 0, `sin monstruos: ${id}`);
    assert(m.width > 0 && m.height > 0);
  }
});

test('todas las criaturas (monstruos y animales) con dibujo y nombre', () => {
  assert.strictEqual(w.creatures.length, Object.keys(MONSTER_BALANCE).length + ANIMAL_TYPES.length);
  for (const c of w.creatures) {
    assert(c.look, `sin look: ${c.id}`);
    assert(!/^Tipo /.test(c.name), `sin nombre: ${c.id}`);
  }
});

test('cada criatura sabe en qué mapas aparece', () => {
  const orc = w.creatures.find(c => c.id === 7);
  assert(orc.maps.some(m => m.map === 'masca_ravine'));
  for (const id of Object.keys(SPAWN_TABLE)) if (maps.has(id)) {
    for (const [cid] of SPAWN_TABLE[id]) assert(w.creatures.find(c => c.id === cid).maps.some(m => m.map === id));
  }
});

test('rango de niveles desde la descripción o los enemigos', () => {
  assert.deepStrictEqual(levelRange({ description: 'Algo. Niveles 15-18.' }), [15, 18]);
  assert.deepStrictEqual(levelRange({ enemies: { types: [{ minLevel: 3, maxLevel: 5 }, { minLevel: 2, maxLevel: 4 }] } }), [2, 5]);
  assert.strictEqual(levelRange({}), null);
});

test('el controlador solo responde a admin/moderador', () => {
  let code = 200, body = null;
  const res = { status(c) { code = c; return this; }, json(b) { body = b; return this; } };
  getWorld({ user: { role: 'user' } }, res);
  assert.strictEqual(code, 403);
  code = 200;
  getWorld({ user: { role: 'admin' } }, res);
  assert.strictEqual(code, 200);
  assert(body.success && body.world && Array.isArray(body.world.creatures));
});

console.log(`\n${passed} pruebas superadas`);
