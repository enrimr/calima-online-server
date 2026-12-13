import assert from 'node:assert/strict';
import { PvpEvent, pvpAllowed } from '../systems/PvpEvent.js';

let t = 1000;
const ev = new PvpEvent(() => t);

// Sin evento: en la ciudad no se puede, fuera sí (con criminalidad normal)
assert.equal(pvpAllowed({ mapId: 'newbie_city', isSafeZone: true, event: ev }).allowed, false);
assert.deepEqual(pvpAllowed({ mapId: 'training_fields', isSafeZone: false, event: ev }), { allowed: true, inEvent: false });

// Duración inválida
assert.ok(ev.start({ by: 'mod', minutes: 0 }).error);
assert.ok(ev.start({ by: 'mod', minutes: 500 }).error);
assert.equal(ev.isActive(), false);

// Evento en todas las ciudades
ev.start({ by: 'mod', minutes: 10 });
assert.deepEqual(pvpAllowed({ mapId: 'newbie_city', isSafeZone: true, event: ev }), { allowed: true, inEvent: true });
assert.equal(pvpAllowed({ mapId: 'desert_city', isSafeZone: true, event: ev }).allowed, true);
// Fuera de la ciudad no cambia nada (sigue habiendo criminalidad)
assert.equal(pvpAllowed({ mapId: 'training_fields', isSafeZone: false, event: ev }).inEvent, false);

// Caduca solo
t += 10 * 60000;
assert.equal(ev.isActive(), false);
assert.equal(pvpAllowed({ mapId: 'newbie_city', isSafeZone: true, event: ev }).allowed, false);

// Evento en una sola ciudad
ev.start({ by: 'admin', minutes: 5, maps: ['desert_city'] });
assert.equal(pvpAllowed({ mapId: 'desert_city', isSafeZone: true, event: ev }).allowed, true);
assert.equal(pvpAllowed({ mapId: 'newbie_city', isSafeZone: true, event: ev }).allowed, false);
assert.deepEqual(ev.status().maps, ['desert_city']);

// Terminar a mano
assert.deepEqual(ev.stop(), { stopped: true });
assert.deepEqual(ev.status(), { active: false });

console.log('✅ testPvpEvent OK');

// Controlador admin: permisos, solo ciudades, aviso a todos
const { getPvpEvent, startPvpEvent, stopPvpEvent } = await import('../controllers/pvpEventController.js');
const emitted = [];
const locals = {
  pvpEvent: new PvpEvent(),
  io: { emit: (n, d) => emitted.push([n, d]) },
  mapManager: { maps: new Map([['newbie_city', { safeZone: true }], ['training_fields', { safeZone: false }]]) }
};
const call = (fn, role, body) => {
  const out = {};
  const res = { status(c) { out.status = c; return this; }, json(j) { out.body = j; return this; } };
  fn({ user: { role, username: 'u_' + role }, body, app: { locals } }, res);
  return out;
};
assert.equal(call(startPvpEvent, 'player', { minutes: 5 }).status, 403);
assert.equal(call(startPvpEvent, 'moderator', { minutes: 5, maps: ['training_fields'] }).status, 400);
const ok = call(startPvpEvent, 'moderator', { minutes: 5, maps: ['newbie_city'] });
assert.equal(ok.body.success, true);
assert.deepEqual(ok.body.cities, ['newbie_city']);
assert.equal(emitted.at(-1)[0], 'pvp_event');
assert.equal(emitted.at(-1)[1].active, true);
assert.equal(call(getPvpEvent, 'admin').body.event.startedBy, 'u_moderator');
assert.equal(call(stopPvpEvent, 'admin').body.event.active, false);
assert.equal(emitted.at(-1)[1].active, false);
console.log('✅ testPvpEvent controlador OK');
