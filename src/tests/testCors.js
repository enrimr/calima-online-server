import assert from 'assert';
import { loadCorsConfig, parseOrigins } from '../config/cors.js';

assert.deepStrictEqual(parseOrigins(undefined), ['http://localhost:8080'], 'por defecto localhost:8080');

const { origins, isAllowedOrigin: ok } = loadCorsConfig({
  CORS_ORIGIN: 'http://localhost:8080, calima-web.up.railway.app/ ,https://*.calimaonline.com',
  FRONTEND_URLS: 'https://Calima-Godot.up.railway.app'
});
assert.ok(origins.includes('https://calima-web.up.railway.app'), 'dominio sin esquema → https');
assert.ok(ok('https://calima-web.up.railway.app'), 'dominio Railway (referencia) permitido');
assert.ok(ok('https://calima-godot.up.railway.app'), 'FRONTEND_URLS permitido, sin distinguir mayúsculas');
assert.ok(ok('http://localhost:8080'), 'localhost permitido');
assert.ok(ok('https://www.calimaonline.com'), 'comodín de subdominio');
assert.ok(!ok('https://calimaonline.com.evil.io'), 'comodín no permite sufijos ajenos');
assert.ok(!ok('http://calima-web.up.railway.app'), 'esquema distinto no permitido');
assert.ok(!ok('https://otro.up.railway.app'), 'otro dominio Railway no permitido');
assert.ok(ok('https://juego.enri.me'), '*.enri.me sigue permitido');
assert.ok(ok(undefined), 'sin origin permitido');

console.log('✅ testCors OK');
