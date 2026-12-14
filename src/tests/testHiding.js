// 🥷 Ocultarse: probabilidad, duración, caducidad y comprobaciones
// Ejecutar: node src/tests/testHiding.js
import assert from 'assert';
import {
  hideChance, hideDurationMs, isHidden, canTryHide, attemptHide, reveal,
  HIDE_BASE_CHANCE, HIDE_MAX_CHANCE, HIDE_BASE_MS, HIDE_RETRY_MS
} from '../systems/Hiding.js';
import fs from 'fs';
const readServerSource = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

assert.strictEqual(hideChance(0, 'guerrero'), HIDE_BASE_CHANCE);
assert.ok(hideChance(50, 'guerrero') > hideChance(10, 'guerrero'), 'más habilidad, más probabilidad');
assert.ok(hideChance(10, 'asesino') > hideChance(10, 'guerrero'), 'los pícaros se ocultan mejor');
assert.ok(hideChance(100, 'assassin') <= HIDE_MAX_CHANCE, 'nunca es seguro');
assert.strictEqual(hideChance(-5, 'x'), HIDE_BASE_CHANCE, 'habilidad negativa = 0');
assert.strictEqual(hideDurationMs(0, 'guerrero'), HIDE_BASE_MS);
assert.ok(hideDurationMs(0, 'ladron') > HIDE_BASE_MS, 'el ladrón aguanta más oculto');

const now = 1_000_000;
const p = { class: 'guerrero', hp: 50, isAlive: true };
assert.deepStrictEqual(canTryHide(p, now), { ok: true });
assert.strictEqual(canTryHide({ ...p, isGhost: true }, now).reason, 'dead');
assert.strictEqual(canTryHide({ ...p, hp: 0 }, now).reason, 'dead');

// Falla: no se oculta y hay que esperar para reintentar
const fail = attemptHide(p, 0, now, () => 0.99);
assert.strictEqual(fail.success, false);
assert.strictEqual(isHidden(p, now), false);
assert.strictEqual(canTryHide(p, now + 100).reason, 'cooldown');
assert.deepStrictEqual(canTryHide(p, now + HIDE_RETRY_MS), { ok: true });

// Sale bien: oculto hasta que caduca
const t = now + HIDE_RETRY_MS;
const ok = attemptHide(p, 0, t, () => 0);
assert.strictEqual(ok.success, true);
assert.strictEqual(ok.until, t + HIDE_BASE_MS);
assert.ok(isHidden(p, t + 1));
assert.ok(!isHidden(p, t + HIDE_BASE_MS), 'caduca');
assert.strictEqual(reveal(p, t + 1), true, 'estaba oculto');
assert.ok(!isHidden(p, t + 2));
assert.strictEqual(reveal(p, t + 2), false);
assert.strictEqual(isHidden(null), false);

// Integración: los monstruos ignoran a los ocultos y moverse/atacar descubre
const npc = readServerSource('systems/NPCManager.js');
assert.ok(/if \(player\.isHidden\) continue;/.test(npc), 'los NPC no eligen a un jugador oculto');
assert.ok(/isHidden\(target\)/.test(npc), 'los NPC sueltan a un objetivo que se oculta');
const session = readServerSource('socket/handlers/session.js');
assert.ok(/revealPlayer\(socket\.id, 'move'\)/.test(session), 'moverse descubre');
const combat = readServerSource('socket/handlers/combat.js');
assert.strictEqual((combat.match(/revealPlayer\(socket\.id, 'attack'\)/g) || []).length, 3, 'atacar y hechizar descubren');
assert.ok(/isHidden\(defender\)/.test(combat), 'no se puede atacar en PvP a un oculto');
const character = readServerSource('socket/handlers/character.js');
assert.ok(/socket\.on\('hide'/.test(character), "evento 'hide'");
const server = readServerSource('server.js');
assert.ok(/isHidden: isHidden\(player\)/.test(server), 'la lista de jugadores dice quién está oculto');

console.log('✅ testHiding OK');
