// Función común de los mensajes que leen, cambian y guardan el personaje (socket/characterAction.js)
// y algunos handlers repartidos por temas, con un socket y una BD falsos.
import assert from 'assert';
import { createCharacterAction, createSocketQueue } from '../socket/characterAction.js';
import registerBankHandlers from '../socket/handlers/bank.js';
import registerCharacterHandlers from '../socket/handlers/character.js';

function fakeSocket(id = 's1') {
  const handlers = {}, emitted = [];
  return {
    id, handlers, emitted,
    on: (ev, fn) => { handlers[ev] = fn; },
    emit: (ev, data) => { emitted.push([ev, data]); return true; },
    to: () => ({ emit: (ev, data) => emitted.push(['room:' + ev, data]) }),
    last: (ev) => emitted.filter(e => e[0] === ev).at(-1)?.[1]
  };
}
function fakeCharacter(fields) {
  const c = { saves: 0, ...fields, markModified() {}, async save() { c.saves++; } };
  return c;
}
function setup(character, player = { characterId: 'c1', username: 'Ana', map: 'newbie_city' }) {
  const socket = fakeSocket();
  const players = new Map([[socket.id, player]]);
  const Character = { reads: 0, async findById() { Character.reads++; return character; } };
  const serial = createSocketQueue();
  const characterAction = createCharacterAction({ socket, players, Character, serial });
  return { socket, players, Character, serial, characterAction, player };
}

// --- run decide si se guarda ---
{
  const c = fakeCharacter({});
  const { socket, characterAction } = setup(c);
  const order = [];
  await characterAction('a', () => () => {})({});
  assert.strictEqual(c.saves, 1, 'función → guarda');
  await characterAction('a2', () => true)({});
  assert.strictEqual(c.saves, 1, 'true (lo que devuelve socket.io emit) → no guarda');
  await characterAction('b', () => socket.emit('rechazo'))({});
  assert.strictEqual(c.saves, 1, 'emit (rechazo) → no guarda');
  await characterAction('c', () => { order.push('run'); return () => order.push(`reply tras ${c.saves} guardados`); })({});
  assert.deepStrictEqual(order, ['run', 'reply tras 2 guardados'], 'función → guarda y luego contesta');
  await characterAction('d', () => undefined)({});
  assert.strictEqual(c.saves, 2, 'nada → no guarda');
}

// --- before: corta sin leer la BD y pasa su resultado como pre ---
{
  const c = fakeCharacter({});
  const { characterAction, Character } = setup(c);
  await characterAction('x', () => () => {}, { before: () => false })({});
  assert.strictEqual(Character.reads, 0, 'before=false no lee el personaje');
  let got;
  await characterAction('y', ({ pre }) => { got = pre; }, { before: () => ({ npc: 7 }) })({});
  assert.deepStrictEqual(got, { npc: 7 });
}

// --- errores: onError y no se guarda; la cola sigue funcionando ---
{
  const c = fakeCharacter({});
  const { characterAction } = setup(c);
  let errored = null;
  const origError = console.error; console.error = () => {};
  await characterAction('boom', () => { throw new Error('x'); }, { onError: (e, p) => { errored = p.username; } })({});
  console.error = origError;
  assert.strictEqual(errored, 'Ana');
  assert.strictEqual(c.saves, 0);
  await characterAction('ok', () => () => {})({});
  assert.strictEqual(c.saves, 1, 'la cola no se queda bloqueada tras un error');
}

// --- la cola del socket procesa en orden de llegada aunque el primero tarde más ---
{
  const c = fakeCharacter({});
  const { characterAction } = setup(c);
  const order = [];
  const slow = characterAction('slow', async () => { await new Promise(r => setTimeout(r, 20)); order.push(1); });
  const fast = characterAction('fast', async () => { order.push(2); });
  slow({}); await fast({});
  assert.deepStrictEqual(order, [1, 2]);
}

// --- jugador desconectado o personaje inexistente: no hace nada ---
{
  const { socket, players, characterAction } = setup(null);
  let ran = false;
  await characterAction('z', () => { ran = true; })({});
  assert.strictEqual(ran, false, 'sin personaje no se ejecuta');
  players.delete(socket.id);
  await characterAction('z', () => { ran = true; })({});
  assert.strictEqual(ran, false, 'sin jugador no se ejecuta');
}

// --- banco: rechazos sin BD y operación que guarda y sincroniza ---
{
  const c = fakeCharacter({ inventory: [{ slot: 0, itemId: 'APPLE', quantity: 5 }], bank: { items: [], gold: 0 }, stats: { gold: 100 } });
  const env = setup(c);
  const synced = [];
  let safe = false;
  registerBankHandlers(env.socket, {
    mapManager: { isSafeZone: () => safe },
    tradeSystem: { trades: new Map() },
    syncInventory: (sid, ch) => synced.push(ch.stats.gold),
    characterAction: env.characterAction
  });
  await env.socket.handlers.bank_op({ action: 'deposit', slot: 0 });
  assert.match(env.socket.last('bank_error').reason, /ciudades/);
  assert.strictEqual(env.Character.reads, 0);
  safe = true;
  await env.socket.handlers.bank_open();
  assert.deepStrictEqual(env.socket.last('bank_state'), { items: [], gold: 0 });
  await env.socket.handlers.bank_op({ action: 'deposit', slot: 0, quantity: 2 });
  assert.strictEqual(c.saves, 1, 'el depósito se guarda');
  assert.deepStrictEqual(env.socket.last('bank_state').items, [{ itemId: 'APPLE', quantity: 2 }]);
  assert.strictEqual(synced.length, 1, 'y se manda el inventario real');
  await env.socket.handlers.bank_op({ action: 'deposit', slot: 9 });
  assert.ok(env.socket.last('bank_error'));
  assert.strictEqual(c.saves, 1, 'un rechazo no guarda');
}

// --- personaje: punto de habilidad y facción guardan solo si salen bien ---
{
  const c = fakeCharacter({ skills: { fishing: 1 }, skillPoints: 0, stats: { level: 1, gold: 0 }, faction: 'ciudadano', criminalStatus: 0 });
  const env = setup(c);
  registerCharacterHandlers(env.socket, {
    Character: env.Character, connectedPlayers: env.players, adminLockedSockets: new Set(),
    npcManager: {}, guardSystem: {}, petSystem: {}, trainSkill: () => null,
    acceptReportedInventory: () => ({}), characterAction: env.characterAction
  });
  await env.socket.handlers.spend_skill_point({ skill: 'fishing' });
  assert.strictEqual(env.socket.last('skill_point_result').success, false, 'sin puntos no sube');
  assert.strictEqual(c.saves, 0);
  await env.socket.handlers.set_faction({ faction: 'nada' });
  assert.strictEqual(env.socket.last('faction_changed').success, false);
  assert.strictEqual(c.saves, 0);
}
// update_stats bloqueado por el admin: no se lee ni se guarda
{
  const c = fakeCharacter({ stats: { hp: 10 } });
  const env = setup(c);
  registerCharacterHandlers(env.socket, {
    Character: env.Character, connectedPlayers: env.players, adminLockedSockets: new Set([env.socket.id]),
    characterAction: env.characterAction
  });
  await env.socket.handlers.update_stats({ stats: { hp: 1 } });
  assert.strictEqual(env.Character.reads, 0);
  assert.strictEqual(c.saves, 0);
}

console.log('✅ testCharacterAction OK');
