/**
 * Tests del sistema de guardias del servidor.
 * Ejecutar: node src/tests/testGuards.js
 */
import assert from 'assert';
import { GuardSystem } from '../systems/GuardSystem.js';
import { getInstance as getMapManager } from '../systems/MapManager.js';

const emitted = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
const of = (ev) => emitted.filter((e) => e.ev === ev);

// Mapa falso 20x20 todo transitable con un muro en (5,3)
const mapManager = {
  getAllMapIds: () => ['town', 'field'],
  getMapNPCs: (id) => id === 'town'
    ? [{ type: 'merchant', x: 1, y: 1 }, { type: 'guard_city', name: 'Guardia Real', x: 5, y: 5 }]
    : [],
  isWalkable: (map, x, y) => x >= 0 && y >= 0 && x < 20 && y < 20 && !(x === 5 && y === 3)
};
let now = 1000;
const players = new Map();
const gs = new GuardSystem({ io, mapManager, connectedPlayers: players, now: () => now, rnd: () => 0 });
assert.strictEqual(gs.load(), 1, 'carga solo los guardias (type guard*)');
const guard = gs.guards.get('town#1');
assert.ok(guard, 'id = mapa#índice');

// Estado inicial
gs.sendState('s1', 'town');
assert.deepStrictEqual(of('guards_state')[0].data.guards, [{ guardId: 'town#1', index: 1, x: 5, y: 5, hp: 200, maxHp: 200, alive: true, paralyzedMs: 0 }]);

// Ciudadano cerca: no se mueve
players.set('s1', { username: 'Ana', map: 'town', position: { x: 8, y: 5 }, hp: 100, isAlive: true, criminalStatus: 10 });
for (let i = 0; i < 5; i++) { now += 500; gs.tick(); }
assert.deepStrictEqual([guard.x, guard.y], [5, 5], 'no persigue a ciudadanos');

// Criminal lejos (> rango): no persigue
const ana = players.get('s1');
ana.criminalStatus = 80;
ana.position = { x: 15, y: 5 };
now += 500; gs.tick();
assert.deepStrictEqual([guard.x, guard.y], [5, 5], 'no persigue fuera de rango');

// Criminal en rango: se acerca y ataca
ana.position = { x: 8, y: 5 };
now += 500; gs.tick();
assert.deepStrictEqual([guard.x, guard.y], [6, 5], 'avanza hacia el criminal');
assert.ok(of('guard_moved').some((e) => e.room === 'town' && e.data.x === 6), 'avisa del movimiento al mapa');
now += 500; gs.tick();
assert.deepStrictEqual([guard.x, guard.y], [7, 5], 'queda adyacente');
now += 500; gs.tick();
const atk = of('npc_attacked_player');
assert.strictEqual(atk.length, 1, 'ataca al estar adyacente');
assert.strictEqual(atk[0].room, 's1');
assert.strictEqual(atk[0].data.damage, 15, 'daño en rango 15-25');
assert.strictEqual(ana.hp, 85, 'el servidor descuenta la vida del jugador');
now += 300; gs.tick();
assert.strictEqual(of('npc_attacked_player').length, 1, 'respeta el cooldown de ataque');
now += 800; gs.tick();
assert.strictEqual(of('npc_attacked_player').length, 2, 'vuelve a atacar tras el cooldown');

// Muerte: justicia
let persisted = null;
gs.onJustice = (p, v) => { persisted = v; };
assert.strictEqual(gs.onPlayerDied('s1'), 8, 'reduce el 10% de la criminalidad');
assert.strictEqual(ana.criminalStatus, 72);
assert.strictEqual(persisted, 72, 'persiste la nueva criminalidad');
assert.strictEqual(of('guard_justice')[0].data.criminalStatus, 72);
assert.strictEqual(gs.onPlayerDied('s1'), 0, 'sin golpe reciente no hay justicia');

// Fantasma: no lo ataca y el guardia vuelve a su puesto
ana.isGhost = true; ana.hp = 0;
const before = of('npc_attacked_player').length;
for (let i = 0; i < 10; i++) { now += 1000; gs.tick(); }
assert.strictEqual(of('npc_attacked_player').length, before, 'no ataca a fantasmas');
assert.deepStrictEqual([guard.x, guard.y], [5, 5], 'vuelve a su puesto');

// Rodea muros: criminal arriba con muro en medio
ana.isGhost = false; ana.hp = 100;
ana.position = { x: 5, y: 1 };
for (let i = 0; i < 6; i++) { now += 500; gs.tick(); }
assert.ok(Math.abs(guard.x - 5) + Math.abs(guard.y - 1) <= 2, 'avanza aunque haya un muro');
assert.ok(!(guard.x === 5 && guard.y === 3), 'nunca pisa un muro');

// Otro mapa: no le afecta
ana.map = 'field';
gs.clearPlayer('s1');
const atk2 = of('npc_attacked_player').length;
for (let i = 0; i < 5; i++) { now += 1000; gs.tick(); }
assert.strictEqual(of('npc_attacked_player').length, atk2, 'no ataca en otros mapas');

// ===== Atacar / paralizar / envenenar guardias =====
ana.map = 'town'; ana.criminalStatus = 0; ana.hp = 100; ana.isGhost = false;
Object.assign(guard, { x: 5, y: 5 });
ana.position = { x: 9, y: 5 };
let r = gs.damageGuard('town#1', 's1', 30, 'melee');
assert.ok(!r.success && /alcance/.test(r.reason), 'cuerpo a cuerpo requiere estar adyacente');
r = gs.damageGuard('town#1', 's1', 30, 'ranged');
assert.ok(r.success && r.hp === 170 && !r.died, 'a distancia sí');
assert.strictEqual(of('guard_hp_changed').at(-1).data.hp, 170, 'avisa al mapa de la vida del guardia');
now += 500; gs.tick();
assert.deepStrictEqual([guard.x, guard.y], [6, 5], 'persigue a quien le ataca aunque no sea criminal');

r = gs.castStatus('town#1', 's1', { effect: 'paralyzed', duration: 5000, range: 6 });
assert.ok(r.success && gs.isParalyzed('town#1'), 'paralizado');
assert.ok(of('npc_status_changed').some((e) => e.data.instanceId === 'town#1' && e.data.active), 'avisa de la parálisis');
for (let i = 0; i < 4; i++) { now += 1000; gs.tick(); }
assert.deepStrictEqual([guard.x, guard.y], [6, 5], 'paralizado no se mueve');
now += 1500; gs.tick();
assert.ok(!gs.isParalyzed('town#1'), 'la parálisis termina');
assert.ok(of('npc_status_changed').some((e) => e.data.effect === 'paralyzed' && e.data.active === false), 'avisa del fin');

const hpBefore = guard.hp;
gs.castStatus('town#1', 's1', { effect: 'poisoned', min: 3, max: 5, ticks: 2, interval: 2000, range: 6 });
for (let i = 0; i < 5; i++) { now += 1000; gs.tick(); }
assert.strictEqual(guard.hp, hpBefore - 6, 'el veneno hace daño por ticks (2 x 3)');
assert.strictEqual(guard.poison, null, 'el veneno termina');

ana.position = { x: guard.x + 1, y: guard.y };
r = gs.damageGuard('town#1', 's1', 999, 'melee');
assert.ok(r.success && r.died && !guard.alive, 'el guardia muere');
assert.strictEqual(of('guard_died').length, 1);
assert.strictEqual(gs.damageGuard('town#1', 's1', 10).success, false, 'muerto no se puede atacar');
assert.strictEqual(gs.getGuardsInMap('town')[0].alive, false);
now += 60001; gs.tick();
assert.ok(guard.alive && guard.hp === 200 && guard.x === 5 && guard.y === 5, 'reaparece en su puesto');
assert.strictEqual(of('guard_respawned').length, 1);
ana.isGhost = true;
assert.strictEqual(gs.damageGuard('town#1', 's1', 10, 'ranged').success, false, 'los fantasmas no atacan');
ana.isGhost = false;

// Mapas reales: newbie_city y mountain_city tienen guardias en casillas transitables
const real = getMapManager();
await real.loadAllMaps();
const gsReal = new GuardSystem({ io, mapManager: real, connectedPlayers: new Map() });
const n = gsReal.load();
assert.ok(n >= 2, `guardias en mapas reales (${n})`);
const maps = new Set([...gsReal.guards.values()].map((g) => g.map));
assert.ok(maps.has('newbie_city') && maps.has('mountain_city'), 'guardias en las ciudades');

console.log(`✅ testGuards: OK (${n} guardias en mapas reales)`);
