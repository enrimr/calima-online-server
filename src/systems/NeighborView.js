/**
 * NeighborView.js
 * Mundo continuo: lo que hay en los mapas contiguos junto al borde (jugadores, monstruos/NPCs
 * y objetos del suelo) para que los clientes lo pinten al otro lado. También se puede interactuar
 * con ello (atacar, hablar, recoger): `positionFrom` pasa la posición real de la entidad a las
 * coordenadas del mapa de quien actúa y así se aplican las mismas reglas de distancia.
 *
 * Las posiciones se envían ya en coordenadas del mapa que lo recibe, con la misma geometría
 * que la regla de llegada de los cambios de mapa (EDGE_OVERLAP = 2: al pisar la fila 0 se
 * aparece en la fila H-2 del mapa norte). Así la fila y del mapa norte se ve en y - (H_norte - 2).
 * Las esquinas van por el vecino norte/sur y luego su vecino este/oeste (como los clientes).
 */
export const EDGE_OVERLAP = 2;
/** Casillas visibles fuera del mapa (algo más que media pantalla) */
export const NEIGHBOR_BAND = 16;

function dims(map) {
  const base = map?.layers?.base;
  if (!Array.isArray(base) || !base.length || !Array.isArray(base[0])) return null;
  return { w: base[0].length, h: base.length };
}

/**
 * Mapas contiguos (directos y en diagonal) con el desplazamiento que hay que sumar a sus
 * coordenadas para pasarlas al mapa `mapId`.
 * @param {(id:string)=>object} getMap
 * @returns {Array<{mapId:string,dx:number,dy:number}>}
 */
export function neighborOffsets(mapId, getMap) {
  const m = getMap(mapId);
  const d = dims(m);
  if (!d) return [];
  const out = [];
  const step = (fromMap, fromDims, dir) => {
    const id = fromMap?.adjacentMaps?.[dir];
    const nm = id ? getMap(id) : null;
    const nd = dims(nm);
    if (!nd) return null;
    if (dir === 'north') return { id, m: nm, d: nd, dx: 0, dy: -(nd.h - EDGE_OVERLAP) };
    if (dir === 'south') return { id, m: nm, d: nd, dx: 0, dy: fromDims.h - EDGE_OVERLAP };
    if (dir === 'west') return { id, m: nm, d: nd, dx: -(nd.w - EDGE_OVERLAP), dy: 0 };
    return { id, m: nm, d: nd, dx: fromDims.w - EDGE_OVERLAP, dy: 0 };
  };
  for (const v of ['north', 'south', null]) {
    const vert = v ? step(m, d, v) : { id: mapId, m, d, dx: 0, dy: 0 };
    if (!vert) continue;
    if (v) out.push({ mapId: vert.id, dx: vert.dx, dy: vert.dy });
    for (const h of ['west', 'east']) {
      const hor = step(vert.m, vert.d, h);
      if (hor) out.push({ mapId: hor.id, dx: vert.dx + hor.dx, dy: vert.dy + hor.dy });
    }
  }
  // Un mapa no se ve a sí mismo ni dos veces (mapas en bucle)
  const seen = new Set([mapId]);
  return out.filter(o => !seen.has(o.mapId) && seen.add(o.mapId));
}

/**
 * Desplazamiento para pasar coordenadas de `otherMap` a las de `mapId`: {dx:0,dy:0} si es el mismo
 * mapa, el del vecino si son contiguos (también en diagonal) y null si no se ven.
 */
export function mapOffset(mapId, otherMap, getMap) {
  if (mapId == null || otherMap == null) return null;
  if (String(mapId) === String(otherMap)) return { dx: 0, dy: 0 };
  const o = neighborOffsets(mapId, getMap).find(n => n.mapId === otherMap);
  return o ? { dx: o.dx, dy: o.dy } : null;
}

/**
 * Posición `pos` (del mapa `posMap`) en coordenadas del mapa `fromMap`, con `map: fromMap` para
 * las comprobaciones de rango. null si los mapas no son el mismo ni contiguos.
 */
export function positionFrom(fromMap, pos, posMap, getMap) {
  if (!pos) return null;
  const x = Number(pos.x), y = Number(pos.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const off = mapOffset(fromMap, posMap, getMap);
  return off ? { x: x + off.dx, y: y + off.dy, map: fromMap } : null;
}

/** ¿Se ve la casilla (en coordenadas del mapa actual) desde dentro, junto al borde? */
function inBand(x, y, d, band) {
  if (x < -band || y < -band || x >= d.w + band || y >= d.h + band) return false;
  return x < EDGE_OVERLAP || y < EDGE_OVERLAP || x >= d.w - EDGE_OVERLAP || y >= d.h - EDGE_OVERLAP;
}

/**
 * Instantánea de lo que se ve de los mapas contiguos desde `mapId`.
 * @param {string} mapId
 * @param {object} src
 * @param {(id)=>object} src.getMap            JSON del mapa (layers.base, adjacentMaps)
 * @param {(id)=>Array} src.playersInMap       jugadores ({socketId, username, position, ...})
 * @param {(id)=>Array} src.npcsInMap          NPCs/monstruos vivos (npcPayload)
 * @param {(id)=>Array} src.itemsInMap         objetos del suelo (publicDrop)
 * @returns {{map:string, players:Array, npcs:Array, items:Array}}
 */
export function buildNeighborView(mapId, src, band = NEIGHBOR_BAND) {
  const view = { map: mapId, players: [], npcs: [], items: [] };
  const d = dims(src.getMap(mapId));
  if (!d) return view;
  for (const { mapId: nid, dx, dy } of neighborOffsets(mapId, src.getMap)) {
    const place = (x, y) => {
      const lx = Math.round(Number(x)) + dx, ly = Math.round(Number(y)) + dy;
      return Number.isFinite(lx) && Number.isFinite(ly) && inBand(lx, ly, d, band) ? { x: lx, y: ly } : null;
    };
    for (const p of src.playersInMap(nid) || []) {
      if (!p?.position || p.isHidden) continue;
      const at = place(p.position.x, p.position.y);
      if (!at) continue;
      view.players.push({
        socketId: p.socketId, username: p.username, fromMap: nid, ...at,
        direction: p.position.direction || p.direction || 'down',
        class: p.class, race: p.race, level: p.level, appearance: p.appearance, equipment: p.equipment,
        faction: p.faction, isGhost: !!p.isGhost, isAlive: p.isAlive !== false
      });
    }
    for (const n of src.npcsInMap(nid) || []) {
      if (!n?.position) continue;
      const at = place(n.position.x, n.position.y);
      if (!at) continue;
      view.npcs.push({
        instanceId: n.instanceId, npcTypeId: n.npcTypeId, name: n.name, type: n.type, fromMap: nid, ...at,
        direction: n.position.direction || 'down', look: n.look, variant: n.variant, appearance: n.appearance, behavior: n.behavior,
        level: n.stats?.level, hp: n.stats?.hp, maxHp: n.stats?.maxHp
      });
    }
    for (const it of src.itemsInMap(nid) || []) {
      const at = place(it.x, it.y);
      if (at) view.items.push({ dropId: it.dropId, itemId: it.itemId, qty: it.qty, fromMap: nid, ...at });
    }
  }
  return view;
}

/**
 * Envía periódicamente a cada mapa con jugadores lo que se ve de sus vecinos ('neighbor_view').
 * Solo emite cuando cambia, para no gastar ancho de banda con el mundo quieto.
 * @returns {{tick:Function, stop:Function}}
 */
export function startNeighborView({ io, connectedPlayers, intervalMs = 300, ...src }) {
  const last = new Map();
  const tick = () => {
    const occupied = new Set();
    for (const p of connectedPlayers.values()) if (p?.map) occupied.add(p.map);
    for (const id of [...last.keys()]) if (!occupied.has(id)) last.delete(id);
    // Cada mapa se consulta una vez por tick aunque lo vean varios vecinos
    const memo = (fn) => { const c = new Map(); return (id) => (c.has(id) ? c.get(id) : (c.set(id, fn(id)), c.get(id))); };
    const cached = { getMap: src.getMap, playersInMap: memo(src.playersInMap), npcsInMap: memo(src.npcsInMap), itemsInMap: memo(src.itemsInMap) };
    for (const mapId of occupied) {
      const view = buildNeighborView(mapId, cached);
      const key = JSON.stringify(view);
      if (last.get(mapId) === key) continue;
      last.set(mapId, key);
      io.to(mapId).emit('neighbor_view', view);
    }
  };
  const timer = setInterval(() => { try { tick(); } catch (e) { console.error('NeighborView:', e.message); } }, intervalMs);
  timer.unref?.();
  // Al entrar en un mapa: lo que se ve en ese momento, aunque no haya cambiado
  const sendTo = (socket, mapId) => {
    try { socket.emit('neighbor_view', buildNeighborView(mapId, src)); } catch (e) { console.error('NeighborView:', e.message); }
  };
  return { tick, sendTo, stop: () => clearInterval(timer), lastSent: (id) => last.get(id) };
}
