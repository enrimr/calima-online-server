/**
 * Muerte decidida por el servidor.
 *
 * El servidor lleva la vida de cada jugador (bestias, guardias, veneno, PvP). Si llega a 0, el jugador muere
 * aunque su juego no lo avise: pasa a fantasma, se guarda muerto y todo lo que lleva (menos la barca) cae al
 * suelo compartido del mapa (GroundItems), donde lo puede recoger cualquiera.
 * Lo comprueba `checkDeaths` cada poco; `player.deathHandled` evita procesar dos veces la misma muerte
 * (se pone a false al resucitar).
 */
import { isDead } from './HealthValidator.js';
import { hooks } from '../mods/hooks.js';
import { isVessel } from './Boat.js';

export const DEATH_CHECK_MS = 1000;
const DROP_RADIUS = 2;

/** Reparte el inventario (menos embarcaciones) alrededor de (x, y): { inventory: lo que se queda, drops } */
export function deathDrops({ inventory, map, x, y, isWalkable = () => true, rnd = Math.random }) {
  const kept = [];
  const drops = [];
  for (const it of (Array.isArray(inventory) ? inventory : [])) {
    if (!it || !it.itemId || !(Number(it.quantity) > 0)) continue;
    const plain = typeof it.toObject === 'function' ? it.toObject() : { ...it };
    if (isVessel(it.itemId)) { kept.push(plain); continue; }
    const dx = Math.floor(rnd() * (2 * DROP_RADIUS + 1)) - DROP_RADIUS;
    const dy = Math.floor(rnd() * (2 * DROP_RADIUS + 1)) - DROP_RADIUS;
    const ok = isWalkable(map, x + dx, y + dy);
    drops.push({ itemId: it.itemId, qty: Math.floor(Number(it.quantity)), map, x: ok ? x + dx : x, y: ok ? y + dy : y });
  }
  return { inventory: kept, drops };
}

/**
 * Jugadores conectados muertos (según el servidor) cuya muerte aún no se ha procesado.
 * Marca la muerte en memoria al momento y devuelve [socketId, player, wasAlive].
 */
export function collectNewDeaths(players) {
  const out = [];
  for (const [sid, p] of players) {
    if (!p || p.isBot || !p.characterId || p.deathHandled || !isDead(p)) continue;
    const wasAlive = p.isAlive !== false && !p.isGhost;
    p.deathHandled = true;
    p.hp = 0;
    p.isAlive = false;
    p.isGhost = true;
    out.push([sid, p, wasAlive]);
  }
  return out;
}

/**
 * Procesa una muerte: guarda al personaje muerto y sin objetos, los deja en el suelo y avisa.
 * deps: { io, Character, npcManager, guardSystem, groundItems, mapManager, publicDrop }
 */
export async function processDeath(sid, player, wasAlive, deps) {
  const { io, Character, npcManager, guardSystem, groundItems, mapManager, publicDrop } = deps;
  // Sesión vieja de un personaje que ha vuelto a entrar (recarga): su muerte no mata a la nueva
  if (player.evicted) return;
  if (wasAlive) {
    hooks.emit('onPlayerDeath', { socketId: sid, player });
    await npcManager.clearPlayerAsTarget(sid);
    io.to(player.map).emit('player_state_changed', {
      socketId: sid, username: player.username, isGhost: true, isAlive: false, hp: 0, reason: 'death'
    });
  }
  const character = await Character.findById(player.characterId);
  if (!character || player.evicted) return;
  if (wasAlive && guardSystem.onPlayerDied(sid) > 0) character.criminalStatus = player.criminalStatus;
  const pos = player.position || {};
  const r = deathDrops({
    inventory: character.inventory, map: player.map, x: Number(pos.x) || 0, y: Number(pos.y) || 0,
    isWalkable: (m, x, y) => (mapManager.isWalkable ? mapManager.isWalkable(m, x, y) : true)
  });
  character.inventory = r.inventory;
  for (const k of Object.keys(character.equipment?.toObject?.() || character.equipment || {})) character.equipment[k] = null;
  character.markModified('inventory');
  character.markModified('equipment');
  character.stats.hp = 0;
  character.state.isAlive = false;
  await character.save();
  player.equipment = {};
  const owner = String(player.characterId);
  for (const d of r.drops) {
    const { drop, evicted } = groundItems.add(d, owner);
    io.to(drop.map).emit('ground_item_added', publicDrop(drop));
    for (const old of evicted) io.to(old.map).emit('ground_item_removed', { dropId: old.dropId, map: old.map });
  }
  // Al propio jugador: muerto, con el inventario que le queda (su juego entra en modo fantasma si no lo estaba)
  io.to(sid).emit('player_died', { inventory: r.inventory, dropped: r.drops.length, x: pos.x, y: pos.y });
}
