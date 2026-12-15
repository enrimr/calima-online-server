/**
 * Contenido como datos + mods: node src/tests/testContent.js
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { loadContent, loadRuleMods, applyPatch, deepMerge, parseModList, ModError, DEFAULT_MODS_DIR } from '../content/ContentRegistry.js';
import { HookBus } from '../mods/hooks.js';
import { loadBranding } from '../config/branding.js';
import contentRoutes from '../routes/contentRoutes.js';
import { SHOPS, SELL_PRICES } from '../data/economyData.js';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`✅ ${name}`); };

await test('branding: valores por defecto y desde el entorno', () => {
  assert.equal(loadBranding({}).name, 'Calima Online');
  const b = loadBranding({ GAME_NAME: '  Mi Reino ', LOGO_URL: 'https://x.test/logo.png' });
  assert.equal(b.name, 'Mi Reino');
  assert.equal(b.logoUrl, 'https://x.test/logo.png');
});

await test('deepMerge y applyPatch: fusiona, añade y borra', () => {
  assert.deepEqual(deepMerge({ a: { b: 1, c: 2 }, l: [1] }, { a: { c: 3 }, l: [2] }), { a: { b: 1, c: 3 }, l: [2] });
  const out = applyPatch({ A: { x: 1 }, B: { x: 2 } }, { A: { y: 1 }, B: null, C: { x: 3 } }, { modId: 't', name: 'npcs' });
  assert.deepEqual(out, { A: { x: 1, y: 1 }, C: { x: 3 } });
  assert.throws(() => applyPatch({ A: 1 }, { A: 'x' }, { modId: 't', name: 'sellPrices' }), ModError);
  assert.throws(() => applyPatch({}, { NEW: { icon: '?' } }, { modId: 't', name: 'items' }), /needs a "name"/);
  assert.deepEqual(parseModList(' a, b ,,c'), ['a', 'b', 'c']);
});

const base = loadContent({ modIds: [] });
await test('sin mods: carga el contenido base y una versión estable', () => {
  assert.ok(Object.keys(base.collections.items).length > 50);
  assert.ok(base.collections.spells.MAGIC_ARROW);
  assert.ok(base.collections.shops.merchant_general);
  assert.equal(loadContent({ modIds: [] }).version, base.version);
});

await test('mod de datos de ejemplo: cambia tablas del servidor en el sitio', async () => {
  const before = SHOPS.merchant_general.POTION_RED;
  const reg = loadContent({ modIds: ['example-cheap-potions', 'example-welcome'] });
  assert.notEqual(reg.version, base.version);
  assert.equal(SHOPS.merchant_general.POTION_RED, 10);
  assert.equal(SHOPS.merchant_general.POTION_ELDER, 300);
  assert.equal(reg.collections.items.POTION_ELDER.name, 'Elder Potion');
  assert.equal(reg.collections.items.POTION_RED.name, base.collections.items.POTION_RED.name);
  assert.deepEqual(reg.mods.map(m => m.id), ['example-cheap-potions', 'example-welcome']);

  const hooks = new HookBus({ error: () => {}, log: () => {} });
  await loadRuleMods(reg, hooks, { log: () => {} });
  const replies = [];
  assert.equal(await hooks.runChatCommand('/roll 20', { player: { username: 'Ana' }, reply: t => replies.push(t) }), true);
  assert.match(replies[0], /^Ana rolls a d20: \d+$/);
  assert.equal(await hooks.runChatCommand('/nope', {}), false);

  loadContent({ modIds: [] }); // restaura
  assert.equal(SHOPS.merchant_general.POTION_RED, before);
  assert.equal(SHOPS.merchant_general.POTION_ELDER, undefined);
});

await test('errores claros: mod inexistente, requires, colección desconocida', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mods-'));
  const mod = (id, manifest, files = {}) => {
    mkdirSync(join(dir, id, 'content'), { recursive: true });
    writeFileSync(join(dir, id, 'mod.json'), JSON.stringify({ id, version: '1.0.0', ...manifest }));
    for (const [f, d] of Object.entries(files)) writeFileSync(join(dir, id, 'content', f), JSON.stringify(d));
  };
  mod('needs', { requires: ['base-mod'] });
  mod('bad', {}, { 'weapons.json': {} });
  mod('price', {}, { 'sellPrices.json': { FISH: 999 } });
  assert.throws(() => loadContent({ modsDir: dir, modIds: ['ghost'] }), /Mod "ghost": not found/);
  assert.throws(() => loadContent({ modsDir: dir, modIds: ['needs'] }), /requires "base-mod"/);
  assert.throws(() => loadContent({ modsDir: dir, modIds: ['bad'] }), /unknown collection "weapons"/);
  loadContent({ modsDir: dir, modIds: ['price'] });
  assert.equal(SELL_PRICES.FISH, 999);
  loadContent({ modIds: [] });
  assert.notEqual(SELL_PRICES.FISH, 999);
});

await test('GET /api/content y /version con ETag', async () => {
  const reg = { ...base, branding: loadBranding({ GAME_NAME: 'Test Realm' }) };
  const app = express().use('/api/content', contentRoutes(() => reg));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api/content`;
  try {
    const r = await fetch(url);
    const body = await r.json();
    assert.equal(r.status, 200);
    assert.equal(body.branding.name, 'Test Realm');
    assert.equal(body.version, base.version);
    assert.ok(body.content.items.POTION_RED);
    const r304 = await fetch(url, { headers: { 'If-None-Match': r.headers.get('etag') } });
    assert.equal(r304.status, 304);
    const v = await (await fetch(url + '/version')).json();
    assert.deepEqual(Object.keys(v).sort(), ['branding', 'mods', 'success', 'version']);
  } finally { server.close(); }
});

console.log(`\n${passed} tests OK (mods dir: ${DEFAULT_MODS_DIR})`);
