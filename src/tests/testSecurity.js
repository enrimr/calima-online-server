// Seguridad de login/registro/tokens/chat/REST de personajes
import assert from 'assert';
import jwt from 'jsonwebtoken';
import { validateRegistration, validateLogin, validateNewPassword } from '../systems/AuthValidation.js';
import { signAccessToken, verifyAccessToken, checkAccountForToken, bearerToken } from '../systems/AuthToken.js';
import { sanitizeChatMessage, CHAT_TYPES, CHAT_MAX_LENGTH } from '../systems/ChatSanitizer.js';
import { PLAYER_EDITABLE_FIELDS } from '../controllers/characterController.js';

process.env.JWT_SECRET = 'test-secret-que-es-suficientemente-largo-1234567890';

// --- Registro / login ---
assert.ok(validateRegistration({ username: { $gt: '' }, email: 'a@b.c', password: 'x' }).error, 'username objeto rechazado');
assert.ok(validateLogin({ username: 'pepe', password: { $ne: null } }).error, 'password objeto rechazado (NoSQL)');
assert.ok(validateLogin({ username: ['pepe'], password: 'x' }).error, 'username array rechazado');
assert.ok(validateLogin({}).error, 'login vacío rechazado');
assert.ok(validateRegistration({ username: 'ab', email: 'a@b.co', password: 'secreto1' }).error, 'username corto');
assert.ok(validateRegistration({ username: 'pepe', email: '<img src=x onerror=alert(1)>@a.co', password: 'secreto1' }).error, 'email con HTML rechazado');
assert.ok(validateRegistration({ username: 'pepe', email: 'pepe@a.co', password: '123' }).error, 'contraseña corta');
assert.ok(validateNewPassword('a'.repeat(73)), 'contraseña > 72 bytes rechazada');
const okReg = validateRegistration({ username: ' Pepe_1 ', email: ' Pepe@Mail.COM ', password: 'secreto1' });
assert.deepStrictEqual(okReg.value, { username: 'pepe_1', email: 'pepe@mail.com', password: 'secreto1' });
assert.deepStrictEqual(validateLogin({ username: 'Pepe', password: 'x' }).value, { username: 'pepe', password: 'x' });

// --- Tokens ---
const user = { _id: 'u1', isActive: true, isBanned: false, isBannedCheck() { return this.isBanned; } };
const load = (u) => async (id) => (id === 'u1' ? u : null);
const token = signAccessToken('u1');
assert.strictEqual((await verifyAccessToken(token, load(user))).decoded.userId, 'u1', 'token válido');
assert.strictEqual(bearerToken({ headers: { authorization: `Bearer ${token}` } }), token);

const rejects = async (p, status, msg) => {
  await assert.rejects(p, (e) => (status ? e.status === status : true), msg);
};
await rejects(verifyAccessToken(token, load({ ...user, isBanned: true })), 403, 'baneado rechazado');
await rejects(verifyAccessToken(token, load({ ...user, isActive: false })), 403, 'inactivo rechazado');
await rejects(verifyAccessToken(token, load(null)), 401, 'usuario inexistente');
await rejects(verifyAccessToken(undefined, load(user)), 401, 'sin token');
await rejects(verifyAccessToken({ evil: 1 }, load(user)), 401, 'token no string');
// alg "none" y otro secreto
const [h, p] = token.split('.');
const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${p}.`;
await rejects(verifyAccessToken(none, load(user)), 401, 'alg none rechazado');
await rejects(verifyAccessToken(jwt.sign({ userId: 'u1' }, 'otro'), load(user)), 401, 'firma ajena rechazada');
await rejects(verifyAccessToken(jwt.sign({ userId: 'u1' }, process.env.JWT_SECRET, { expiresIn: -10 }), load(user)), 401, 'caducado');
assert.ok(h);
// Cambio de contraseña invalida tokens anteriores
const now = Math.floor(Date.now() / 1000);
assert.ok(checkAccountForToken({ ...user, passwordChangedAt: new Date((now + 5) * 1000) }, now), 'token anterior al cambio rechazado');
assert.strictEqual(checkAccountForToken({ ...user, passwordChangedAt: new Date((now - 5) * 1000) }, now), null, 'token posterior válido');

// --- Chat ---
assert.strictEqual(sanitizeChatMessage({ x: 1 }), '', 'mensaje no string');
assert.strictEqual(sanitizeChatMessage('  hola\u0000\n '), 'hola', 'control chars fuera');
assert.strictEqual(sanitizeChatMessage('a'.repeat(5000)).length, CHAT_MAX_LENGTH, 'longitud máxima');
assert.ok(!CHAT_TYPES.has('system'), 'tipo system no permitido a jugadores');

// --- REST de personajes: nada de stats/inventario/posición ---
for (const f of ['stats', 'inventory', 'equipment', 'spells', 'state', 'position', 'userId', 'name', 'class']) {
  assert.ok(!PLAYER_EDITABLE_FIELDS.includes(f), `${f} no editable por el jugador`);
}

console.log('✅ testSecurity OK');
process.exit(0);
