// node src/tests/testMakeAdmin.js — script make-admin para el primer administrador
import assert from 'assert';
import { setUserRole } from '../scripts/makeAdmin.js';

const users = { alice: { username: 'alice', role: 'player', saved: 0, async save() { this.saved++; } } };
const FakeUser = { findOne: async ({ username }) => users[username] || null };

const r = await setUserRole(FakeUser, '  Alice ');
assert.deepStrictEqual(r, { username: 'alice', previous: 'player', role: 'admin' });
assert.strictEqual(users.alice.role, 'admin');
assert.strictEqual(users.alice.saved, 1);

await setUserRole(FakeUser, 'alice', 'moderator');
assert.strictEqual(users.alice.role, 'moderator');

await assert.rejects(setUserRole(FakeUser, 'bob'), /not found/);
await assert.rejects(setUserRole(FakeUser, 'alice', 'god'), /Invalid role/);
await assert.rejects(setUserRole(FakeUser, ''), /Usage/);
assert.strictEqual(users.alice.role, 'moderator');

console.log('✅ make-admin OK');
