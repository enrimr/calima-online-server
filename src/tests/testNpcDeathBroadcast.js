/**
 * Muerte por un NPC (el cliente reporta vida 0 en update_stats): los demás jugadores del mapa
 * reciben player_state_changed como en PvP, una sola vez.
 * Ejecutar: node src/tests/testNpcDeathBroadcast.js
 */
import assert from 'assert';
import registerCharacterHandlers from '../socket/handlers/character.js';

const handlers = {};
const sent = [];
const socket = {
  id: 'sockA',
  on: (ev, fn) => { handlers[ev] = fn; },
  emit: (ev, data) => sent.push({ to: 'self', ev, data }),
  to: (room) => ({ emit: (ev, data) => sent.push({ to: room, ev, data }) })
};
const player = { socketId: 'sockA', username: 'Ana', map: 'training_fields', hp: 0, maxHp: 120, isAlive: true, isGhost: false, characterId: 'c1' };
const character = {
  stats: { hp: 30, maxHp: 120, mana: 0, maxMana: 0, gold: 10, level: 1, experience: 0 },
  state: { isAlive: true }, inventory: [], equipment: {},
  markModified() {}, save: async () => {}, getExpForNextLevel: () => 100, toObject() { return this; }
};
const characterAction = (name, run) => async (data) => {
  const r = await run({ player, character, data: data ?? {} });
  if (typeof r === 'function') await r();
};
registerCharacterHandlers(socket, {
  Character: {}, connectedPlayers: new Map([['sockA', player]]), adminLockedSockets: new Set(),
  npcManager: { clearPlayerAsTarget: async () => {} }, guardSystem: { onPlayerDied: () => 0 },
  petSystem: {}, trainSkill: () => null, acceptReportedInventory: () => ({ equipment: null }), characterAction
});

await handlers.update_stats({ stats: { hp: 0 } });
const deaths = sent.filter(s => s.ev === 'player_state_changed');
assert.strictEqual(deaths.length, 1, 'un aviso de muerte');
assert.strictEqual(deaths[0].to, 'training_fields', 'a los demás del mapa');
assert.deepStrictEqual(
  [deaths[0].data.socketId, deaths[0].data.isGhost, deaths[0].data.isAlive, deaths[0].data.hp, deaths[0].data.reason],
  ['sockA', true, false, 0, 'death']);
assert.strictEqual(player.isGhost, true);

// Ya es fantasma: reportar otra vez vida 0 no repite el aviso
await handlers.update_stats({ stats: { hp: 0 } });
assert.strictEqual(sent.filter(s => s.ev === 'player_state_changed').length, 1);

console.log('✅ testNpcDeathBroadcast OK');
