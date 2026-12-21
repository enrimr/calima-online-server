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
