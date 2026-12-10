// node src/tests/testMonoloco.js — Monoloco: tipo 13, dibujo propio y aparece en el Bosque Oscuro (Este)
import assert from 'assert';
import { SPAWN_TABLE, EXTRA_MONSTER_TYPES, getMonsterLook } from '../data/onlineSpawns.js';
import { MONSTER_BALANCE } from '../config/balance.js';
import { fightStats } from '../systems/BalanceSim.js';

const mono = EXTRA_MONSTER_TYPES.find(t => t.npcTypeId === 13);
assert.ok(mono, 'existe el tipo 13');
assert.strictEqual(mono.name, 'Monoloco');
assert.strictEqual(getMonsterLook(mono), 'monoloco');
assert.strictEqual(mono.stats.hp, MONSTER_BALANCE[13].hp);
assert.ok(SPAWN_TABLE.dark_forest_east.some(([id, n]) => id === 13 && n > 0), 'aparece en dark_forest_east');
const r = fightStats({ level: 13, typeId: 13, weapon: 'SWORD' });
assert.strictEqual(r.winRate, 1);
console.log(`✅ testMonoloco OK (pierde ${r.hpLossPct.toFixed(1)}% de vida a nivel 13)`);
