/**
 * Contenido en BD (ficheros → MongoDB → ediciones del admin): node src/tests/testContentDb.js
 */
import assert from 'node:assert/strict';
import express from 'express';
import { loadContent, NPC_TYPES } from '../content/ContentRegistry.js';
import { syncContentWithDb, saveEntry, deleteEntry, resetEntry, entryState, ContentEditError } from '../content/ContentStore.js';
import adminContentRoutes from '../routes/adminContentRoutes.js';
import { SELL_PRICES } from '../data/economyData.js';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`✅ ${name}`); };

/** Store en memoria con la misma forma que mongoStore(ContentEntry) */
function memoryStore() {
  const rows = new Map();
  const key = (c, i) => `${c}\u0000${i}`;
  return {
    rows,
    all: async () => [...rows.values()].map(r => structuredClone(r)),
    upsert: async (collectionName, entryId, fields) => {
      rows.set(key(collectionName, entryId), { ...(rows.get(key(collectionName, entryId)) || { collectionName, entryId }), ...structuredClone(fields) });
    },
    remove: async (c, i) => { rows.delete(key(c, i)); }
  };
}

await test('arranque: copia todo el contenido de los ficheros a la BD', async () => {
  const reg = loadContent();
  const store = memoryStore();
  const r = await syncContentWithDb(reg, store);
  const total = Object.values(reg.fileCollections).reduce((s, c) => s + Object.keys(c).length, 0);
  assert.equal(r.written, total);
  assert.equal(store.rows.size, total);
  assert.ok(store.rows.get('npcTypes\u000012').data.name, 'el Gran Dragón está en BD');
  // Un segundo arranque sin cambios no reescribe nada
  assert.equal((await syncContentWithDb(loadContent(), store)).written, 0);
});

await test('editar un enemigo en BD sobrevive a un reinicio y gana a los ficheros', async () => {
  const store = memoryStore();
  let reg = loadContent();
  await syncContentWithDb(reg, store);
  const dragon = structuredClone(reg.collections.npcTypes['12']);
  dragon.stats.hp = 9999;
  await saveEntry(reg, store, 'npcTypes', '12', dragon, 'admin1');
  assert.equal(reg.collections.npcTypes['12'].stats.hp, 9999);
  assert.equal(NPC_TYPES['12'].stats.hp, 9999, 'la tabla del servidor cambia en caliente');
  assert.equal(entryState(reg, 'npcTypes', '12'), 'edited');

  reg = loadContent(); // «reinicio»: los ficheros vuelven a decir el valor original
  assert.notEqual(NPC_TYPES['12'].stats.hp, 9999);
  await syncContentWithDb(reg, store);
  assert.equal(NPC_TYPES['12'].stats.hp, 9999, 'tras sincronizar manda la BD');
  assert.equal(store.rows.get('npcTypes\u000012').updatedBy, 'admin1');
});

await test('las entradas no editadas siguen a los ficheros; las quitadas de los ficheros se borran', async () => {
  const store = memoryStore();
  await store.upsert('items', 'OLD_ITEM', { data: { name: 'Viejo' }, edited: false });
  await store.upsert('sellPrices', Object.keys(SELL_PRICES)[0], { data: -1, edited: false });
  const reg = loadContent();
  const r = await syncContentWithDb(reg, store);
  assert.ok(!store.rows.has('items\u0000OLD_ITEM'));
  assert.equal(r.removed, 1);
  const firstPrice = Object.keys(SELL_PRICES)[0];
  assert.equal(store.rows.get(`sellPrices\u0000${firstPrice}`).data, reg.fileCollections.sellPrices[firstPrice]);
});

await test('añadir, borrar y restablecer desde el admin', async () => {
  const store = memoryStore();
  const reg = loadContent();
  await syncContentWithDb(reg, store);
  await saveEntry(reg, store, 'items', 'MAGIC_BREAD', { name: 'Bocadillo mágico', type: 'consumable' });
  assert.equal(entryState(reg, 'items', 'MAGIC_BREAD'), 'added');
  await assert.rejects(saveEntry(reg, store, 'items', 'NO_NAME', { icon: '?' }), ContentEditError);
  await assert.rejects(saveEntry(reg, store, 'nope', 'x', {}), /Unknown collection/);

  const someNpc = Object.keys(reg.collections.npcs)[0];
  await deleteEntry(reg, store, 'npcs', someNpc);
  assert.ok(!(someNpc in reg.collections.npcs));
  const reg2 = loadContent();
  await syncContentWithDb(reg2, store);
  assert.ok(!(someNpc in reg2.collections.npcs), 'el borrado se mantiene al reiniciar');
  assert.equal(reg2.collections.items.MAGIC_BREAD.name, 'Bocadillo mágico');

  await resetEntry(reg2, store, 'npcs', someNpc);
  assert.deepEqual(reg2.collections.npcs[someNpc], reg2.fileCollections.npcs[someNpc]);
  assert.equal(entryState(reg2, 'npcs', someNpc), 'file');
  await resetEntry(reg2, store, 'items', 'MAGIC_BREAD');
  assert.ok(!('MAGIC_BREAD' in reg2.collections.items));
  assert.ok(!store.rows.has('items\u0000MAGIC_BREAD'));
});

await test('API /api/admin/content: lista, guarda (solo admin), versión nueva', async () => {
  const store = memoryStore();
  const reg = loadContent();
  await syncContentWithDb(reg, store);
  let role = 'moderator';
  const changes = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { username: 'tester', role }; next(); });
  app.use('/c', adminContentRoutes({ getRegistry: () => reg, getStore: () => store, onChange: (...a) => changes.push(a) }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/c`;
  try {
    const list = await (await fetch(base)).json();
    assert.ok(list.collections.some(c => c.name === 'npcTypes' && c.count > 30));
    const col = await (await fetch(`${base}/npcTypes`)).json();
    assert.ok(col.entries.find(e => e.id === '12'));
    const put = (body) => fetch(`${base}/npcTypes/12`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await put({ data: { name: 'X' } })).status, 403, 'un moderador solo puede ver');
    role = 'admin';
    const before = reg.version;
    const res = await put({ data: { ...reg.collections.npcTypes['12'], name: 'Dragón Editado' } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).state, 'edited');
    assert.notEqual(reg.version, before);
    assert.equal(changes[0][0], 'npcTypes');
    assert.equal((await put({ data: 'texto' })).status, 400);
    assert.equal((await fetch(`${base}/npcTypes/12/reset`, { method: 'POST' })).status, 200);
    assert.equal(entryState(reg, 'npcTypes', '12'), 'file');
    assert.equal((await fetch(`${base}/npcTypes/${encodeURIComponent('bad id!')}`, { method: 'DELETE' })).status, 400);
  } finally { srv.close(); }
});

await test('NPCManager.applyNpcType lleva el tipo editado a la colección npcs', async () => {
  const { default: NPC } = await import('../models/NPC.js');
  const { default: NPCManager } = await import('../systems/NPCManager.js');
  const calls = [];
  const existing = new Set([1, 12]);
  NPC.exists = async q => existing.has(q.npcTypeId);
  NPC.updateOne = async (q, u) => calls.push(['update', q.npcTypeId, u.$set]);
  NPC.create = async d => calls.push(['create', d.npcTypeId, d]);
  const m = new NPCManager({ to: () => ({ emit() {} }), emit() {} });
  const reg = loadContent();
  await m.applyNpcType(12, reg.collections.npcTypes['12']);
  const [, , set] = calls.pop();
  assert.equal(set.name, 'Gran Dragón Ancestral');
  assert.equal(set.stats.hp, reg.collections.npcTypes['12'].stats.hp);
  assert.ok(!('spawnConfig' in set) && !('spawnConfig.spawnMaps' in set), 'no pisa los puntos de aparición');
  assert.equal(set['spawnConfig.respawnTime'], reg.collections.npcTypes['12'].spawnConfig.respawnTime);
  for (const [id, name] of [['1', 'Goblin'], ['2', 'Araña Gigante'], ['3', 'Lobo Salvaje']]) {
    const def = reg.collections.npcTypes[id];
    assert.equal(def.name, name, `el tipo ${id} tiene ficha completa`);
    assert.ok(def.description && def.appearance && def.behavior && def.abilities && def.type === 'enemy');
  }
  assert.equal(reg.collections.npcTypes['2'].abilities.canPoison, true);
  assert.equal(reg.collections.npcTypes['3'].behavior.movement, 'chase');
  assert.equal(reg.collections.npcTypes['1'].stats.hp, 75, 'con los números de config/balance.js');
  await m.applyNpcType(1, reg.collections.npcTypes['1']);
  assert.equal(calls.pop()[2].name, 'Goblin');
  await m.applyNpcType(1, { npcTypeId: 1, stats: { hp: 80 } }); // parcial: solo números
  const [, , partial] = calls.pop();
  assert.equal(partial['stats.hp'], 80);
  assert.ok(!('name' in partial));
  existing.delete(2);
  await m.applyNpcType(2, reg.collections.npcTypes['2']);
  assert.equal(calls.pop()[0], 'create', 'si falta en la BD se crea entero');
  await m.applyNpcType(99, { ...reg.collections.npcTypes['12'], name: 'Nuevo' });
  assert.equal(calls.pop()[0], 'create');
  await m.applyNpcType(12, undefined);
  assert.equal(calls.pop()[2].isActive, false, 'borrar desactiva el tipo');
});

await test('mantenimiento seed-npcs: usa la misma ficha de Goblin, Araña y Lobo y aplica el contenido', async () => {
  const { default: NPC } = await import('../models/NPC.js');
  const { default: NPCInstance } = await import('../models/NPCInstance.js');
  const { seedNPCs } = await import('../controllers/maintenanceController.js');
  const { BASE_MONSTER_TYPES } = await import('../data/onlineSpawns.js');
  let inserted = [];
  const order = [];
  NPC.deleteMany = async () => order.push('delete');
  NPC.insertMany = async docs => { order.push('insert'); inserted = docs; return docs; };
  NPC.find = async () => inserted;
  NPCInstance.countDocuments = async () => 0;
  const spawned = [];
  const npcManager = {
    syncOnlineSpawns: async () => order.push('sync'),
    spawnNPCsByType: async t => spawned.push(t.npcTypeId)
  };
  let body;
  await seedNPCs({ app: { locals: { npcManager } } }, { json: b => { body = b; }, status() { return this; } });
  assert.equal(body.success, true);
  assert.deepEqual(order, ['delete', 'insert', 'sync'], 'sincroniza con el contenido (ediciones del admin) tras insertar');
  for (const base of BASE_MONSTER_TYPES) {
    assert.deepEqual(inserted.find(d => d.npcTypeId === base.npcTypeId), base, `tipo ${base.npcTypeId} igual que data/onlineSpawns.js`);
  }
  assert.ok(inserted.some(d => d.npcTypeId === 100), 'incluye el Sacerdote');
  assert.ok(spawned.includes(1) && spawned.includes(100));
});

console.log(`\n${passed} tests OK`);
