/**
 * Pastor (systems/AnimalCare.js): los animales no le atacan, los cura y los fortalece.
 * Ejecutar: node src/tests/testAnimalCare.js
 */
import assert from 'assert';
import NPCManager from '../systems/NPCManager.js';
import { ANIMAL_TYPES, EXTRA_MONSTER_TYPES, BASE_MONSTER_TYPES } from '../data/onlineSpawns.js';
import { isAnimalType, isAnimalCarer, hasAnimalCalm, detectionRangeFor, animalDamageFor, ANIMAL_DAMAGE_REDUCTION, classSpells, empoweredStats, MAX_BONUS_LEVELS } from '../systems/AnimalCare.js';
import { withStarterSpells, SPELL_RULES } from '../systems/SpellRules.js';
import { resolveClass, CLASS_START_STATS, CLASS_LEVEL_MODS } from '../config/classes.js';
import { startingKit } from '../config/startingKits.js';
import { getDetectionRange } from '../data/monsterLoot.js';

// Clase
assert.strictEqual(resolveClass('pastor'), 'pastor');
assert.strictEqual(resolveClass('shepherd'), 'pastor');
assert.ok(CLASS_START_STATS.pastor && CLASS_LEVEL_MODS.pastor);
assert.ok(startingKit('pastor'));
assert.ok(isAnimalCarer({ class: 'pastor' }) && isAnimalCarer({ class: 'shepherd' }));
for (const c of ['guerrero', 'druida', 'cazador', 'warrior', '', undefined, 'nada']) assert.ok(!isAnimalCarer({ class: c }), String(c));

// Hechizos que conserva un personaje antiguo: los del pastor solo para el pastor (los nuevos empiezan sin ninguno)
const ids = (cls) => withStarterSpells([], cls).map(s => s.spellId);
assert.deepStrictEqual(ids('pastor'), ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE', 'HEAL_ANIMAL', 'EMPOWER_ANIMAL']);
assert.deepStrictEqual(ids('guerrero'), ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE']);
assert.deepStrictEqual(ids(undefined), ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE']);
assert.deepStrictEqual(classSpells('mago'), []);
assert.ok(SPELL_RULES.HEAL_ANIMAL && SPELL_RULES.EMPOWER_ANIMAL);

// Qué es un animal: toda la fauna y las bestias; no goblins, dragones ni demonios
for (const t of ANIMAL_TYPES) assert.ok(isAnimalType(t), t.name);
const byId = Object.fromEntries([...BASE_MONSTER_TYPES, ...EXTRA_MONSTER_TYPES].map(t => [t.npcTypeId, t]));
for (const id of [3, 5, 8, 11, 16]) assert.ok(isAnimalType(byId[id]), byId[id].name);
for (const id of [1, 7, 12, 24, 41, 42]) assert.ok(!isAnimalType(byId[id]), byId[id].name);

// Stats fortalecidos
const base = { level: 2, maxHp: 50, minHit: 1, maxHit: 3 };
assert.deepStrictEqual(empoweredStats(base, 0), { level: 2, maxHp: 50, minHit: 1, maxHit: 3 });
const s1 = empoweredStats(base, 1);
assert.ok(s1.level === 3 && s1.maxHp === 60 && s1.minHit === 2 && s1.maxHit === 4);
assert.strictEqual(empoweredStats(base, 99).level, 2 + MAX_BONUS_LEVELS);

// IA: un lobo hostil ataca al guerrero pero no al pastor
const emitted = [];
const io = { to: (room) => ({ emit: (ev, data) => emitted.push({ room, ev, data }) }) };
const mgr = new NPCManager(io);
const wolf = byId[3];
const mkInstance = (type, x) => ({
  instanceId: 'n' + x, npcTypeId: type.npcTypeId, position: { x, y: 10, map: 'field' },
  state: { isAlive: true, hp: Math.floor(type.stats.maxHp / 2), maxHp: type.stats.maxHp },
  target: { type: 'none', id: null }, damageDealt: [], save: async () => {}
});
const wolfInst = mkInstance(wolf, 10);
mgr.activeNPCs.set('w1', { instance: wolfInst, npcType: wolf, lastMovement: 0, lastAttack: 0 });
const pastor = { socketId: 'sp', username: 'Pepa', class: 'pastor', level: 5, map: 'field', position: { x: 11, y: 10 }, hp: 100, isAlive: true };
const warrior = { socketId: 'sw', username: 'Juan', class: 'guerrero', level: 5, map: 'field', position: { x: 11, y: 10 }, hp: 100, isAlive: true, equipment: {} };
let players = [pastor];
mgr.getPlayersInMap = () => players;
mgr.getPlayer = (sid) => players.find(p => p.socketId === sid) || null;
mgr.attackTarget = async () => {};
// El lobo SÍ ataca al pastor si está cerca
await mgr.findAndAttackNearbyPlayers('w1');
assert.strictEqual(wolfInst.target.id, 'sp', 'el lobo ataca al pastor cercano');
assert.ok(hasAnimalCalm(wolf, pastor) && !hasAnimalCalm(wolf, warrior));
// Ventaja: le detecta a la mitad de distancia
assert.strictEqual(detectionRangeFor(wolf, pastor, 8), 4);
assert.strictEqual(detectionRangeFor(wolf, warrior, 8), 8);
const range = getDetectionRange(wolf.npcTypeId, wolf.behavior.chaseRange);
const midDist = Math.floor(range * 0.5) + 1;
assert.ok(midDist <= range, 'distancia de prueba dentro del rango normal');
wolfInst.target = { type: 'none', id: null };
pastor.position = { x: 10 + midDist, y: 10 };
await mgr.findAndAttackNearbyPlayers('w1');
assert.strictEqual(wolfInst.target.type, 'none', 'a media distancia el lobo aún no nota al pastor');
warrior.position = { x: 10 + midDist, y: 10 };
players = [warrior];
await mgr.findAndAttackNearbyPlayers('w1');
assert.strictEqual(wolfInst.target.id, 'sw', 'al guerrero sí lo detecta a esa distancia');
pastor.position = { x: 11, y: 10 }; warrior.position = { x: 11, y: 10 };
// Ventaja: 30% menos de daño (mínimo 1)
assert.strictEqual(ANIMAL_DAMAGE_REDUCTION, 0.3);
assert.strictEqual(animalDamageFor(wolf, pastor, 10), 7);
assert.strictEqual(animalDamageFor(wolf, pastor, 1), 1);
assert.strictEqual(animalDamageFor(wolf, warrior, 10), 10);

// Si el pastor le pega, el lobo se revuelve contra él
players = [pastor, warrior];
wolfInst.target = { type: 'none', id: null };
await mgr.damageNPC('w1', 'sp', 'Pepa', 1);
assert.strictEqual(wolfInst.target.id, 'sp');
// Y le ataca de verdad: le hace daño (reducido)
delete mgr.attackTarget;
const hpBefore = pastor.hp;
await mgr.attackTarget('w1');
const hit = emitted.find(e => e.ev === 'npc_attacked_player' && e.room === 'sp');
assert.ok(hit, 'el lobo golpea al pastor');
assert.ok(pastor.hp < hpBefore && hit.data.damage >= 1, 'el pastor recibe daño');
pastor.hp = 100;
wolfInst.target = { type: 'none', id: null };

// Curar un animal
const cow = ANIMAL_TYPES.find(t => t.npcTypeId === 29);
const cowInst = mkInstance(cow, 12);
mgr.activeNPCs.set('c1', { instance: cowInst, npcType: cow, lastMovement: 0, lastAttack: 0 });
const hp0 = cowInst.state.hp;
let r = await mgr.tendAnimal('c1', pastor, 'HEAL_ANIMAL');
assert.ok(r.success && cowInst.state.hp > hp0, 'la vida sube');
assert.ok(emitted.some(e => e.ev === 'npc_hp_changed' && e.data.instanceId === 'c1' && e.data.healed > 0));
cowInst.state.hp = cowInst.state.maxHp;
r = await mgr.tendAnimal('c1', pastor, 'HEAL_ANIMAL');
assert.ok(!r.success, 'ya está sana');

// Fortalecer: +1 nivel, más vida máxima y más golpe; se ve en el payload
r = await mgr.tendAnimal('c1', pastor, 'EMPOWER_ANIMAL');
assert.ok(r.success && r.level === cow.stats.level + 1);
assert.strictEqual(cowInst.state.maxHp, empoweredStats(cow.stats, 1).maxHp);
assert.strictEqual(cowInst.state.bonusLevel, 1);
assert.strictEqual(mgr.npcPayload('c1').stats.level, cow.stats.level + 1);
assert.strictEqual(mgr.npcPayload('c1').isAnimal, true);
assert.ok(mgr.hitRange(mgr.activeNPCs.get('c1')).maxHit > cow.stats.maxHit);
assert.ok(emitted.some(e => e.ev === 'npc_empowered' && e.data.level === cow.stats.level + 1));
for (let i = 1; i < MAX_BONUS_LEVELS; i++) assert.ok((await mgr.tendAnimal('c1', pastor, 'EMPOWER_ANIMAL')).success);
assert.ok(!(await mgr.tendAnimal('c1', pastor, 'EMPOWER_ANIMAL')).success, 'tope de niveles');

// No funciona con no-animales, lejos ni con mascotas
const goblin = byId[1];
mgr.activeNPCs.set('g1', { instance: mkInstance(goblin, 11), npcType: goblin, lastMovement: 0, lastAttack: 0 });
assert.ok(!(await mgr.tendAnimal('g1', pastor, 'HEAL_ANIMAL')).success);
assert.ok(!(await mgr.tendAnimal('c1', { ...pastor, position: { x: 40, y: 10 } }, 'EMPOWER_ANIMAL')).success);
mgr.activeNPCs.set('p1', { instance: mkInstance(cow, 13), npcType: cow, isPet: true });
assert.ok(!(await mgr.tendAnimal('p1', pastor, 'HEAL_ANIMAL')).success);

// Monstruos que no son animales siguen atacando al pastor
const gobInst = mgr.activeNPCs.get('g1').instance;
mgr.attackTarget = async () => {};
players = [pastor];
await mgr.findAndAttackNearbyPlayers('g1');
assert.strictEqual(gobInst.target.id, 'sp');

mgr.cleanup?.();
console.log('✅ testAnimalCare OK');
process.exit(0);
