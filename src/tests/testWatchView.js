/**
 * Modo «Ver» del admin (systems/WatchView.js, GET /api/admin/watch[/:kind/:id]).
 * Ejecutar: node src/tests/testWatchView.js
 */
import assert from 'assert';
import { cameraFor, listWatchTargets, buildWatchView } from '../systems/WatchView.js';
import { createWatchHandlers } from '../controllers/watchController.js';

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`✅ ${name}`); };

const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill(0));
const maps = new Map([
  ['town', { name: 'Ciudad', safeZone: true, layers: { base: grid(60, 40) },
    npcs: [{ type: 'banker', name: 'Banquero', x: 12, y: 10 }, { type: 'guard_city', name: 'Guardia', x: 50, y: 30 }] }],
  ['field', { name: 'Campo', layers: { base: grid(60, 40) }, npcs: [] }]
]);
const player = (sid, name, map, x, y, extra = {}) =>
  ({ socketId: sid, characterId: `c-${name}`, username: name, map, position: { map, x, y }, level: 5, hp: 50, maxHp: 50, race: 'human', ...extra });
const npc = (map, x, y, extra = {}) => ({
  instance: { position: { map, x, y }, state: { isAlive: true, hp: 10, maxHp: 20, isInCombat: false }, target: { type: 'none', id: null }, ...extra.instance },
  npcType: { npcTypeId: 7, name: 'Lobo', stats: { level: 3 }, behavior: { hostile: true } }
});
const src = {
  players: [
    player('s1', 'Ana', 'town', 10, 10),
    player('s2', 'Beto', 'town', 14, 12, { hiddenUntil: Date.now() + 60000 }),
    player('s3', 'Lejos', 'town', 45, 35),
    player('s4', 'Otro', 'field', 10, 10),
    { socketId: 'bot:1', username: 'Bot', position: { map: 'field', x: 5, y: 5 }, isBot: true, race: 'dwarf' }
  ],
  npcs: new Map([
    ['n1', npc('field', 12, 8, { instance: { target: { type: 'player', id: 's4' } } })],
    ['n2', npc('field', 50, 30)],
    ['dead', npc('field', 11, 11, { instance: { state: { isAlive: false } } })]
  ]),
  maps,
  guards: new Map([['town#1', { x: 15, y: 9, hp: 80, maxHp: 100, alive: true, targetId: 's1' }]]),
  lookOf: () => 'wolf'
};

await test('cámara centrada y sin salirse del mapa (como RendererCore.getCamera)', () => {
  assert.deepStrictEqual(cameraFor(30, 20, 60, 40), { x: 20, y: 14, width: 20, height: 13 });
  assert.deepStrictEqual(cameraFor(0, 0, 60, 40), { x: 0, y: 0, width: 20, height: 13 });
  assert.deepStrictEqual(cameraFor(59, 39, 60, 40), { x: 40, y: 27, width: 20, height: 13 });
});

await test('lista de objetivos: jugadores, bots, criaturas vivas y NPCs fijos', () => {
  const t = listWatchTargets(src);
  assert.deepStrictEqual(t.players.map(p => p.name).sort(), ['Ana', 'Beto', 'Bot', 'Lejos', 'Otro']);
  assert.strictEqual(t.players.find(p => p.name === 'Bot').id, 'bot:1');
  assert.strictEqual(t.players.find(p => p.name === 'Ana').id, 'c-Ana');
  assert.deepStrictEqual(t.npcs.map(n => n.id).sort(), ['n1', 'n2']);
  assert.strictEqual(t.npcs[0].look, 'wolf');
  assert.deepStrictEqual(t.towns.map(n => n.id), ['town:0', 'town:1']);
  assert.strictEqual(t.towns[1].x, 15, 'guardia en su posición actual');
  assert.strictEqual(t.players[0].mapName, maps.get(t.players[0].map).name);
  assert.ok(!JSON.stringify(t).includes('"s4"') && !JSON.stringify(t).includes('socketId'), 'no expone socketIds');
});

await test('vista de un jugador: solo lo que cabe en su pantalla y en su mapa', () => {
  const v = buildWatchView('player', 'c-Ana', src);
  assert.strictEqual(v.subject.name, 'Ana');
  assert.deepStrictEqual(v.camera, { x: 0, y: 4, width: 20, height: 13 });
  assert.deepStrictEqual(v.players.map(p => p.name).sort(), ['Ana', 'Beto']);
  assert.strictEqual(v.players.find(p => p.name === 'Beto').isHidden, true);
  assert.deepStrictEqual(v.towns.map(n => n.name), ['Banquero', 'Guardia']);
  assert.strictEqual(v.towns[1].inCombat, true);
  assert.strictEqual(v.map.safeZone, true);
});

await test('vista de una criatura: a quién persigue (por nombre) y quién la rodea', () => {
  const v = buildWatchView('npc', 'n1', src);
  assert.strictEqual(v.subject.name, 'Lobo');
  assert.deepStrictEqual(v.subject.target, { type: 'player', name: 'Otro' });
  assert.deepStrictEqual(v.players.map(p => p.name).sort(), ['Bot', 'Otro']);
  assert.deepStrictEqual(v.npcs.map(n => n.id), ['n1'], 'la criatura muerta y la lejana no salen');
});

await test('vista de un bot y de un NPC fijo', () => {
  assert.strictEqual(buildWatchView('player', 'bot:1', src).subject.isBot, true);
  const v = buildWatchView('town', 'town:0', src);
  assert.strictEqual(v.subject.name, 'Banquero');
  assert.ok(v.players.some(p => p.name === 'Ana'));
});

await test('objetivos que ya no están → null', () => {
  assert.strictEqual(buildWatchView('player', 'nadie', src), null);
  assert.strictEqual(buildWatchView('npc', 'dead', src), null);
  assert.strictEqual(buildWatchView('town', 'town:9', src), null);
  assert.strictEqual(buildWatchView('hack', 'x', src), null);
});

await test('controlador: permisos, 404 y respuesta', async () => {
  const { listTargets, getView } = createWatchHandlers(() => src);
  const call = async (fn, req) => {
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
    await fn(req, res);
    return out;
  };
  assert.strictEqual((await call(listTargets, { user: { role: 'user' } })).status, 403);
  const ok = await call(listTargets, { user: { role: 'moderator' } });
  assert.strictEqual(ok.body.success, true);
  assert.strictEqual((await call(getView, { user: { role: 'admin' }, params: { kind: 'player', id: 'nadie' } })).status, 404);
  const v = await call(getView, { user: { role: 'admin' }, params: { kind: 'npc', id: 'n1' } });
  assert.strictEqual(v.body.view.subject.id, 'n1');
});

console.log(`\n${passed} tests OK`);
