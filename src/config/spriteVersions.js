/**
 * Versiones de sprites de personaje que un admin puede fijar a un jugador concreto
 * (appearance.spriteVersion), p. ej. para grabar vídeos comparando la evolución
 * del juego. Tiene que coincidir con el registro del cliente web
 * (js/graphics/sprites/versions/index.js). '' = versión actual.
 */
export const SPRITE_VERSIONS = ['', 'current', 'v1', 'v2', 'v3'];

/** Valida la versión pedida: { ok, value } ('current' se guarda como ''). */
export function sanitizeSpriteVersion(value) {
  const v = value == null ? '' : String(value).trim();
  if (!SPRITE_VERSIONS.includes(v)) return { ok: false, error: `Versión de sprite desconocida: ${v}` };
  return { ok: true, value: v === 'current' ? '' : v };
}
