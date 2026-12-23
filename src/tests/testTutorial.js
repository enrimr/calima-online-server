import assert from 'assert';
import {
  TUTORIAL_QUEST, applyTutorialEvent, normalizeTutorialState, tutorialSnapshot, recordTutorialEvent
} from '../systems/Tutorial.js';

// Estado inicial y personajes antiguos sin tutorial
assert.deepStrictEqual(normalizeTutorialState(undefined), { step: 0, progress: 0, done: false });
assert.strictEqual(normalizeTutorialState({ step: 99 }).done, true);

// Los eventos de otro paso no cuentan
let r = applyTutorialEvent(undefined, 'kill');
assert.strictEqual(r.changed, false);

// Recorrer toda la misión
let state = normalizeTutorialState();
const rewards = [];
for (const step of TUTORIAL_QUEST.steps) {
  for (let i = 0; i < step.count; i++) {
    r = applyTutorialEvent(state, step.event);
    assert.ok(r.changed);
    state = r.state;
    if (i < step.count - 1) assert.strictEqual(r.completedStep, null);
  }
  assert.strictEqual(r.completedStep, step);
  rewards.push(step.reward);
}
assert.strictEqual(state.done, true);
assert.strictEqual(r.finished, true);
assert.strictEqual(applyTutorialEvent(state, 'kill').changed, false, 'terminada: no da más recompensas');
assert.strictEqual(tutorialSnapshot(state).current, null);

const snap = tutorialSnapshot({ step: 0, progress: 3 });
assert.strictEqual(snap.current.title, TUTORIAL_QUEST.steps[0].title);
assert.strictEqual(snap.progress, 3);
assert.strictEqual(snap.totalSteps, TUTORIAL_QUEST.steps.length);

// recordTutorialEvent: recompensa una sola vez aunque lleguen eventos seguidos
const emitted = [];
const io = { to: () => ({ emit: (ev, data) => emitted.push([ev, data]) }) };
const saved = { stats: { gold: 0, level: 1, experience: 0, maxHp: 100, hp: 100 }, statistics: {}, tutorial: {},
  addExperience(a) { this.stats.experience += a; return { levelUps: [], currentExp: this.stats.experience, expForNext: 100, currentLevel: 1 }; },
  async save() {} };
const Character = { findById: async () => saved };
const player = { characterId: 'c1', tutorial: { step: 1, progress: 0, done: false } }; // paso «chat»
await Promise.all([
  recordTutorialEvent({ io, Character, player, socketId: 's' }, 'chat'),
  recordTutorialEvent({ io, Character, player, socketId: 's' }, 'chat')
]);
assert.strictEqual(saved.stats.gold, TUTORIAL_QUEST.steps[1].reward.gold);
assert.strictEqual(saved.tutorial.step, 2);
assert.ok(emitted.some(([ev, d]) => ev === 'quest_update' && d.completed));
assert.ok(emitted.some(([ev, d]) => ev === 'stats_update' && d.gold === saved.stats.gold));

// Al desconectar se guarda el progreso parcial (si no, «Camina 10 casillas» volvía a 0/10)
import('fs').then(({ readFileSync }) => {
  const src = readFileSync(new URL('../socket/handlers/session.js', import.meta.url), 'utf8');
  assert.match(src, /player\.tutorial && !player\.tutorial\.done \? \{ tutorial: player\.tutorial \}/);
  console.log('testTutorial: OK');
});
