// node src/tests/testSessionTakeover.js — recargar la página no deja al personaje muerto
import assert from 'assert';
import { evictStaleSessions, isCurrentSession } from '../systems/SessionTakeover.js';
import { collectNewDeaths, processDeath } from '../systems/PlayerDeath.js';
import { createCharacterAction } from '../socket/characterAction.js';

// 1) La sesión nueva expulsa a la vieja del mismo personaje (y solo a esa)
const oldP = { characterId: 'c1', username: 'Ana', hp: 0, isAlive: true, map: 'dark_forest_center', position: { x: 3, y: 4 } };
const newP = { characterId: 'c1', username: 'Ana', hp: 80, isAlive: true, map: 'newbie_city', position: { x: 25, y: 15 } };
const other = { characterId: 'c2', username: 'Bea', hp: 50, isAlive: true };
const players = new Map([['old', oldP], ['new', newP], ['b', other]]);
const seen = [];
const out = evictStaleSessions(players, { toString: () => 'c1' }, 'new', (sid) => seen.push([sid, players.has(sid)]));
assert.deepStrictEqual(out.map(([s]) => s), ['old']);
assert.deepStrictEqual(seen, [['old', true]], 'beforeRemove ve la sesión aún en la lista');
assert.ok(oldP.evicted && !newP.evicted && !other.evicted);
assert.deepStrictEqual([...players.keys()], ['new', 'b']);

// 2) El chequeo de muertes ya no ve a la sesión vieja (antes la mataba por vida 0)
assert.deepStrictEqual(collectNewDeaths(players), []);

// 3) Una muerte de la sesión vieja ya en cola no guarda nada en la BD
let reads = 0;
const Character = { findById: async () => { reads++; return { save: async () => assert.fail('no debe guardar') }; } };
const deps = { io: { to: () => ({ emit() {} }) }, Character, npcManager: { clearPlayerAsTarget: async () => {} },
  guardSystem: { onPlayerDied: () => 0 }, groundItems: {}, mapManager: {}, publicDrop: x => x };
await processDeath('old', oldP, true, deps);
assert.strictEqual(reads, 0);

// 4) Un update_stats de la sesión vieja que ya estaba en marcha no pisa a la nueva
let saved = 0;
const char = { save: async () => { saved++; } };
const stale = { characterId: 'c1' };
const ps = new Map([['s1', stale]]);
const action = createCharacterAction({ socket: { id: 's1' }, players: ps, Character: { findById: async () => char }, serial: f => f });
const h = action('update_stats', async () => { stale.evicted = true; return () => {}; }, { queue: false });
await h({});
assert.strictEqual(saved, 0);
delete stale.evicted;
await action('update_stats', async () => () => {}, { queue: false })({});
assert.strictEqual(saved, 1);

// 5) Sesión vigente según characterSockets
const cs = new Map([['c1', 'new']]);
assert.strictEqual(isCurrentSession(cs, 'c1', 'new'), true);
assert.strictEqual(isCurrentSession(cs, 'c1', 'old'), false);
assert.strictEqual(isCurrentSession(cs, 'c9', 'x'), true);

console.log('✅ testSessionTakeover: OK');
