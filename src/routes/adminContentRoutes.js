import express from 'express';
import { saveEntry, deleteEntry, resetEntry, entryState, ContentEditError } from '../content/ContentStore.js';

const ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/;

/**
 * Game content editor (admin panel → «Contenido»). Mount behind protect + authorize.
 *  GET    /                         collections with counts
 *  GET    /:collection              entries ({ id, state, data }) + deleted ids
 *  PUT    /:collection/:id          { data } replaces/creates the entry (admin only)
 *  DELETE /:collection/:id          deletes it (admin only)
 *  POST   /:collection/:id/reset    back to the file value (admin only)
 * Changes apply live (registry + rule tables) and are stored in MongoDB, so they survive restarts.
 */
export default function adminContentRoutes({ getRegistry, getStore, isReady = () => true, onChange = () => {} }) {
  const router = express.Router();
  const adminOnly = (req, res, next) => req.user?.role === 'admin' ? next()
    : res.status(403).json({ success: false, message: 'Solo un administrador puede editar el contenido' });
  const needDb = async (req, res, next) => {
    let ok = false;
    try { ok = await isReady(); } catch { ok = false; }
    if (ok && getRegistry().dbEdits) return next();
    res.status(503).json({ success: false, message: 'El contenido aún no está sincronizado con la base de datos' });
  };
  const validId = (req, res, next) => ID_RE.test(req.params.id) ? next()
    : res.status(400).json({ success: false, message: 'Id no válido (letras, números, _ : . -; máx. 64)' });
  const handle = fn => async (req, res) => {
    try { await fn(req, res); } catch (err) {
      if (err instanceof ContentEditError) return res.status(err.status).json({ success: false, message: err.message });
      console.error('❌ Content editor:', err);
      res.status(500).json({ success: false, message: 'Error guardando el contenido' });
    }
  };
  const user = req => req.user?.username || String(req.user?._id || '') || null;

  router.get('/', (req, res) => {
    const reg = getRegistry();
    const collections = Object.keys(reg.fileCollections).map(name => {
      const ids = new Set([...Object.keys(reg.collections[name] || {}), ...Object.keys(reg.fileCollections[name])]);
      let edited = 0;
      for (const id of ids) if (entryState(reg, name, id) !== 'file') edited++;
      return { name, count: Object.keys(reg.collections[name] || {}).length, edited };
    });
    res.json({ success: true, version: reg.version, synced: !!reg.dbEdits, collections });
  });

  router.get('/:collection', (req, res) => {
    const reg = getRegistry();
    const name = req.params.collection;
    if (!(name in reg.fileCollections)) return res.status(404).json({ success: false, message: 'Colección desconocida' });
    const entries = Object.entries(reg.collections[name] || {}).map(([id, data]) => ({ id, state: entryState(reg, name, id), data }));
    const deleted = Object.keys(reg.fileCollections[name]).filter(id => entryState(reg, name, id) === 'deleted');
    res.json({ success: true, collection: name, entries, deleted });
  });

  router.put('/:collection/:id', adminOnly, needDb, validId, handle(async (req, res) => {
    if (!req.body || !('data' in req.body)) throw new ContentEditError('Falta "data"');
    const { collection, id } = req.params;
    const entry = await saveEntry(getRegistry(), getStore(), collection, id, req.body.data, user(req));
    await onChange(collection, id, entry);
    res.json({ success: true, id, state: entryState(getRegistry(), collection, id), data: entry, version: getRegistry().version });
  }));

  router.delete('/:collection/:id', adminOnly, needDb, validId, handle(async (req, res) => {
    const { collection, id } = req.params;
    await deleteEntry(getRegistry(), getStore(), collection, id, user(req));
    await onChange(collection, id, undefined);
    res.json({ success: true, id, state: 'deleted', version: getRegistry().version });
  }));

  router.post('/:collection/:id/reset', adminOnly, needDb, validId, handle(async (req, res) => {
    const { collection, id } = req.params;
    const data = await resetEntry(getRegistry(), getStore(), collection, id);
    await onChange(collection, id, data ?? undefined);
    res.json({ success: true, id, state: data == null ? 'removed' : 'file', data, version: getRegistry().version });
  }));

  return router;
}
