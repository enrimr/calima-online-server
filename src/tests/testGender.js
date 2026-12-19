// node src/tests/testGender.js — el género se guarda en la apariencia del personaje
import assert from 'assert';
import mongoose from 'mongoose';
import Character from '../models/Character.js';

const base = { userId: new mongoose.Types.ObjectId(), name: 'Prueba', class: 'guerrero' };

let c = new Character({ ...base, appearance: { gender: 2 } });
assert.strictEqual(c.validateSync()?.errors?.['appearance.gender'], undefined);
assert.strictEqual(c.appearance.gender, 2);

c = new Character({ ...base, appearance: {} });
assert.strictEqual(c.appearance.gender, 1, 'por defecto masculino (personajes antiguos)');

c = new Character({ ...base, appearance: { gender: 3 } });
assert.ok(c.validateSync()?.errors?.['appearance.gender'], 'rechaza géneros desconocidos');

console.log('✅ testGender OK');
