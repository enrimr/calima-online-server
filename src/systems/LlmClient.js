/**
 * Cliente mínimo de modelo de lenguaje para la IA de los bots (systems/BotBrain.js).
 *
 * Se configura con variables de entorno; si no hay clave, createLlmClient devuelve null y los bots
 * usan su comportamiento de respaldo (reglas):
 *   BOT_AI_API_KEY   clave (o OPENAI_API_KEY / ANTHROPIC_API_KEY según el proveedor)
 *   BOT_AI_PROVIDER  'openai' (por defecto; cualquier API compatible con /chat/completions) o 'anthropic'
 *   BOT_AI_MODEL     modelo (por defecto gpt-4o-mini / claude-haiku-4-5)
 *   BOT_AI_BASE_URL  URL base (por defecto la oficial del proveedor)
 *   BOT_AI_TIMEOUT_MS tiempo máximo por petición (8000)
 *   BOT_AI_ENABLED=false desactiva la IA aunque haya clave
 */

const DEFAULTS = {
  openai: { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', keyVar: 'OPENAI_API_KEY' },
  anthropic: { model: 'claude-haiku-4-5', baseUrl: 'https://api.anthropic.com/v1', keyVar: 'ANTHROPIC_API_KEY' }
};

export function llmConfigFromEnv(env = process.env) {
  if (String(env.BOT_AI_ENABLED ?? '').toLowerCase() === 'false') return null;
  const provider = DEFAULTS[String(env.BOT_AI_PROVIDER || '').toLowerCase()] ? String(env.BOT_AI_PROVIDER).toLowerCase() : 'openai';
  const d = DEFAULTS[provider];
  const apiKey = env.BOT_AI_API_KEY || env[d.keyVar];
  if (!apiKey) return null;
  return {
    provider,
    apiKey,
    model: env.BOT_AI_MODEL || d.model,
    baseUrl: String(env.BOT_AI_BASE_URL || d.baseUrl).replace(/\/+$/, ''),
    timeoutMs: Number(env.BOT_AI_TIMEOUT_MS) > 0 ? Number(env.BOT_AI_TIMEOUT_MS) : 8000
  };
}

/** @returns {{ provider, model, complete({system, user, maxTokens}): Promise<string> } | null} */
export function createLlmClient({ env = process.env, config = llmConfigFromEnv(env), fetchImpl = globalThis.fetch } = {}) {
  if (!config || typeof fetchImpl !== 'function') return null;
  const { provider, apiKey, model, baseUrl, timeoutMs } = config;

  async function post(url, headers, body) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  return {
    provider,
    model,
    async complete({ system, user, maxTokens = 300 }) {
      if (provider === 'anthropic') {
        const j = await post(`${baseUrl}/messages`, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
          { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] });
        return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
      }
      const j = await post(`${baseUrl}/chat/completions`, { authorization: `Bearer ${apiKey}` },
        { model, max_tokens: maxTokens, temperature: 0.8, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
      return j.choices?.[0]?.message?.content || '';
    }
  };
}

/** Extrae el primer objeto JSON de la respuesta del modelo (puede venir con texto o ```json). */
export function parseJsonReply(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

export default createLlmClient;
