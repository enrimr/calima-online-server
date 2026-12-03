/**
 * Test de los endpoints de sincronización de mapas (sin base de datos).
 * Uso: node src/tests/testMapSync.js
 */
import express from 'express';
import assert from 'assert';
import { getInstance as getMapManager } from '../systems/MapManager.js';
import mapRoutes from '../routes/mapRoutes.js';

const mapManager = getMapManager();
await mapManager.loadAllMaps();

const app = express();
app.use('/api/maps', mapRoutes);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/maps`;

try {
  // Manifiesto
  let res = await fetch(`${base}/manifest`);
  assert.equal(res.status, 200);
  const manifest = await res.json();
  assert.ok(manifest.version, 'manifest.version');
  assert.equal(manifest.maps.length, mapManager.getAllMapIds().length);
  for (const m of manifest.maps) assert.match(m.hash, /^[0-9a-f]{16}$/);

  // ETag -> 304
  res = await fetch(`${base}/manifest`, { headers: { 'If-None-Match': `"${manifest.version}"` } });
  assert.equal(res.status, 304);

  // Mapa individual
  const first = manifest.maps[0];
  res = await fetch(`${base}/${first.id}`);
  const one = await res.json();
  assert.equal(one.hash, first.hash);
  assert.ok(one.data.layers, 'el mapa tiene capas');
  res = await fetch(`${base}/${first.id}`, { headers: { 'If-None-Match': `"${first.hash}"` } });
  assert.equal(res.status, 304);
  res = await fetch(`${base}/no_existe`);
  assert.equal(res.status, 404);

  // Bundle parcial
  res = await fetch(`${base}/bundle?ids=${first.id},no_existe`);
  const bundle = await res.json();
  assert.deepEqual(Object.keys(bundle.maps), [first.id]);
  assert.deepEqual(bundle.missing, ['no_existe']);
  assert.equal(bundle.maps[first.id].hash, first.hash);

  // Bundle completo
  res = await fetch(`${base}/bundle`);
  const all = await res.json();
  assert.equal(Object.keys(all.maps).length, manifest.maps.length);

  console.log(`✅ testMapSync OK (${manifest.maps.length} mapas, versión ${manifest.version})`);
} finally {
  server.close();
}
