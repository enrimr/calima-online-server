/**
 * Modo «Ver» del admin (systems/WatchView.js).
 * GET /api/admin/watch              → { success, targets }
 * GET /api/admin/watch/:kind/:id    → { success, view } | 404 si ya no está
 */
import { listWatchTargets, buildWatchView } from '../systems/WatchView.js';
import { getMonsterLook } from '../data/onlineSpawns.js';

const allowed = (req) => req.user && (req.user.role === 'admin' || req.user.role === 'moderator');

/** Datos en memoria del servidor (jugadores conectados, bots, criaturas y mapas) */
export async function watchSources(app) {
  const { connectedPlayers } = await import('../server.js');
  const { botManager, npcManager, mapManager, guardSystem } = app.locals;
  const players = [...connectedPlayers].map(([socketId, p]) => ({ ...p, socketId }));
  for (const b of botManager?.bots?.values?.() || []) if (b.active) players.push(botManager.toPlayer(b));
  return { players, npcs: npcManager?.activeNPCs || new Map(), maps: mapManager?.maps || new Map(), guards: guardSystem?.guards, lookOf: getMonsterLook };
}

export function createWatchHandlers(getSources = (req) => watchSources(req.app)) {
  const listTargets = async (req, res) => {
    if (!allowed(req)) return res.status(403).json({ success: false, message: 'Solo admin o moderador' });
    try {
      res.json({ success: true, targets: listWatchTargets(await getSources(req)) });
    } catch (e) {
      console.error('❌ Modo Ver (lista):', e);
      res.status(500).json({ success: false, message: 'No se pudo obtener la lista' });
    }
  };
  const getView = async (req, res) => {
    if (!allowed(req)) return res.status(403).json({ success: false, message: 'Solo admin o moderador' });
    try {
      const view = buildWatchView(req.params.kind, req.params.id, await getSources(req));
      if (!view) return res.status(404).json({ success: false, message: 'Ya no está en el mundo (desconectado o muerto)' });
      res.json({ success: true, view });
    } catch (e) {
      console.error('❌ Modo Ver:', e);
      res.status(500).json({ success: false, message: 'No se pudo obtener la vista' });
    }
  };
  return { listTargets, getView };
}

export const { listTargets: listWatchTargetsHandler, getView: getWatchView } = createWatchHandlers();
