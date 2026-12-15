// Configuración de orígenes CORS permitidos.
//
// CORS_ORIGIN (y opcionalmente FRONTEND_URLS) admiten una lista separada por comas de:
//   - URLs completas:            https://calima-web.up.railway.app
//   - Dominios sin esquema:      calima-web.up.railway.app   (se asume https)
//     → permite usar referencias de Railway: ${{web.RAILWAY_PUBLIC_DOMAIN}}
//   - Comodines de subdominio:   https://*.calimaonline.com
// Se ignoran barras finales y mayúsculas.
//
// CORS_TRUSTED_DOMAINS: dominios base de confianza (separados por comas); se aceptan ellos y
// todos sus subdominios, por http o https y en cualquier puerto. Si no se define se mantiene
// el dominio de la instancia oficial (enri.me); quien instale su propio servidor puede poner
// el suyo o dejarlo vacío (CORS_TRUSTED_DOMAINS=) para no confiar en ninguno.
const DEFAULT_TRUSTED_DOMAINS = 'enri.me';

const DEFAULT_ORIGINS = ['http://localhost:8080'];

function normalize(entry) {
  let e = String(entry || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!e) return null;
  if (!/^[a-z]+:\/\//.test(e)) e = `https://${e}`;
  return e;
}

function escapeRegex(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

export function parseOrigins(...values) {
  const list = values
    .filter(Boolean)
    .flatMap(v => String(v).split(','))
    .map(normalize)
    .filter(Boolean);
  return list.length ? [...new Set(list)] : [...DEFAULT_ORIGINS];
}

export function parseTrustedDomains(value = DEFAULT_TRUSTED_DOMAINS) {
  return String(value ?? '')
    .split(',')
    .map(d => d.trim().toLowerCase().replace(/^\*\./, '').replace(/^https?:\/\//, '').replace(/\/+$/, ''))
    .filter(Boolean);
}

export function createOriginChecker(origins, trustedDomains = parseTrustedDomains()) {
  const exact = new Set(origins.filter(o => !o.includes('*')));
  const patterns = origins
    .filter(o => o.includes('*'))
    .map(o => new RegExp('^' + escapeRegex(o).replace(/\\\*|\*/g, '[a-z0-9-]+(?:\\.[a-z0-9-]+)*') + '$'));
  const trusted = trustedDomains.map(d => new RegExp('^https?:\\/\\/([a-z0-9-]+\\.)*' + escapeRegex(d) + '(:\\d+)?$'));

  return function isAllowedOrigin(origin) {
    if (!origin) return true; // Peticiones sin origin (curl, Postman, clientes nativos)
    const o = normalize(origin);
    if (exact.has(o)) return true;
    if (trusted.some(re => re.test(o))) return true;
    return patterns.some(re => re.test(o));
  };
}

// Llamar después de dotenv.config()
export function loadCorsConfig(env = process.env) {
  const origins = parseOrigins(env.CORS_ORIGIN, env.FRONTEND_URLS);
  const trustedDomains = parseTrustedDomains(env.CORS_TRUSTED_DOMAINS);
  return { origins, trustedDomains, isAllowedOrigin: createOriginChecker(origins, trustedDomains) };
}
