import { getInstance as getMapManager } from '../systems/MapManager.js';

/**
 * GET /api/maps/manifest
 * Lista de mapas con su hash de contenido. Los clientes la comparan con su
 * caché local y descargan solo los mapas nuevos o modificados.
 */
export const getMapManifest = (req, res) => {
  const manifest = getMapManager().getManifest();
  res.set('Cache-Control', 'no-cache');
  res.set('ETag', `"${manifest.version}"`);
  if (req.headers['if-none-match'] === `"${manifest.version}"`) {
    return res.status(304).end();
  }
  res.json({ success: true, ...manifest });
};

/**
 * GET /api/maps/bundle?ids=a,b,c
 * Descarga varios mapas en una sola petición (sin ids = todos).
 * Respuesta: { success, version, maps: { [id]: { hash, data } }, missing: [] }
 */
export const getMapBundle = (req, res) => {
  const mapManager = getMapManager();
  const requested = typeof req.query.ids === 'string' && req.query.ids.trim()
    ? [...new Set(req.query.ids.split(',').map(s => s.trim()).filter(Boolean))]
    : mapManager.getAllMapIds();

  const maps = {};
  const missing = [];
  for (const id of requested) {
    const data = mapManager.getMap(id);
    if (data) {
      maps[id] = { hash: mapManager.getMapHash(id), data };
    } else {
      missing.push(id);
    }
  }
  res.json({ success: true, version: mapManager.mapsVersion, maps, missing });
};

/**
 * GET /api/maps/:mapId
 * Descarga un mapa concreto. Soporta ETag (hash del contenido).
 */
export const getMapById = (req, res) => {
  const mapManager = getMapManager();
  const { mapId } = req.params;
  const data = mapManager.getMap(mapId);
  if (!data) {
    return res.status(404).json({ success: false, message: `Mapa no encontrado: ${mapId}` });
  }
  const hash = mapManager.getMapHash(mapId);
  res.set('Cache-Control', 'no-cache');
  res.set('ETag', `"${hash}"`);
  if (req.headers['if-none-match'] === `"${hash}"`) {
    return res.status(304).end();
  }
  res.json({ success: true, id: mapId, hash, data });
};
