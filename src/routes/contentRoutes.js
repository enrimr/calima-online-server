import express from 'express';
import { publicContent } from '../content/ContentRegistry.js';

/**
 * GET /api/content          full game content (with mods applied) + branding. ETag = content version.
 * GET /api/content/version  { version, branding, mods } — cheap check for client caches.
 */
export default function contentRoutes(getRegistry) {
  const router = express.Router();
  router.get('/version', (req, res) => {
    const { version, branding, mods } = getRegistry();
    res.json({ success: true, version, branding, mods });
  });
  router.get('/', (req, res) => {
    const registry = getRegistry();
    const etag = `"${registry.version}"`;
    res.set('ETag', etag);
    res.set('Cache-Control', 'public, max-age=60');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.json({ success: true, ...publicContent(registry) });
  });
  return router;
}
