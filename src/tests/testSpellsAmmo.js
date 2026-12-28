import assert from 'node:assert/strict';
import { spellWordsMessage, SPELL_WORDS_INTERVAL_MS, knowsSpell, mergeReportedSpells, migrateLegacySpells, checkCast, markCast, chargeSpell, STARTER_SPELLS } from '../systems/SpellRules.js';
import { useArrow, settleArrows, availableArrows, removeArrows, takePendingArrows, AMMO_GRACE_MS } from '../systems/Ammo.js';
import { attackRange, outOfAttackRange } from '../systems/AttackRange.js';

// --- Hechizos conocidos ---
// Sin hechizos gratis: con el libro vacío no se conoce ninguno
for (const id of STARTER_SPELLS) assert.ok(!knowsSpell([], id), `${id} no se conoce sin comprarlo`);
assert.ok(!knowsSpell([], 'LIGHTNING'), 'Rayo no se conoce sin aprenderlo');
assert.ok(knowsSpell([{ spellId: 'FIREBALL', slot: 1 }], 'FIREBALL'));
assert.ok(!knowsSpell([{ spellId: 'NOPE', slot: 1 }], 'NOPE'));

// El cliente manda hechizos que no ha aprendido: se descartan
const inv = [{ slot: 0, itemId: 'SPELLBOOK_FIREBALL', quantity: 1 }];
let m = mergeReportedSpells({ stored: [], reported: [{ spellId: 'LIGHTNING' }, { spellId: 'FIREBALL' }], inventoryBefore: inv, inventoryAfter: inv });
assert.deepEqual(m.rejected, ['LIGHTNING', 'FIREBALL']);
assert.equal(m.spells.length, 0);
// Gastando el libro sí se aprende; los que antes se regalaban ya no se aceptan sin libro
m = mergeReportedSpells({ stored: [], reported: [{ spellId: 'MAGIC_ARROW' }, { spellId: 'FIREBALL' }], inventoryBefore: inv, inventoryAfter: [] });
assert.deepEqual(m.learned, ['FIREBALL']);
assert.deepEqual(m.rejected, ['MAGIC_ARROW']);
assert.deepEqual(m.spells.map(s => s.spellId), ['FIREBALL']);
assert.ok(m.changed);
assert.ok(knowsSpell(m.spells, 'FIREBALL'), 'tras comprarlo y leerlo se puede lanzar');
// Personaje nuevo (libro vacío) compra Flecha mágica, la aprende y la puede lanzar
const arrowBook = [{ slot: 0, itemId: 'SPELLBOOK_MAGIC_ARROW', quantity: 1 }];
m = mergeReportedSpells({ stored: [], reported: [{ spellId: 'MAGIC_ARROW' }], inventoryBefore: arrowBook, inventoryAfter: [] });
assert.deepEqual(m.spells, [{ spellId: 'MAGIC_ARROW', slot: 1 }]);
assert.ok(checkCast({}, m.spells, 'MAGIC_ARROW', 1000).ok);
// Los hechizos del Pastor solo los aprende el Pastor
const animalBook = [{ slot: 0, itemId: 'SPELLBOOK_HEAL_ANIMAL', quantity: 1 }];
m = mergeReportedSpells({ stored: [], reported: [{ spellId: 'HEAL_ANIMAL' }], inventoryBefore: animalBook, inventoryAfter: [], cls: 'guerrero' });
assert.deepEqual(m.rejected, ['HEAL_ANIMAL']);
m = mergeReportedSpells({ stored: [], reported: [{ spellId: 'HEAL_ANIMAL' }], inventoryBefore: animalBook, inventoryAfter: [], cls: 'pastor' });
assert.deepEqual(m.learned, ['HEAL_ANIMAL']);
// El cliente no puede borrar hechizos aprendidos
m = mergeReportedSpells({ stored: [{ spellId: 'FIREBALL', slot: 1 }], reported: [], inventoryBefore: [], inventoryAfter: [] });
assert.deepEqual(m.spells.map(s => s.spellId), ['FIREBALL']);
assert.ok(!m.changed);

// --- Palabras mágicas (spell_words) ---
const caster = {};
assert.deepEqual(spellWordsMessage(caster, 's1', { spellId: 'HEAL_WOUNDS' }, 1000), { socketId: 's1', spellId: 'HEAL_WOUNDS' });
assert.equal(spellWordsMessage(caster, 's1', { spellId: 'FIREBALL' }, 1100), null, 'anti-spam');
assert.ok(spellWordsMessage(caster, 's1', { spellId: 'FIREBALL' }, 1000 + SPELL_WORDS_INTERVAL_MS));
assert.equal(spellWordsMessage({}, 's1', { spellId: 'hola a todos' }), null, 'nunca texto libre');
assert.equal(spellWordsMessage({}, 's1', { spellId: 'constructor' }), null);
assert.equal(spellWordsMessage(null, 's1', { spellId: 'FIREBALL' }), null);

// --- Enfriamiento ---
const p = { characterId: 'c1' };
const known = [{ spellId: 'MAGIC_ARROW', slot: 1 }];
assert.equal(checkCast(p, [], 'MAGIC_ARROW', 1000).reason, 'No conoces ese hechizo', 'sin comprarlo no se lanza');
assert.ok(checkCast(p, known, 'MAGIC_ARROW', 1000).ok);
markCast(p, 'MAGIC_ARROW', 1000);
assert.equal(checkCast(p, known, 'MAGIC_ARROW', 1500).ok, false);
assert.ok(checkCast(p, known, 'MAGIC_ARROW', 3000).ok);
assert.equal(checkCast(p, [], 'LIGHTNING', 3000).reason, 'No conoces ese hechizo');

// --- Maná (modelo falso con la misma consulta condicional que Mongo) ---
function fakeCharacter(doc) {
  const q = v => ({ select: () => q(v), lean: async () => v && JSON.parse(JSON.stringify(v)) });
  return {
    doc,
    findById: () => q(doc),
    findOneAndUpdate: (filter, update) => {
      const ok = doc.stats.mana >= filter['stats.mana'].$gte;
      if (ok) doc.stats.mana += update.$inc['stats.mana'];
      return q(ok ? doc : null);
    }
  };
}
const C = fakeCharacter({ spells: [{ spellId: 'MAGIC_ARROW', slot: 1 }, { spellId: 'HEAL_WOUNDS', slot: 2 }], stats: { mana: 15 } });
const pl = { characterId: 'c1' };
let r = await chargeSpell(C, pl, 'MAGIC_ARROW', 0);
assert.ok(r.ok && C.doc.stats.mana === 5, 'descuenta el maná');
r = await chargeSpell(C, pl, 'HEAL_WOUNDS', 10000);
assert.equal(r.ok, false); assert.equal(r.reason, 'No tienes suficiente maná');
assert.equal(C.doc.stats.mana, 5, 'sin maná no se descuenta nada');
r = await chargeSpell(C, pl, 'LIGHTNING', 20000);
assert.equal(r.reason, 'No conoces ese hechizo');

// --- Flechas ---
const shooter = {};
const quiver = [{ slot: 1, itemId: 'ARROW', quantity: 2 }];
assert.ok(useArrow(shooter, quiver, 0));
assert.ok(useArrow(shooter, quiver, 0));
assert.equal(useArrow(shooter, quiver, 0), false, 'sin flechas no dispara');
assert.equal(useArrow({}, [{ itemId: 'SWORD', quantity: 1 }], 0), false);
// El cliente reporta 1 flecha gastada: queda 1 pendiente, aún en plazo
let s = settleArrows(shooter, quiver, [{ slot: 1, itemId: 'ARROW', quantity: 1 }], 1000);
assert.equal(s.forced, 0);
assert.equal(availableArrows(shooter, [{ itemId: 'ARROW', quantity: 1 }]), 0);
// Pasa el plazo sin reportarla: se quita a la fuerza
s = settleArrows(shooter, [{ itemId: 'ARROW', quantity: 1 }], [{ itemId: 'ARROW', quantity: 1 }], AMMO_GRACE_MS + 1);
assert.equal(s.forced, 1);
assert.equal(s.inventory.length, 0);
assert.equal(availableArrows(shooter, [{ itemId: 'ARROW', quantity: 5 }]), 5);
useArrow(shooter, quiver, 0);
assert.equal(takePendingArrows(shooter), 1);
assert.deepEqual(removeArrows([{ itemId: 'ARROW', quantity: 3 }, { itemId: 'AXE', quantity: 1 }], 2), [{ itemId: 'ARROW', quantity: 1 }, { itemId: 'AXE', quantity: 1 }]);

// --- Alcance de cada arco ---
assert.equal(attackRange('ranged', 'BOW'), 8);
assert.equal(attackRange('ranged', 'BOW_ELVEN'), 10);
assert.equal(attackRange('ranged', 'BOW_LONG_ELVEN~rare~str2'), 11);
assert.equal(attackRange('melee', 'BOW_ELVEN'), 1.5);
const a = { x: 0, y: 0 }, at10 = { x: 10, y: 0 }, at11 = { x: 11, y: 0 };
assert.ok(outOfAttackRange(a, at10, 'ranged', 0, 'BOW'));
assert.ok(!outOfAttackRange(a, at10, 'ranged', 0, 'BOW_ELVEN'));
assert.ok(outOfAttackRange(a, at11, 'ranged', 0, 'BOW_ELVEN'));
assert.ok(!outOfAttackRange(a, at11, 'ranged', 0, 'BOW_LONG_ELVEN'));
assert.ok(STARTER_SPELLS.includes('ANTIDOTE'));

console.log('✅ testSpellsAmmo OK');

// Personajes antiguos: conservan los hechizos que antes se regalaban; los nuevos no reciben nada
{
  const assert = (await import('assert')).default;
  const legacy = { class: 'pastor', spells: [{ spellId: 'FIREBALL', slot: 1 }] };
  assert.ok(migrateLegacySpells(legacy));
  assert.deepStrictEqual(legacy.spells.map(s => s.spellId), ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE', 'HEAL_ANIMAL', 'EMPOWER_ANIMAL', 'FIREBALL']);
  assert.ok(legacy.spellsPurchaseOnly);
  assert.ok(!migrateLegacySpells(legacy), 'solo una vez');
  for (const cls of ['mago', 'guerrero', 'pastor', 'clerigo']) {
    const fresh = { class: cls, spells: [], spellsPurchaseOnly: true }; // como en createCharacter
    assert.ok(!migrateLegacySpells(fresh));
    assert.deepStrictEqual(fresh.spells, [], `${cls}: empieza sin hechizos`);
  }
  console.log('✅ Hechizos solo comprados OK');
}

// Lista de los personajes antiguos (withStarterSpells)
{
  const { withStarterSpells } = await import('../systems/SpellRules.js');
  const assert = (await import('assert')).default;
  assert.deepStrictEqual(withStarterSpells([]).map(s => s.spellId), ['MAGIC_ARROW', 'HEAL_WOUNDS', 'ANTIDOTE']);
  assert.deepStrictEqual(withStarterSpells([{ spellId: 'FIREBALL', slot: 1 }]).map(s => [s.spellId, s.slot]),
    [['MAGIC_ARROW', 1], ['HEAL_WOUNDS', 2], ['ANTIDOTE', 3], ['FIREBALL', 4]]);
  console.log('✅ Hechizos iniciales guardados OK');
}
