// node src/tests/testFairyRole.js — rol del hada: sorteo equiprobable al crear el personaje, se guarda y no cambia
import assert from 'assert';
import mongoose from 'mongoose';
import Character from '../models/Character.js';
import { FAIRY_ROLES, randomFairyRole, ensureFairyRole, isFairyRole } from '../systems/FairySystem.js';

assert.deepStrictEqual([...FAIRY_ROLES].sort(), ['attack', 'defense', 'heal']);

// Sorteo equiprobable: cada tercio del azar da un rol, sin salirse en los extremos
assert.strictEqual(randomFairyRole(() => 0), FAIRY_ROLES[0]);
assert.strictEqual(randomFairyRole(() => 0.34), FAIRY_ROLES[1]);
assert.strictEqual(randomFairyRole(() => 0.67), FAIRY_ROLES[2]);
assert.strictEqual(randomFairyRole(() => 0.999999), FAIRY_ROLES[2]);
assert.strictEqual(randomFairyRole(() => 1), FAIRY_ROLES[2]);
const counts = Object.fromEntries(FAIRY_ROLES.map(r => [r, 0]));
for (let i = 0; i < 30000; i++) counts[randomFairyRole()]++;
for (const r of FAIRY_ROLES) assert.ok(counts[r] > 9000 && counts[r] < 11000, `reparto parejo (${r}: ${counts[r]})`);

// Modelo: guarda el rol y rechaza los desconocidos; los antiguos llegan sin rol (null)
const base = { userId: new mongoose.Types.ObjectId(), name: 'Prueba', class: 'guerrero' };
let c = new Character({ ...base, fairyRole: 'heal' });
assert.strictEqual(c.validateSync()?.errors?.fairyRole, undefined);
assert.strictEqual(c.fairyRole, 'heal');
assert.ok(new Character({ ...base, fairyRole: 'dance' }).validateSync()?.errors?.fairyRole, 'rechaza roles desconocidos');
const old = Character.hydrate({ _id: new mongoose.Types.ObjectId(), ...base, stats: { level: 3 } });
assert.strictEqual(old.fairyRole, null, 'personaje antiguo sin rol');

// Al cargarlo recibe uno sin errores y queda marcado para guardarse
assert.strictEqual(ensureFairyRole(old, () => 0.5), 'defense');
assert.strictEqual(old.fairyRole, 'defense');
assert.ok(old.isModified('fairyRole'), 'se guarda en la base de datos');
assert.strictEqual(old.validateSync()?.errors?.fairyRole, undefined);

// Persistencia: lo guardado vuelve igual al recargar y ensureFairyRole no lo cambia (ni lo vuelve a guardar)
for (const role of FAIRY_ROLES) {
  const saved = Character.hydrate({ ...old.toObject(), fairyRole: role });
  for (let i = 0; i < 20; i++) assert.strictEqual(ensureFairyRole(saved), role, 'no cambia al reconectar');
  assert.ok(!saved.isModified('fairyRole'));
}
assert.strictEqual(ensureFairyRole(null), null);
assert.ok(isFairyRole(ensureFairyRole({})), 'también con objetos planos');

// Al crear el personaje el controlador lo sortea (fairyRole: randomFairyRole())
const fs = await import('fs');
const ctrl = fs.readFileSync(new URL('../controllers/characterController.js', import.meta.url), 'utf8');
assert.match(ctrl, /fairyRole:\s*randomFairyRole\(\)/, 'createCharacter sortea el rol');
assert.match(ctrl, /import \{[^}]*randomFairyRole[^}]*\} from '\.\.\/systems\/FairySystem\.js'/);
// Y la entrada al juego lo completa en los antiguos y lo pasa al jugador conectado
const session = fs.readFileSync(new URL('../socket/handlers/session.js', import.meta.url), 'utf8');
assert.match(session, /ensureFairyRole\(character\)/);
assert.match(session, /fairyRole: character\.fairyRole/);

console.log('✅ testFairyRole OK');
