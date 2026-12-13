// node src/tests/testSkillTraining.js — puntos de habilidad, Navegación y Domar subidos por el servidor
import assert from 'assert';
import fs from 'fs';
import { initialSkillPoints, ensureSkillPoints, spendSkillPoint, tameAttemptExp, SkillAccrual, serverSkillKey } from '../systems/SkillTraining.js';
import { gainSkillExp } from '../systems/Economy.js';
import Character from '../models/Character.js';

// Personajes antiguos: puntos = 10 por nivel menos lo ya puesto en skills de puntos
assert.strictEqual(initialSkillPoints({ stats: { level: 1 }, skills: {} }), 0);
assert.strictEqual(initialSkillPoints({ stats: { level: 5 }, skills: { sword: 11, meditation: 6, mining: 50, taming: 30 } }), 40 - 10 - 5);
assert.strictEqual(initialSkillPoints({ stats: { level: 2 }, skills: { combat: 90 } }), 0);
const c = { stats: { level: 3 }, skills: { meditation: 0 } };
assert.strictEqual(ensureSkillPoints(c), 20);
c.skillPoints = 2;
assert.strictEqual(ensureSkillPoints(c), 2, 'si ya los tiene guardados no se recalculan');

// Gastar puntos: claves del web o del servidor, +1 nivel, sin pasar de 100 ni sin puntos
let r = spendSkillPoint(c, 'MEDITATE');
assert.deepStrictEqual([r.ok, r.key, r.level, r.skillPoints, c.skills.meditation], [true, 'meditation', 2, 1, 2]);
r = spendSkillPoint(c, 'COMBAT');
assert.deepStrictEqual([r.ok, c.skills.combat, c.skillPoints], [true, 2, 0]);
r = spendSkillPoint(c, 'SURVIVAL');
assert.deepStrictEqual([r.ok, r.reason, c.skills.survival], [false, 'no_points', undefined]);
c.skillPoints = 1; c.skills.navigation = 100;
assert.strictEqual(spendSkillPoint(c, 'navigation').reason, 'max_level');
assert.strictEqual(spendSkillPoint(c, 'GOD_MODE').reason, 'unknown_skill');
assert.strictEqual(c.skillPoints, 1);
assert.strictEqual(serverSkillKey('HIDING'), 'stealth');

// Subir de nivel da 10 puntos (y a un personaje antiguo, los que le tocaban)
const ch = new Character({ userId: '000000000000000000000001', name: 'Prueba', class: 'guerrero' });
ch.stats.level = 4;
ch.levelUp();
assert.strictEqual(ch.skillPoints, 40);
ch.levelUp();
assert.strictEqual(ch.skillPoints, 50);
assert.ok(Character.schema.path('skills.combat') && Character.schema.path('skills.stabbing'), 'skills nuevas en el modelo');

// Domar: misma exp que tameAttemptExp del web
assert.strictEqual(tameAttemptExp({ success: true, level: 3 }), 55);
assert.strictEqual(tameAttemptExp({ reason: 'failed', level: 3 }), 25);
assert.strictEqual(tameAttemptExp({ reason: 'has_pet' }), 5);
assert.strictEqual(tameAttemptExp({ reason: 'too_far' }), 0);

// Navegación y Domar usan las claves y modificadores del web
const skills = { navigation: 1 }, skillExp = {};
const g = gainSkillExp({ skills, skillExp, cls: 'pirata', skill: 'NAVIGATION', baseExp: 25, times: 4 });
assert.strictEqual(g.key, 'navigation');
assert.strictEqual(skills.navigation, 2);
const t = gainSkillExp({ skills, skillExp, cls: 'druida', skill: 'TAMING', baseExp: 5 });
assert.strictEqual(t.key, 'taming');
assert.strictEqual(skillExp.taming, 5);

// Acumulador: agrupa por skill y exp
const acc = new SkillAccrual();
acc.add('NAVIGATION', 25); acc.add('NAVIGATION', 25); acc.add('TAMING', 4); acc.add('TAMING', 0);
assert.deepStrictEqual(acc.drain(), [{ skill: 'NAVIGATION', baseExp: 25, times: 2 }, { skill: 'TAMING', baseExp: 4, times: 1 }]);
assert.strictEqual(acc.size, 0);

// server.js: update_stats ya no acepta skills del cliente; tame_npc no usa data.taming
const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const upd = src.slice(src.indexOf("socket.on('update_stats'"), src.indexOf("socket.on('update_stats'") + 6000);
assert.ok(!/character\.skills\s*\[|Object\.assign\(character\.skills/.test(upd), 'update_stats no toca skills');
assert.ok(!/data\?\.taming/.test(src), 'tame_npc no usa la skill del cliente');
assert.ok(/socket\.on\('spend_skill_point'/.test(src) && /accrueSkill\(socket\.id, 'NAVIGATION'/.test(src));
// skill_training dice cuántas acciones incluye: la web descuenta lo que ya estimó
assert.ok(/times: \(last\[it\.skill\]\?\.times \|\| 0\) \+ it\.times/.test(src), 'skill_training manda times');

console.log('✅ testSkillTraining OK');
process.exit(0);
