/**
 * Game branding, configurable per server so anyone can run the game under their own name.
 *
 *   GAME_NAME      Display name (default "Calima Online")
 *   GAME_TAGLINE   Short subtitle (optional)
 *   LOGO_URL       Absolute URL or path of the logo image (optional; clients fall back to their own)
 *   CONTACT_EMAIL  Public contact address (optional)
 *
 * Served to clients in GET /api/content (field `branding`) and GET /api/content/version.
 */
export function loadBranding(env = process.env) {
  const clean = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  return {
    name: clean(env.GAME_NAME, 60) || 'Calima Online',
    tagline: clean(env.GAME_TAGLINE, 120),
    logoUrl: clean(env.LOGO_URL, 500),
    contactEmail: clean(env.CONTACT_EMAIL, 120)
  };
}
