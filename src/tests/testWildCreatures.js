// node src/tests/testWildCreatures.js — Las criaturas salvajes de los mapas (slime, murciélago, oso...) son monstruos del servidor
import assert from 'assert';
import { SPAWN_TABLE, EXTRA_MONSTER_TYPES, getMonsterLook } from '../data/onlineSpawns.js';
import { MONSTER_BALANCE } from '../config/balance.js';
import { zoneMonsterFor } from '../systems/BalanceSim.js';

// Fauna que el cliente web generaba en local en cada mapa (js/world/maps/*.json -> enemies.types)
const WILD = {
  slime: ['training_fields', 'forest_outskirts_1', 'forest_outskirts_2', 'sunny_coast'],
  bat: ['bandit_cave', 'forest_cave', 'forest_crypt'],
  bear: ['dark_forest_center', 'dark_forest_north'],
  cave_troll: ['forest_cave', 'forest_crypt'],
  mountain_goat: ['mountain_pass_lower', 'mountain_pass_middle'],
  troll: ['mountain_pass_lower', 'mountain_pass_middle', 'mountain_pass_upper', 'volcano_crater'],
  mountain_troll: ['mountain_dungeon', 'mountain_dungeon_deep'],
  mountain_giant: ['mountain_pass_upper', 'volcano_crater', 'mountain_peak'],
  cave_golem: ['mountain_dungeon', 'mountain_dungeon_deep'],
  ancient_guardian: ['mountain_dungeon_deep', 'mountain_peak'],
  dragon: ['mountain_peak']
};

for (const [look, maps] of Object.entries(WILD)) {
  const type = EXTRA_MONSTER_TYPES.find(t => getMonsterLook(t) === look);
  assert.ok(type, `${look}: tipo del servidor`);
  assert.ok(MONSTER_BALANCE[type.npcTypeId]?.wild, `${look}: equilibrio marcado como salvaje`);
  assert.strictEqual(type.stats.hp, MONSTER_BALANCE[type.npcTypeId].hp);
  for (const mapId of maps) {
    assert.ok(SPAWN_TABLE[mapId].some(([id, n]) => id === type.npcTypeId && n > 0), `${look} aparece en ${mapId}`);
  }
}
assert.strictEqual(getMonsterLook(EXTRA_MONSTER_TYPES.find(t => t.npcTypeId === 14)), 'slime');
// El simulador de progresión sigue usando los monstruos de referencia de cada zona
assert.strictEqual(zoneMonsterFor(1), 1);
assert.ok(!MONSTER_BALANCE[zoneMonsterFor(30)].wild);
console.log(`✅ testWildCreatures OK (${Object.keys(WILD).length} criaturas salvajes en el servidor)`);
