// 🚶 Patrulla de NPCs y bonus de arma en PvP
// Ejecutar: node src/tests/testPatrol.js
import assert from 'assert';
import fs from 'fs';
import { nextPatrolStep, PATROL_RADIUS } from '../systems/Patrol.js';
const readServerSource = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const home = { x: 10, y: 10 };
const free = () => true;

// Sigue recto en su dirección
assert.deepStrictEqual(nextPatrolStep({ x: 10, y: 10, heading: 2 }, home, free), { x: 11, y: 10, heading: 2 });

// En el borde de su zona gira (nunca sale del radio)
const edge = nextPatrolStep({ x: 10 + PATROL_RADIUS, y: 10, heading: 2 }, home, free, { rand: () => 0 });
assert.notStrictEqual(edge.heading, 2);
assert.ok(Math.abs(edge.x - 10) <= PATROL_RADIUS);

// Bloqueado al frente: gira a un lado; todo bloqueado menos atrás: media vuelta
const side = nextPatrolStep({ x: 10, y: 10, heading: 1 }, home, (x, y) => !(x === 10 && y === 9), { rand: () => 0 });
assert.ok([2, 4].includes(side.heading));
const backStep = nextPatrolStep({ x: 10, y: 10, heading: 1 }, home, (x, y) => x === 10 && y === 11);
assert.deepStrictEqual(backStep, { x: 10, y: 11, heading: 3 });

// Totalmente encerrado: no se mueve
assert.strictEqual(nextPatrolStep({ x: 10, y: 10, heading: 1 }, home, () => false), null);

// Fuera de su zona: vuelve hacia el spawn
const ret = nextPatrolStep({ x: 30, y: 12, heading: 2 }, home, free);
assert.deepStrictEqual(ret, { x: 29, y: 12, heading: 4 });

// Patrulla larga: nunca sale del radio
let pos = { x: 10, y: 10, heading: 3 };
const walls = (x, y) => !(x === 12 && y >= 8 && y <= 12);
for (let i = 0; i < 500; i++) {
  const n = nextPatrolStep(pos, home, walls);
  if (n) pos = n;
  assert.ok(Math.max(Math.abs(pos.x - 10), Math.abs(pos.y - 10)) <= PATROL_RADIUS, 'dentro de la zona');
  assert.ok(walls(pos.x, pos.y), 'no atraviesa muros');
}

// Sin spawn conocido: patrulla alrededor de su posición actual
assert.ok(nextPatrolStep({ x: 3, y: 3, heading: 2 }, null, free));

// NPCManager usa la patrulla real; PvP usa el bonus real del arma
const mgr = readServerSource('systems/NPCManager.js');
assert.ok(mgr.includes('nextPatrolStep('), 'patrolMovement usa Patrol.js');
assert.ok(!/TODO: Implementar movimiento de patrulla/.test(mgr));
const combat = readServerSource('socket/handlers/combat.js');
assert.ok(combat.includes('weaponBonus(attackerCharacter.equipment.weapon)'), 'PvP usa WEAPON_BONUS');
assert.ok(!/Bonus temporal\n/.test(combat.split('Bonus de arma equipada')[1]?.slice(0, 300) || ''));

console.log('✅ testPatrol OK');
