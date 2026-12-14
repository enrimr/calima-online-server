// node src/tests/testPlayerDeath.js — la muerte la decide el servidor (vida 0), aunque el juego no avise
import assert from 'assert';
import { deathDrops, collectNewDeaths, processDeath } from '../systems/PlayerDeath.js';
import { GroundItems, publicDrop } from '../systems/GroundItems.js';
import { readServerSource } from './serverSource.js';

// Reparto: todo menos la barca, alrededor del jugador (o en su casilla si no se puede pisar)
const r = deathDrops({ inventory: [{ itemId: 'BOAT', quantity: 1 }, { itemId: 'SWORD', quantity: 1 }, { itemId: 'WOOD', quantity: 5 }, null],
  map: 'm1', x: 10, y: 10, isWalkable: () => false, rnd: () => 0 });
assert.deepStrictEqual(r.inventory.map(i => i.itemId), ['BOAT']);
assert.deepStrictEqual(r.drops, [{ itemId: 'SWORD', qty: 1, map: 'm1', x: 10, y: 10 }, { itemId: 'WOOD', qty: 5, map: 'm1', x: 10, y: 10 }]);
const r2 = deathDrops({ inventory: [{ itemId: 'WOOD', quantity: 1 }], map: 'm1', x: 10, y: 10, rnd: () => 0 });
assert.deepStrictEqual([r2.drops[0].x, r2.drops[0].y], [8, 8]);

// Solo los muertos según el servidor y una sola vez
const players = new Map([
  ['a', { characterId: 'ca', username: 'A', hp: 0, isAlive: true, isGhost: false, map: 'm1', position: { x: 5, y: 5 } }],
  ['b', { characterId: 'cb', username: 'B', hp: 30, isAlive: true, isGhost: false }],
  ['c', { characterId: 'cc', username: 'C', hp: 0, isAlive: false, isGhost: true, deathHandled: true }],
  ['bot:1', { isBot: true, hp: 0 }]
]);
const deaths = collectNewDeaths(players);
assert.deepStrictEqual(deaths.map(([sid, , was]) => [sid, was]), [['a', true]]);
assert.deepStrictEqual([players.get('a').isGhost, players.get('a').isAlive], [true, false]);
assert.strictEqual(collectNewDeaths(players).length, 0);

// Procesar: guarda muerto y sin objetos, los deja en el suelo compartido y avisa
const emitted = [];
const io = { to: room => ({ emit: (ev, d) => emitted.push([room, ev, d]) }) };
const character = {
  inventory: [{ itemId: 'SWORD', quantity: 1 }, { itemId: 'BOAT', quantity: 1 }],
  equipment: { weapon: 'SWORD', shield: null }, stats: { hp: 12 }, state: { isAlive: true },
  markModified() {}, async save() { this.saved = true; }
};
const groundItems = new GroundItems();
let cleared = false;
await processDeath('a', players.get('a'), true, {
  io, groundItems, publicDrop, Character: { findById: async () => character },
  npcManager: { clearPlayerAsTarget: async () => { cleared = true; } },
  guardSystem: { onPlayerDied: () => 0 }, mapManager: { isWalkable: () => true }
});
assert.ok(cleared && character.saved);
assert.deepStrictEqual([character.stats.hp, character.state.isAlive, character.equipment.weapon], [0, false, null]);
assert.deepStrictEqual(character.inventory.map(i => i.itemId), ['BOAT']);
assert.deepStrictEqual(groundItems.list('m1').map(d => d.itemId), ['SWORD']);
assert.deepStrictEqual(emitted.map(([room, ev]) => `${room}:${ev}`), ['m1:player_state_changed', 'm1:ground_item_added', 'a:player_died']);

// Cableado: comprobación periódica, al entrar muerto no se repite y al resucitar se rearma
const src = readServerSource();
assert.ok(src.includes('collectNewDeaths(connectedPlayers)'));
assert.ok(src.includes('playerData.deathHandled = playerData.isGhost'));
assert.ok(src.includes('player.deathHandled = false'));
console.log('✅ testPlayerDeath OK');
