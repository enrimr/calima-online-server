// Configuración de orígenes CORS permitidos.
//
// CORS_ORIGIN (y opcionalmente FRONTEND_URLS) admiten una lista separada por comas de:
//   - URLs completas:            https://calima-web.up.railway.app
//   - Dominios sin esquema:      calima-web.up.railway.app   (se asume https)
//     → permite usar referencias de Railway: ${{web.RAILWAY_PUBLIC_DOMAIN}}
//   - Comodines de subdominio:   https://*.calimaonline.com
//   - "*": cualquier origen (servidor público al que se conecta cualquier cliente web,
//     p. ej. un servidor no oficial usado desde el cliente oficial)
// Se ignoran barras finales y mayúsculas.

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

export function createOriginChecker(origins) {
  const exact = new Set(origins.filter(o => !o.includes('*')));
  const patterns = origins
    .filter(o => o.includes('*'))
    .map(o => new RegExp('^' + escapeRegex(o).replace(/\\\*|\*/g, '[a-z0-9-]+(?:\\.[a-z0-9-]+)*') + '$'));

  const allowAll = origins.includes('*') || origins.includes('https://*');
  return function isAllowedOrigin(origin) {
    if (!origin) return true; // Peticiones sin origin (curl, Postman, clientes nativos)
    if (allowAll) return true;
    const o = normalize(origin);
    if (exact.has(o)) return true;
    if (/^https?:\/\/([a-z0-9-]+\.)*enri\.me(:\d+)?$/.test(o)) return true;
    return patterns.some(re => re.test(o));
  };
}

// Llamar después de dotenv.config()
export function loadCorsConfig(env = process.env) {
  const origins = parseOrigins(env.CORS_ORIGIN, env.FRONTEND_URLS);
  return { origins, isAllowedOrigin: createOriginChecker(origins) };
}
