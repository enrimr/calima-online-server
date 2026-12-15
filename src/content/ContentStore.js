/**
 * Game content in the database.
 *
 *  files (content/base/*.json, src/data/*.js) + mods  ──startup──▶  MongoDB `contententries`
 *                                                                     │  edits from the admin panel
 *  registry (/api/content, server rule tables, npc types)  ◀──────────┘
 *
 * On startup every entry from the files is written to the DB. Entries never edited follow the
 * files (so a file update reaches the DB on the next deploy); entries edited, added or deleted
 * from the admin panel (`edited: true`) keep their DB value until someone resets them.
 *
 * `store` is a small adapter ({ all, upsert, remove }) so this logic is testable without MongoDB;
 * mongoStore(Model) builds it on top of models/ContentEntry.js.
 */
import { applyPatch, setCollections, ModError } from './ContentRegistry.js';

export class ContentEditError extends Error {
  constructor(message, status = 400) { super(message); this.name = 'ContentEditError'; this.status = status; }
}

export function mongoStore(Model) {
  return {
    all: () => Model.find({}).lean(),
    upsert: (collectionName, entryId, fields) =>
      Model.updateOne({ collectionName, entryId }, { $set: fields }, { upsert: true }),
    remove: (collectionName, entryId) => Model.deleteOne({ collectionName, entryId })
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Effective collections = files, then every DB entry marked as edited */
function effectiveCollections(fileCollections, docs) {
  const out = structuredClone(fileCollections);
  for (const d of docs) {
    if (!d.edited || !(d.collectionName in out)) continue;
    if (d.deleted) delete out[d.collectionName][d.entryId];
    else out[d.collectionName][d.entryId] = d.data;
  }
  return out;
}

/**
 * Copies the file content into the DB and applies the admin edits to the registry.
 * @returns {{ written: number, removed: number, edited: number }}
 */
export async function syncContentWithDb(registry, store) {
  const files = registry.fileCollections;
  const docs = await store.all();
  const byKey = new Map(docs.map(d => [`${d.collectionName}\u0000${d.entryId}`, d]));
  let written = 0, removed = 0, edited = 0;
  for (const [name, entries] of Object.entries(files)) {
    for (const [id, data] of Object.entries(entries)) {
      const doc = byKey.get(`${name}\u0000${id}`);
      if (doc && doc.edited) continue;
      if (!doc || !same(doc.data, data)) { await store.upsert(name, id, { data, edited: false, deleted: false }); written++; }
    }
  }
  for (const d of docs) {
    if (d.edited) { edited++; continue; }
    if (!files[d.collectionName] || !(d.entryId in files[d.collectionName])) { await store.remove(d.collectionName, d.entryId); removed++; }
  }
  setCollections(registry, effectiveCollections(files, docs));
  registry.dbEdits = new Map(docs.filter(d => d.edited && d.collectionName in files)
    .map(d => [`${d.collectionName}\u0000${d.entryId}`, { deleted: !!d.deleted, updatedBy: d.updatedBy || null, updatedAt: d.updatedAt || null }]));
  return { written, removed, edited };
}

function checkCollection(registry, name) {
  if (!registry.fileCollections || !(name in registry.fileCollections)) throw new ContentEditError(`Unknown collection "${name}"`, 404);
}

function commit(registry, name, id, nextEntry) {
  const collections = { ...registry.collections, [name]: { ...registry.collections[name] } };
  if (nextEntry === undefined) delete collections[name][id];
  else collections[name][id] = nextEntry;
  setCollections(registry, collections);
}

/** Saves (replaces) one entry from the admin panel. Validated like a mod entry. */
export async function saveEntry(registry, store, name, id, data, user = null) {
  checkCollection(registry, name);
  const base = { ...registry.collections[name] };
  delete base[id];
  let next;
  try { next = applyPatch(base, { [id]: data }, { modId: 'admin', name }); } catch (err) {
    if (err instanceof ModError) throw new ContentEditError(err.message.replace(/^Mod "admin": /, ''));
    throw err;
  }
  if (data === null) throw new ContentEditError('Use DELETE to remove an entry');
  await store.upsert(name, id, { data: next[id], edited: true, deleted: false, updatedBy: user });
  commit(registry, name, id, next[id]);
  registry.dbEdits?.set(`${name}\u0000${id}`, { deleted: false, updatedBy: user, updatedAt: new Date() });
  return next[id];
}

/** Deletes one entry (kept as a deleted mark so the files do not bring it back) */
export async function deleteEntry(registry, store, name, id, user = null) {
  checkCollection(registry, name);
  if (!(id in registry.collections[name])) throw new ContentEditError(`"${id}" not found in ${name}`, 404);
  await store.upsert(name, id, { data: null, edited: true, deleted: true, updatedBy: user });
  commit(registry, name, id, undefined);
  registry.dbEdits?.set(`${name}\u0000${id}`, { deleted: true, updatedBy: user, updatedAt: new Date() });
}

/** Drops the admin edit: the entry goes back to the file value (or disappears if it was added) */
export async function resetEntry(registry, store, name, id) {
  checkCollection(registry, name);
  const fileValue = registry.fileCollections[name][id];
  if (fileValue === undefined) await store.remove(name, id);
  else await store.upsert(name, id, { data: fileValue, edited: false, deleted: false, updatedBy: null });
  commit(registry, name, id, fileValue === undefined ? undefined : structuredClone(fileValue));
  registry.dbEdits?.delete(`${name}\u0000${id}`);
  return fileValue ?? null;
}

/** Entry state for the admin panel: file | edited | added | deleted */
export function entryState(registry, name, id) {
  const edit = registry.dbEdits?.get(`${name}\u0000${id}`);
  if (!edit) return 'file';
  if (edit.deleted) return 'deleted';
  return id in registry.fileCollections[name] ? 'edited' : 'added';
}
