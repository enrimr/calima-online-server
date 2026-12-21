// Pose (dormir, tocar, cabalgar) y golpes que se reenvían a otros jugadores
// Ejecutar: node src/tests/testPoseState.js
import assert from 'assert';
import { sanitizePoseState, poseAfterMove, sanitizeSwing } from '../systems/PoseState.js';

assert.strictEqual(sanitizePoseState({ pose: 'sleep' }), 'sleep');
assert.strictEqual(sanitizePoseState({ pose: 'play' }), 'play');
assert.strictEqual(sanitizePoseState({ pose: 'ride' }), 'ride');
assert.strictEqual(sanitizePoseState({ pose: 'boat' }), null, 'navegar se deduce del agua');
assert.strictEqual(sanitizePoseState({ pose: '<script>' }), null);
assert.strictEqual(sanitizePoseState(null), null);
assert.strictEqual(poseAfterMove('sleep'), null);
assert.strictEqual(poseAfterMove('play'), null);
assert.strictEqual(poseAfterMove('ride'), 'ride');
assert.strictEqual(sanitizeSwing({ facing: 'left' }), 'left');
assert.strictEqual(sanitizeSwing({ facing: 'x' }), null);
assert.strictEqual(sanitizeSwing(undefined), null);
console.log('✅ testPoseState OK');

// Descansar junto a la hoguera y caballo de verdad
import { hasHorse, HORSE_ITEM } from '../systems/PoseState.js';
import { SHOPS, SHOP_STOCK } from '../data/economyData.js';
assert.strictEqual(sanitizePoseState({ pose: 'rest' }), 'rest');
assert.strictEqual(poseAfterMove('rest'), null, 'al moverse deja de descansar');
assert.strictEqual(HORSE_ITEM, 'HORSE');
assert.ok(hasHorse([{ itemId: 'HORSE', quantity: 1 }]));
assert.ok(!hasHorse([{ itemId: 'BOAT', quantity: 1 }]));
assert.ok(!hasHorse(null));
assert.ok(SHOPS.merchant_general.HORSE > 0 && SHOP_STOCK.merchant_general.HORSE > 0, 'el mercader vende caballos');
console.log('✅ testPoseState (hoguera/caballo) OK');

// Laúd: hace falta para tocar (igual que el caballo para cabalgar)
import { hasLute, LUTE_ITEM, POSE_ITEMS, POSE_MISSING } from '../systems/PoseState.js';
import { SELL_PRICES } from '../data/economyData.js';
assert.strictEqual(LUTE_ITEM, 'LUTE');
assert.ok(hasLute([{ itemId: 'LUTE', quantity: 1 }]));
assert.ok(!hasLute([{ itemId: 'HORSE', quantity: 1 }]));
assert.deepStrictEqual(POSE_ITEMS, { ride: 'HORSE', play: 'LUTE' });
assert.deepStrictEqual(POSE_MISSING, { ride: 'no_horse', play: 'no_lute' });
assert.ok(SHOPS.merchant_general.LUTE > 0 && SHOP_STOCK.merchant_general.LUTE > 0 && SELL_PRICES.LUTE > 0, 'el mercader vende laúdes');
console.log('✅ testPoseState (laúd) OK');
