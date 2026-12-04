/**
 * Guardias de ciudad gestionados por el servidor.
 *
 * Los guardias son los NPCs de los JSON de mapas cuyo `type` empieza por "guard"
 * (p. ej. "guard", "guard_city"). Se identifican por `${mapId}#${índice en map.npcs}`.
 * IA (igual que el modo offline de Godot / js/entities/NPC.js guardBehavior):
 *  - Persiguen al criminal vivo más cercano (criminalStatus >= umbral) a <= GUARD_RANGE casillas.
 *  - Si está adyacente, le atacan cada GUARD_ATTACK_MS (daño GUARD_DAMAGE).
 *  - Sin objetivo, vuelven a su puesto.
 *  - Si un criminal muere poco después de un golpe de guardia, se le aplica justicia:
 *    pierde el 10% de sus puntos de criminalidad (mínimo 1).
 *
 * Eventos al cliente:
 *  - guards_state        {map, guards: [{guardId, index, x, y}]}  (al jugador, al entrar/cambiar de mapa)
 *  - guard_moved         {guardId, map, index, x, y}               (a la sala del mapa)
 *  - npc_attacked_player {instanceId: guardId, npcName, damage, isGuard: true} (al jugador)
 *  - npc_combat_action   {instanceId: guardId, npcName, targetSocketId, targetName, damage} (al mapa)
 *  - guard_justice       {reduction, oldStatus, criminalStatus, guardName} (al jugador)
 */

const GUARD_RANGE = 8;
const GUARD_DAMAGE = [15, 25];
const GUARD_MOVE_MS = 400;
const GUARD_ATTACK_MS = 1000;
const TICK_MS = 200;
const JUSTICE_WINDOW_MS = 10000;
const CRIMINAL_THRESHOLD = 50;

class GuardSystem {
  /**
   * @param {object} deps
   * @param {object} deps.io               servidor socket.io
   * @param {object} deps.mapManager       MapManager (getAllMapIds, getMapNPCs, isWalkable)
   * @param {Map}    deps.connectedPlayers socketId -> jugador
   * @param {object} [deps.npcManager]     para no pisar NPCs del servidor
   */
  constructor({ io, mapManager, connectedPlayers, npcManager = null, now = () => Date.now(), rnd = Math.random,
    criminalThreshold = CRIMINAL_THRESHOLD }) {
    this.io = io;
    this.mapManager = mapManager;
    this.connectedPlayers = connectedPlayers;
    this.npcManager = npcManager;
    this.now = now;
    this.rnd = rnd;
    this.criminalThreshold = criminalThreshold;
    this.guards = new Map(); // guardId -> guard
    this.lastGuardHit = new Map(); // socketId -> {at, guardName}
    this.timer = null;
    /** Hook opcional: (player, newCriminalStatus) => Promise, para persistir en BD */
    this.onJustice = null;
  }

  /** Carga los guardias de todos los mapas */
  load() {
    this.guards.clear();
    for (const mapId of this.mapManager.getAllMapIds()) {
      const npcs = this.mapManager.getMapNPCs(mapId) || [];
      npcs.forEach((n, index) => {
        if (!n || typeof n.type !== 'string' || !n.type.startsWith('guard')) return;
        const x = Number(n.x), y = Number(n.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const guardId = `${mapId}#${index}`;
        this.guards.set(guardId, {
          guardId, map: mapId, index, type: n.type, name: n.name || 'Guardia',
          home: { x, y }, x, y, nextMoveAt: 0, nextAttackAt: 0, targetId: null
        });
      });
    }
    return this.guards.size;
  }

  start() {
    if (!this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  getGuardsInMap(mapId) {
    return [...this.guards.values()]
      .filter((g) => g.map === mapId)
      .map((g) => ({ guardId: g.guardId, index: g.index, x: g.x, y: g.y }));
  }

  /** Envía al jugador el estado de los guardias de su mapa */
  sendState(socketId, mapId) {
    this.io.to(socketId).emit('guards_state', { map: mapId, guards: this.getGuardsInMap(mapId) });
  }

  isCriminal(player) {
    return (player.criminalStatus || 0) >= this.criminalThreshold;
  }

  _canTarget(player, mapId) {
    return player && player.map === mapId && player.position && player.hp > 0
      && player.isAlive !== false && !player.isGhost && this.isCriminal(player);
  }

  _playersInMap(mapId) {
    const out = [];
    for (const [socketId, p] of this.connectedPlayers) {
      if (p.map === mapId) out.push([socketId, p]);
    }
    return out;
  }

  tick() {
    const now = this.now();
    const byMap = new Map();
    for (const g of this.guards.values()) {
      if (!byMap.has(g.map)) byMap.set(g.map, this._playersInMap(g.map));
      const players = byMap.get(g.map);
      if (players.length === 0) continue; // nadie mira: no hace falta mover
      this._think(g, players, now);
    }
  }

  _think(g, players, now) {
    // Objetivo: criminal más cercano dentro del rango
    let target = null, targetId = null, best = Infinity;
    for (const [socketId, p] of players) {
      if (!this._canTarget(p, g.map)) continue;
      const d = Math.abs(p.position.x - g.x) + Math.abs(p.position.y - g.y);
      if (d <= GUARD_RANGE && (d < best || (d === best && socketId === g.targetId))) {
        best = d; target = p; targetId = socketId;
      }
    }
    g.targetId = targetId;

    if (target && best <= 1) {
      if (now >= g.nextAttackAt) {
        g.nextAttackAt = now + GUARD_ATTACK_MS;
        this._attack(g, targetId, target, now);
      }
      return;
    }
    if (now < g.nextMoveAt) return;
    g.nextMoveAt = now + GUARD_MOVE_MS;
    if (target) {
      this._stepTowards(g, target.position, players);
    } else if (g.x !== g.home.x || g.y !== g.home.y) {
      g.nextMoveAt = now + GUARD_MOVE_MS * 2;
      this._stepTowards(g, g.home, players);
    }
  }

  _attack(g, socketId, player, now) {
    const [min, max] = GUARD_DAMAGE;
    const damage = min + Math.floor(this.rnd() * (max - min + 1));
    // El cliente descuenta la vida y la reporta con update_stats (como con los demás NPCs)
    this.lastGuardHit.set(socketId, { at: now, guardName: g.name });
    this.io.to(socketId).emit('npc_attacked_player', {
      instanceId: g.guardId, npcName: g.name, damage, isGuard: true, timestamp: now
    });
    this.io.to(g.map).emit('npc_combat_action', {
      instanceId: g.guardId, npcName: g.name, targetSocketId: socketId, targetName: player.username, damage
    });
  }

  /** Da un paso por el camino más corto (BFS acotado) hacia el destino, rodeando muros */
  _stepTowards(g, dest, players) {
    const step = this._nextStep(g, dest, players);
    if (!step) return false;
    g.x = step.x; g.y = step.y;
    this.io.to(g.map).emit('guard_moved', { guardId: g.guardId, map: g.map, index: g.index, x: g.x, y: g.y });
    return true;
  }

  _nextStep(g, dest, players) {
    const margin = GUARD_RANGE + 4;
    const key = (x, y) => `${x},${y}`;
    const start = key(g.x, g.y);
    const prev = new Map([[start, null]]);
    const queue = [[g.x, g.y]];
    let found = null;
    // Vecinos ordenados para preferir el eje con más distancia
    const order = Math.abs(dest.x - g.x) >= Math.abs(dest.y - g.y)
      ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
    for (let qi = 0; qi < queue.length && qi < 2000; qi++) {
      const [cx, cy] = queue[qi];
      const dirs = [...order].sort((a, b) =>
        (Math.abs(dest.x - cx - a[0]) + Math.abs(dest.y - cy - a[1]))
        - (Math.abs(dest.x - cx - b[0]) + Math.abs(dest.y - cy - b[1])));
      for (const [sx, sy] of dirs) {
        const nx = cx + sx, ny = cy + sy, k = key(nx, ny);
        if (prev.has(k)) continue;
        if (Math.abs(nx - g.home.x) > margin + GUARD_RANGE || Math.abs(ny - g.home.y) > margin + GUARD_RANGE) continue;
        if (nx === dest.x && ny === dest.y) {
          if (this._free(g, nx, ny, players)) {
            prev.set(k, key(cx, cy));
            found = k;
          } else {
            // El destino (jugador) está ocupado: basta con llegar a su lado
            found = key(cx, cy);
            if (found === start) return null;
          }
          break;
        }
        if (!this._free(g, nx, ny, players)) continue;
        prev.set(k, key(cx, cy));
        queue.push([nx, ny]);
      }
      if (found) break;
    }
    if (!found) return null;
    let cur = found;
    while (prev.get(cur) !== start) cur = prev.get(cur);
    const [x, y] = cur.split(',').map(Number);
    return { x, y };
  }

  _free(g, x, y, players) {
    if (!this.mapManager.isWalkable(g.map, x, y)) return false;
    for (const other of this.guards.values()) {
      if (other !== g && other.map === g.map && other.x === x && other.y === y) return false;
    }
    for (const [, p] of players) {
      if (p.position && p.position.x === x && p.position.y === y && !p.isGhost) return false;
    }
    if (this.npcManager && typeof this.npcManager.isPositionOccupiedByNPC === 'function') {
      try {
        if (this.npcManager.isPositionOccupiedByNPC(x, y, g.map)) return false;
      } catch { /* sin NPCs */ }
    }
    return true;
  }

  /**
   * Llamar cuando un jugador muere. Si le había golpeado un guardia hace poco y es criminal,
   * aplica justicia (reduce sus puntos de criminalidad). Devuelve la reducción o 0.
   */
  onPlayerDied(socketId) {
    const hit = this.lastGuardHit.get(socketId);
    this.lastGuardHit.delete(socketId);
    const player = this.connectedPlayers.get(socketId);
    if (!hit || !player || this.now() - hit.at > JUSTICE_WINDOW_MS) return 0;
    const old = player.criminalStatus || 0;
    if (old <= 0) return 0;
    const reduction = Math.max(1, Math.floor(old / 10));
    player.criminalStatus = Math.max(0, old - reduction);
    this.io.to(socketId).emit('guard_justice', {
      reduction, oldStatus: old, criminalStatus: player.criminalStatus, guardName: hit.guardName
    });
    if (this.onJustice) {
      Promise.resolve(this.onJustice(player, player.criminalStatus)).catch(() => {});
    }
    return reduction;
  }

  clearPlayer(socketId) {
    this.lastGuardHit.delete(socketId);
    for (const g of this.guards.values()) {
      if (g.targetId === socketId) g.targetId = null;
    }
  }
}

export { GuardSystem, GUARD_RANGE, GUARD_DAMAGE, GUARD_MOVE_MS, GUARD_ATTACK_MS };
