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

// Dominios de confianza configurables (instalaciones propias)
const own = loadCorsConfig({ CORS_ORIGIN: 'http://localhost:8080', CORS_TRUSTED_DOMAINS: 'mygame.org, *.other.net' });
assert.deepStrictEqual(own.trustedDomains, ['mygame.org', 'other.net']);
assert.ok(own.isAllowedOrigin('https://play.mygame.org'), 'subdominio de dominio propio');
assert.ok(own.isAllowedOrigin('http://mygame.org:8080'), 'dominio propio con puerto');
assert.ok(own.isAllowedOrigin('https://a.other.net'), 'segundo dominio propio');
assert.ok(!own.isAllowedOrigin('https://juego.enri.me'), 'enri.me ya no se permite si se configura otro');
assert.ok(!own.isAllowedOrigin('https://mygame.org.evil.io'), 'sin sufijos ajenos');
const none = loadCorsConfig({ CORS_TRUSTED_DOMAINS: '' });
assert.deepStrictEqual(none.trustedDomains, []);
assert.ok(!none.isAllowedOrigin('https://juego.enri.me'), 'vacío → ningún dominio de confianza');

console.log('✅ testCors OK');
