// node src/tests/testKickUser.js — al banear se expulsa en el momento a las sesiones abiertas
import assert from 'assert';
import { kickUserSessions, banKickPayload } from '../systems/KickUser.js';
import { PureWebSocketBridge } from '../systems/PureWebSocketBridge.js';

function fakeSocket(id, userId) {
  return { id, userId, events: [], disconnected: false,
    emit(e, d) { this.events.push([e, d]); }, disconnect(c) { this.disconnected = c; } };
}
const a1 = fakeSocket('a1', 'u1'), a2 = fakeSocket('a2', 'u1'), b = fakeSocket('b', 'u2'), anon = fakeSocket('x', undefined);
const io = { sockets: { sockets: new Map([a1, a2, b, anon].map(s => [s.id, s])) } };

// Cliente Godot (WebSocket puro) sin arrancar el servidor real
const bridge = Object.create(PureWebSocketBridge.prototype);
const wsSent = [];
const ws = (name) => ({ name, readyState: 1, closed: null, send(m) { wsSent.push([name, JSON.parse(m)]); }, close(code) { this.closed = code; } });
const wsU1 = ws('g1'), wsU2 = ws('g2');
bridge.wsClients = new Map([[wsU1, { userId: 'u1', socketId: 'ws-1' }], [wsU2, { userId: 'u2', socketId: 'ws-2' }]]);

const payload = banKickPayload({ banReason: 'trampas', bannedUntil: null });
assert.strictEqual(payload.reason, 'banned');
assert.ok(payload.message.includes('permanentemente') && payload.message.includes('trampas'));
assert.ok(banKickPayload({ banReason: 'x', bannedUntil: new Date() }).message.includes('hasta'));

// userId como ObjectId (no string) también casa
const n = kickUserSessions({ io, wsBridge: bridge }, { toString: () => 'u1' }, payload);
assert.strictEqual(n, 3);
for (const s of [a1, a2]) {
  assert.deepStrictEqual(s.events, [['force_disconnect', payload]]);
  assert.strictEqual(s.disconnected, true);
}
assert.strictEqual(b.disconnected, false);
assert.strictEqual(anon.disconnected, false);
assert.strictEqual(wsU1.closed, 4003);
assert.strictEqual(wsU2.closed, null);
assert.deepStrictEqual(wsSent, [['g1', { event: 'force_disconnect', data: payload }]]);

// Sin sesiones abiertas no hace nada
assert.strictEqual(kickUserSessions({ io, wsBridge: bridge }, 'nadie', payload), 0);
assert.strictEqual(kickUserSessions({ io: null }, 'u1', payload), 0);

console.log('✅ testKickUser OK');
