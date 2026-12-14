/**
 * Catálogo del mundo (mapas y criaturas) para el panel de admin.
 * GET /api/admin/world → { success, world } (systems/WorldCatalog.js)
 */
import { getInstance as getMapManager } from '../systems/MapManager.js';
import { buildWorldCatalog } from '../systems/WorldCatalog.js';

export function getWorld(req, res) {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'moderator')) {
    return res.status(403).json({ success: false, message: 'Solo admin o moderador' });
  }
  try {
    res.json({ success: true, world: buildWorldCatalog(getMapManager().maps) });
  } catch (e) {
    console.error('❌ Catálogo del mundo:', e);
    res.status(500).json({ success: false, message: 'No se pudo generar el catálogo del mundo' });
  }
}
