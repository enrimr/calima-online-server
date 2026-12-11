/**
 * Gestión de bots del multijugador desde el admin (solo admin/moderator)
 * Rutas en /api/admin/bots
 */
const canManage = (req) => req.user && (req.user.role === 'admin' || req.user.role === 'moderator');

const handler = (fn) => async (req, res) => {
  if (!canManage(req)) {
    return res.status(403).json({ success: false, message: 'No tienes permisos para gestionar bots' });
  }
  const bots = req.app.locals.botManager;
  if (!bots) return res.status(503).json({ success: false, message: 'El sistema de bots no está disponible' });
  try {
    const r = await fn(bots, req);
    if (r?.error) return res.status(r.status || 400).json({ success: false, message: r.error });
    res.json({ success: true, ...r });
  } catch (error) {
    console.error('Error en bots admin:', error);
    res.status(500).json({ success: false, message: 'Error del servidor', error: error.message });
  }
};

const mapList = (req) => {
  const mm = req.app.locals.botManager?.mapManager;
  return mm?.maps ? [...mm.maps.keys()].sort() : [];
};

export const listBots = handler(async (bots, req) => ({ bots: bots.list(), maps: mapList(req) }));
export const createBot = handler((bots, req) => bots.create(req.body || {}));
export const updateBot = handler((bots, req) => bots.update(req.params.botId, req.body || {}));
export const deleteBot = handler((bots, req) => bots.remove(req.params.botId));
export const resurrectBot = handler((bots, req) => bots.resurrect(req.params.botId));
export const teleportBot = handler((bots, req) => {
  const { map, x, y } = req.body || {};
  return bots.teleport(req.params.botId, map, x, y);
});
