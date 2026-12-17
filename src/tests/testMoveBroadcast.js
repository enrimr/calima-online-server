/**
 * player_moved por cercanía: los cercanos reciben cada paso; los lejanos, cada farIntervalMs
 * y siempre la última posición. Ejecutar: node src/tests/testMoveBroadcast.js
 */
import assert from 'node:assert';
import { createMoveBroadcaster } from '../systems/MoveBroadcast.js';

const sent = [];
const io = {
  to(target) {
    return {
      emit: (ev, data) => sent.push({ to: target, ev, data }),
      except: (ex) => ({ emit: (ev, data) => sent.push({ to: target, except: ex, ev, data }) })
    };
  }
};
const players = new Map([
  ['me', { map: 'm', position: { x: 10, y: 10 } }],
  ['near', { map: 'm', position: { x: 20, y: 5 } }],
  ['far', { map: 'm', position: { x: 60, y: 10 } }],
  ['other', { map: 'x', position: { x: 10, y: 10 } }]
]);
let t = 10000;
const b = createMoveBroadcaster({ io, connectedPlayers: players, radius: 18, farIntervalMs: 50, now: () => t });
const me = players.get('me');

b.broadcast('me', me); // primer paso: a todo el mapa
assert.deepStrictEqual(sent.pop(), { to: 'm', except: 'me', ev: 'player_moved', data: { socketId: 'me', position: me.position } });

t += 10; me.position = { x: 11, y: 10 };
b.broadcast('me', me);
assert.strictEqual(sent.length, 1);
assert.deepStrictEqual(sent.pop().to, ['near'], 'solo el cercano del mismo mapa');

t += 10; b.broadcast('me', me, { force: true }); // cambio de mapa: a todos
assert.strictEqual(sent.pop().to, 'm');
assert.strictEqual(me._farTimer, null, 'el envío completo cancela el diferido');

t += 10; me.position = { x: 12, y: 10 };
b.broadcast('me', me);
sent.length = 0;
await new Promise(r => setTimeout(r, 80)); // se para: los lejanos reciben la última posición
assert.strictEqual(sent.length, 1);
assert.strictEqual(sent[0].to, 'm');
assert.deepStrictEqual(sent[0].data.position, { x: 12, y: 10 });

// Si se desconecta antes, no se envía nada
sent.length = 0; t += 10; b.broadcast('me', me); sent.length = 0;
b.forget(me); players.delete('me');
await new Promise(r => setTimeout(r, 80));
assert.strictEqual(sent.length, 0);
console.log('✅ testMoveBroadcast OK');
