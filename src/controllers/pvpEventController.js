/**
 * Evento «todos contra todos» (solo admin/moderator). Rutas en /api/admin/pvp-event
 * GET → estado · POST {minutes, maps?: [mapId]} → activar · DELETE → terminar
 * Avisa a todos los jugadores conectados con 'pvp_event' {active, maps, endsAt, ...}.
 */
const canManage = (req) => req.user && (req.user.role === 'admin' || req.user.role === 'moderator');

const cityMaps = (mm) => (mm?.maps ? [...mm.maps.entries()].filter(([, m]) => m?.safeZone).map(([id]) => id).sort() : []);

const handler = (fn) => (req, res) => {
  if (!canManage(req)) {
    return res.status(403).json({ success: false, message: 'Solo admin o moderador pueden gestionar el evento' });
  }
  const ev = req.app.locals.pvpEvent;
  if (!ev) return res.status(503).json({ success: false, message: 'El evento no está disponible' });
  const r = fn(ev, req);
  if (r?.error) return res.status(400).json({ success: false, message: r.error });
  res.json({ success: true, ...r, cities: cityMaps(req.app.locals.mapManager) });
};

const broadcast = (req, ev) => req.app.locals.io?.emit('pvp_event', ev.status());

export const getPvpEvent = handler((ev) => ({ event: ev.status() }));

export const startPvpEvent = handler((ev, req) => {
  const { minutes, maps } = req.body || {};
  const cities = cityMaps(req.app.locals.mapManager);
  if (Array.isArray(maps) && maps.some(m => !cities.includes(String(m)))) {
    return { error: 'Solo se pueden elegir ciudades (zonas seguras)' };
  }
  const r = ev.start({ by: req.user.username, minutes: minutes ?? 30, maps });
  if (!r.error) {
    console.log(`⚔️ Evento todos contra todos activado por ${req.user.username}:`, r.event);
    broadcast(req, ev);
  }
  return r;
});

export const stopPvpEvent = handler((ev, req) => {
  const r = ev.stop();
  console.log(`🕊️ Evento todos contra todos terminado por ${req.user.username}`);
  broadcast(req, ev);
  return { ...r, event: ev.status() };
});
