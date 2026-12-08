import assert from 'assert';
import { checkFactionChange } from '../systems/FactionRules.js';
import { GAME_CONFIG } from '../config/gameConfig.js';

const cfg = GAME_CONFIG.factions;
const p = (o) => ({ faction: 'neutral', level: 10, gold: 1000, criminalStatus: 0, ...o });

let r = checkFactionChange(p(), 'ciudadano', cfg);
assert.ok(r.ok, 'neutral, nivel 10, 1000 oro, sin crímenes puede unirse');
assert.strictEqual(r.cost, 500, 'cuesta 500 de oro');

assert.ok(!checkFactionChange(p({ level: 4 }), 'criminal', cfg).ok, 'nivel < 5 no puede');
assert.ok(checkFactionChange(p({ level: 5 }), 'criminal', cfg).ok, 'nivel 5 sí');
assert.ok(!checkFactionChange(p({ gold: 499 }), 'caos', cfg).ok, 'menos de 500 de oro no puede');
assert.ok(checkFactionChange(p({ gold: 500 }), 'caos', cfg).ok, '500 de oro justos sí');
assert.ok(!checkFactionChange(p({ criminalStatus: 20 }), 'ciudadano', cfg).ok, 'criminal no entra en Ciudadano');
assert.ok(!checkFactionChange(p({ criminalStatus: 60 }), 'armada', cfg).ok, 'criminal no entra en Armada');
assert.ok(checkFactionChange(p({ criminalStatus: 19 }), 'armada', cfg).ok, 'criminalidad 19 sí entra en Armada');
assert.ok(checkFactionChange(p({ criminalStatus: 60 }), 'criminal', cfg).ok, 'criminal sí entra en Criminal');
assert.ok(!checkFactionChange(p({ faction: 'ciudadano' }), 'criminal', cfg).ok, 'hay que abandonar antes');
assert.ok(!checkFactionChange(p({ faction: 'ciudadano' }), 'ciudadano', cfg).ok, 'ya pertenece');
assert.ok(!checkFactionChange(p(), 'pirata', cfg).ok, 'facción no válida');

r = checkFactionChange(p({ faction: 'ciudadano', level: 1, gold: 0, criminalStatus: 90 }), 'neutral', cfg);
assert.ok(r.ok && r.cost === 0, 'abandonar siempre se puede y es gratis');
assert.ok(!checkFactionChange(p(), 'neutral', cfg).ok, 'neutral no puede abandonar');

console.log('✅ testFactions OK');
