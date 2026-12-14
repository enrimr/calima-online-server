/**
 * Modo «Ver» del admin: muestra lo mismo que está viendo un jugador online (o bot),
 * un monstruo/animal o un NPC fijo de ciudad. El servidor solo envía quién está dónde;
 * el admin pinta el terreno con los mismos JSON de mapas y los mismos sprites del juego.
 *
 *   GET /api/admin/watch                → { targets: [...] }  (a quién se puede seguir)
 *   GET /api/admin/watch/:kind/:id      → { view }            (instantánea de su pantalla)
 *
 * kind: 'player' (id = characterId o "bot:<id>"), 'npc' (instanceId de una criatura viva)
 *       o 'town' (id = "<mapId>:<índice>" de un NPC fijo de data/maps/*.json).
 *
 * La cámara se calcula como en el cliente web (RendererCore.getCamera): centrada en el
 * sujeto y sin salirse del mapa, con la ventana de escritorio (20×13 casillas).
 */
import { isHidden } from './Hiding.js';

export const WATCH_VIEWPORT = { width: 20, height: 13 };
export const WATCH_KINDS = ['player', 'npc', 'town'];

/** Cámara del cliente: esquina superior izquierda de la ventana visible */
export function cameraFor(x, y, mapW, mapH, vp = WATCH_VIEWPORT) {
  const clamp = (v, max) => Math.max(0, Math.min(v, Math.max(0, max)));
  return {
    x: clamp(x - Math.floor(vp.width / 2), mapW - vp.width),
    y: clamp(y - Math.floor(vp.height / 2), mapH - vp.height),
    width: vp.width,
    height: vp.height
  };
}

const inView = (cam, p) => p && p.x >= cam.x && p.x < cam.x + cam.width && p.y >= cam.y && p.y < cam.y + cam.height;

function mapSize(map) {
  const base = map?.layers?.base;
  return { width: base?.[0]?.length || 60, height: base?.length || 40 };
}

/** Jugador (o bot) en el formato común del modo Ver */
function playerEntry(p, now) {
  const pos = p.position || {};
  return {
    kind: 'player', id: p.isBot ? p.socketId : String(p.characterId), name: p.username,
    map: p.map || pos.map, x: pos.x, y: pos.y, level: p.level, hp: p.hp, maxHp: p.maxHp,
    race: p.race || 'human', class: p.class, faction: p.faction,
    isGhost: !!p.isGhost, isHidden: isHidden(p, now), isBot: !!p.isBot
  };
}

function npcEntry(instanceId, npcData) {
  // (target.id de jugador es un socketId: no sale del servidor; collect lo cambia por el nombre)
  const { instance, npcType } = npcData;
  const pos = instance.position || {};
  const target = instance.target?.type && instance.target.type !== 'none' ? instance.target : null;
  return {
    kind: 'npc', id: instanceId, name: npcType.name, npcTypeId: npcType.npcTypeId,
    map: pos.map, x: pos.x, y: pos.y, level: npcType.stats?.level, hp: instance.state?.hp,
    maxHp: instance.state?.maxHp, look: npcData.look || null, hostile: !!npcType.behavior?.hostile,
    inCombat: !!instance.state?.isInCombat, target: target ? { type: target.type, id: target.id } : null,
    pet: npcData.isPet ? (npcData.ownerName || true) : null
  };
}

/** NPCs fijos del mapa; los guardias se mueven (GuardSystem): se usa su posición actual */
function townEntries(mapId, map, guards) {
  return (map?.npcs || []).map((n, i) => {
    const g = guards?.get?.(`${mapId}#${i}`);
    const e = { kind: 'town', id: `${mapId}:${i}`, name: n.name || n.type, npcType: n.type, map: mapId, x: n.x, y: n.y };
    if (g) Object.assign(e, { x: g.x, y: g.y, hp: g.hp, maxHp: g.maxHp, isGhost: !g.alive, inCombat: !!g.targetId });
    return e;
  });
}

/**
 * Fuentes de datos (inyectables para tests):
 * @param {object} src
 * @param {Iterable<object>} src.players  jugadores conectados (connectedPlayers.values()) + bots (toPlayer)
 * @param {Map} src.npcs                  npcManager.activeNPCs (instanceId → { instance, npcType })
 * @param {Map} src.maps                  mapManager.maps (mapId → JSON)
 * @param {Map} [src.guards]             guardSystem.guards (posición actual de los guardias)
 * @param {(npcType) => string} [src.lookOf] dibujo del monstruo (getMonsterLook)
 */
function collect(src, now) {
  const players = [...(src.players || [])].filter(p => p && p.position).map(p => playerEntry(p, now));
  const npcs = [];
  for (const [id, d] of src.npcs || []) {
    if (!d?.instance?.state?.isAlive) continue;
    const e = npcEntry(id, d);
    if (!e.look && src.lookOf) e.look = src.lookOf(d.npcType);
    npcs.push(e);
  }
  // socketId → nombre, para saber a quién persigue cada criatura (target.id es un socketId)
  const nameBySocket = new Map([...(src.players || [])].filter(p => p?.socketId).map(p => [p.socketId, p.username]));
  for (const n of npcs) {
    if (n.target) n.target = { type: n.target.type, name: n.target.type === 'player' ? (nameBySocket.get(n.target.id) || null) : null };
  }
  return { players, npcs, nameBySocket };
}

export function listWatchTargets(src, now = Date.now()) {
  const { players, npcs } = collect(src, now);
  const mapName = (id) => src.maps?.get(id)?.name || id;
  const towns = [];
  for (const [mapId, map] of src.maps || []) towns.push(...townEntries(mapId, map, src.guards));
  const withMap = (e) => ({ ...e, mapName: mapName(e.map) });
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'es');
  return {
    players: players.map(withMap).sort(byName),
    npcs: npcs.map(withMap).sort((a, b) => String(a.map).localeCompare(String(b.map)) || byName(a, b)),
    towns: towns.map(withMap).sort((a, b) => String(a.map).localeCompare(String(b.map)) || byName(a, b))
  };
}

/** Instantánea de lo que ve el sujeto; null si no existe (desconectado, muerto, id erróneo) */
export function buildWatchView(kind, id, src, now = Date.now()) {
  if (!WATCH_KINDS.includes(kind)) return null;
  const { players, npcs } = collect(src, now);
  let subject = null;
  if (kind === 'player') subject = players.find(p => p.id === String(id));
  else if (kind === 'npc') subject = npcs.find(n => n.id === String(id));
  else {
    const [mapId, idx] = String(id).split(':');
    subject = townEntries(mapId, src.maps?.get(mapId), src.guards)[Number(idx)] || null;
  }
  if (!subject || !Number.isFinite(subject.x) || !Number.isFinite(subject.y)) return null;

  const map = src.maps?.get(subject.map);
  const size = mapSize(map);
  const camera = cameraFor(subject.x, subject.y, size.width, size.height);
  const here = (e) => e.map === subject.map && inView(camera, e);
  const visiblePlayers = players.filter(here);
  const visibleNpcs = npcs.filter(here);
  const visibleTowns = townEntries(subject.map, map, src.guards).filter(here);

  return {
    subject: { ...subject, mapName: map?.name || subject.map },
    map: { id: subject.map, name: map?.name || subject.map, ...size, safeZone: !!map?.safeZone },
    camera,
    players: visiblePlayers,
    npcs: visibleNpcs,
    towns: visibleTowns,
    at: now
  };
}
