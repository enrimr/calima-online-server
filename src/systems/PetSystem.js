/**
 * Mascotas del Domador.
 *
 * Al domar un animal o bestia, el salvaje desaparece (reaparecerá otro en su punto de
 * aparición) y nace la mascota del jugador: un NPC propio (`pet_<characterId>`) que lo
 * sigue, cambia de mapa con él y ataca a lo que le ataca o a lo que él ataca. La mascota
 * se guarda en el personaje (Character.pet), así que vuelve al conectarse aunque el
 * servidor se reinicie. Una mascota por jugador: domar otra sustituye a la anterior.
 */
import { getMonsterLook } from '../data/onlineSpawns.js';

export const PET_TICK_MS = 600;
export const PET_FOLLOW_DIST = 2;      // se acerca si el dueño está más lejos que esto
export const PET_TELEPORT_DIST = 12;   // más lejos que esto: aparece junto al dueño
export const PET_ASSIST_RANGE = 8;     // casillas alrededor del dueño en las que pelea
export const PET_ATTACK_COOLDOWN = 1500;
export const OWNER_ATTACK_MEMORY = 10000; // ms que recuerda a quién atacó el dueño

const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function petInstanceId(characterId) {
  return `pet_${characterId}`;
}

/** Daño de un golpe de la mascota: el de su especie, mejorado con la skill de Domar */
export function petDamage(stats = {}, taming = 0, rng = Math.random) {
  const min = Math.max(1, Number(stats.minHit) || 1);
  const max = Math.max(min, Number(stats.maxHit) || min);
  const base = min + Math.floor(rng() * (max - min + 1));
  const bonus = 1 + Math.max(0, Math.min(100, Number(taming) || 0)) / 100;
  return Math.max(1, Math.round(base * bonus));
}

/**
 * ¿A quién ataca la mascota? Prioridad: su objetivo actual si sigue siendo válido, el
 * enemigo que está atacando al dueño y el último NPC al que atacó el dueño.
 * @param {object} pet    npcData de la mascota (instance.position, petTarget)
 * @param {object} owner  jugador conectado (socketId, position, map, lastAttackedNpc)
 * @param {Map} npcs      instanceId -> npcData (activeNPCs)
 */
export function pickPetTarget(pet, owner, npcs, now = Date.now()) {
  if (!owner || owner.isGhost || owner.isAlive === false || owner.hp <= 0) return null;
  const ownerPos = { ...owner.position, map: owner.map ?? owner.position?.map };
  const valid = (id) => {
    const d = id && npcs.get(id);
    if (!d || d.pet || !d.instance?.state?.isAlive) return false;
    const pos = d.instance.position;
    if (String(pos.map) !== String(ownerPos.map)) return false;
    return cheb(pos, ownerPos) <= PET_ASSIST_RANGE;
  };
  if (valid(pet.petTarget)) return pet.petTarget;
  let best = null, bestDist = Infinity;
  for (const [id, d] of npcs) {
    if (d.instance?.target?.type !== 'player' || d.instance.target.id !== owner.socketId) continue;
    if (!valid(id)) continue;
    const dist = cheb(d.instance.position, pet.instance.position);
    if (dist < bestDist) { best = id; bestDist = dist; }
  }
  if (best) return best;
  const last = owner.lastAttackedNpc;
  if (last && now - last.at <= OWNER_ATTACK_MEMORY && valid(last.id)) return last.id;
  return null;
}

export class PetSystem {
  constructor({ io, npcManager, connectedPlayers, Character, NPC, rng = Math.random }) {
    this.NPC = NPC;
    this.io = io;
    this.npcs = npcManager;
    this.players = connectedPlayers;
    this.Character = Character;
    this.rng = rng;
    this.timer = null;
  }

  start() {
    if (!this.timer) this.timer = setInterval(() => this.tick().catch(err => console.error('Error en mascotas:', err)), PET_TICK_MS);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  /** npcData de la mascota del jugador conectado, o null */
  petOf(socketId) {
    const owner = this.players.get(socketId);
    return owner ? this.npcs.activeNPCs.get(petInstanceId(owner.characterId)) || null : null;
  }

  isPet(instanceId) {
    return !!this.npcs.activeNPCs.get(instanceId)?.pet;
  }

  payload(instanceId, d) {
    const { instance, npcType } = d;
    return {
      instanceId,
      npcTypeId: npcType.npcTypeId,
      name: npcType.name,
      look: getMonsterLook(npcType),
      position: { ...instance.position },
      appearance: npcType.appearance,
      stats: { hp: instance.state.hp, maxHp: instance.state.maxHp, level: npcType.stats?.level || 1 },
      behavior: npcType.behavior,
      isAlive: true
    };
  }

  /** Casilla libre junto a (x, y): caminable y sin NPCs ni jugadores */
  freeSpotNear(map, x, y, maxRadius = 4) {
    const mm = this.npcs.mapManager;
    for (let r = 1; r <= maxRadius; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          const nx = x + ox, ny = y + oy;
          if (mm && !mm.isWalkable(map, nx, ny)) continue;
          if (this.npcs.isPositionOccupiedByNPC(nx, ny, map) || this.npcs.isPositionOccupiedByPlayer(nx, ny, map)) continue;
          return { x: nx, y: ny };
        }
      }
    }
    return null;
  }

  /**
   * Crea la mascota del jugador junto a él (al conectarse o al domar).
   * @param {object} petInfo {npcTypeId, name} guardado en Character.pet
   */
  async spawnFor(socketId, petInfo, taming = 0) {
    const owner = this.players.get(socketId);
    if (!owner || !petInfo?.npcTypeId) return null;
    const typeDoc = this.NPC ? await this.NPC.findOne({ npcTypeId: petInfo.npcTypeId }).lean() : null;
    if (!typeDoc) return null;
    const instanceId = petInstanceId(owner.characterId);
    this.despawn(instanceId);
    const map = owner.map ?? owner.position.map;
    const spot = this.freeSpotNear(map, owner.position.x, owner.position.y) || { x: owner.position.x, y: owner.position.y };
    const npcType = {
      ...typeDoc,
      name: `${petInfo.name || typeDoc.name} de ${owner.username}`,
      behavior: { ...(typeDoc.behavior || {}), hostile: false, attackable: false, retaliates: false, flies: false,
        movement: 'static', pet: true, petOwnerId: owner.characterId, petOwnerName: owner.username }
    };
    const maxHp = typeDoc.stats?.maxHp || 20;
    const instance = {
      instanceId,
      npcTypeId: typeDoc.npcTypeId,
      position: { x: spot.x, y: spot.y, map, heading: 3 },
      spawnPosition: { x: spot.x, y: spot.y, map },
      state: { isAlive: true, hp: maxHp, maxHp, isMoving: false, isInCombat: false },
      target: { type: 'none', id: null },
      damageDealt: [],
      save: async () => {} // la mascota no vive en NPCInstance: se guarda en el personaje
    };
    const data = { instance, npcType, pet: { ownerSocketId: socketId, ownerCharId: owner.characterId, taming },
      petTarget: null, lastAttack: 0, lastMovement: Date.now() };
    this.npcs.activeNPCs.set(instanceId, data);
    this.io.to(map).emit('npc_spawned', this.payload(instanceId, data));
    return instanceId;
  }

  /** Quita la mascota del mundo (sin animación de muerte) */
  despawn(instanceId) {
    const d = this.npcs.activeNPCs.get(instanceId);
    if (!d?.pet) return false;
    this.npcs.activeNPCs.delete(instanceId);
    this.io.to(d.instance.position.map).emit('npc_despawned', { instanceId, reason: 'pet' });
    return true;
  }

  despawnFor(socketId) {
    const owner = this.players.get(socketId);
    return owner ? this.despawn(petInstanceId(owner.characterId)) : false;
  }

  /** El animal salvaje domado se va con su dueño: desaparece y reaparecerá otro en su sitio */
  async removeWild(instanceId) {
    const d = this.npcs.activeNPCs.get(instanceId);
    if (!d || d.pet) return;
    const { instance, npcType } = d;
    this.npcs.stopNPCTimers(instanceId);
    instance.state.isAlive = false;
    instance.state.isInCombat = false;
    instance.target.type = 'none';
    instance.target.id = null;
    instance.respawnScheduled = true;
    instance.respawnAt = new Date(Date.now() + (npcType.spawnConfig?.respawnTime || 60000));
    await this.npcs.persist(instance).catch(() => {});
    this.io.to(instance.position.map).emit('npc_despawned', { instanceId, reason: 'tamed' });
  }

  /**
   * Domado con éxito: guarda la mascota en el personaje, quita el salvaje y la hace aparecer.
   * @returns {{replaced: string|null}} nombre de la mascota anterior si la había
   */
  async adopt(socketId, wildInstanceId, taming = 0) {
    const owner = this.players.get(socketId);
    const wild = this.npcs.activeNPCs.get(wildInstanceId);
    if (!owner || !wild) return null;
    const prev = this.petOf(socketId);
    const replaced = prev ? prev.npcType.name.replace(new RegExp(` de ${owner.username}$`), '') : null;
    const petInfo = { npcTypeId: wild.npcType.npcTypeId, name: wild.npcType.name, tamedAt: new Date() };
    await this.Character.updateOne({ _id: owner.characterId }, { $set: { pet: petInfo } });
    await this.removeWild(wildInstanceId);
    await this.spawnFor(socketId, petInfo, taming);
    return { replaced };
  }

  /** Libera la mascota: deja de seguirte y se olvida del personaje */
  async release(socketId) {
    const owner = this.players.get(socketId);
    if (!owner) return null;
    const pet = this.petOf(socketId);
    await this.Character.updateOne({ _id: owner.characterId }, { $set: { pet: null } });
    if (!pet) return null;
    const name = pet.npcType.name;
    this.despawn(petInstanceId(owner.characterId));
    return name;
  }

  /** Un paso hacia (gx, gy); si stopAdjacent, para al lado (para atacar a un NPC) */
  step(instanceId, d, gx, gy) {
    const { instance } = d;
    const { x, y, map } = instance.position;
    const mm = this.npcs.mapManager;
    const free = (nx, ny) => !(mm && !mm.isWalkable(map, nx, ny))
      && !this.npcs.isPositionOccupiedByNPC(nx, ny, map, instanceId)
      && !this.npcs.isPositionOccupiedByPlayer(nx, ny, map);
    const dx = gx - x, dy = gy - y;
    const options = [];
    const sx = Math.sign(dx), sy = Math.sign(dy);
    if (Math.abs(dx) >= Math.abs(dy)) { if (sx) options.push([sx, 0]); if (sy) options.push([0, sy]); }
    else { if (sy) options.push([0, sy]); if (sx) options.push([sx, 0]); }
    let next = null;
    // Siguiendo un rodeo calculado antes hacia el mismo destino
    const goalKey = `${map}:${gx},${gy}`;
    if (d.route?.length && d.routeGoal === goalKey && free(d.route[0].x, d.route[0].y)) next = d.route.shift();
    else d.route = null;
    if (!next && options.length && free(x + options[0][0], y + options[0][1])) next = { x: x + options[0][0], y: y + options[0][1] };
    if (!next && this.npcs.findPath) {
      // Rodear obstáculos: camino A* hasta una casilla libre junto al destino
      let best = null;
      for (const [ox, oy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        if (!free(gx + ox, gy + oy) && !(gx + ox === x && gy + oy === y)) continue;
        const path = this.npcs.findPath(map, x, y, gx + ox, gy + oy, instanceId);
        if (path && path.length && (!best || path.length < best.length)) best = path;
      }
      if (best) { next = best.shift(); d.route = best; d.routeGoal = goalKey; }
    }
    if (!next && options[1] && free(x + options[1][0], y + options[1][1])) next = { x: x + options[1][0], y: y + options[1][1] };
    if (!next) return false;
    const heading = next.x > x ? 2 : next.x < x ? 4 : next.y > y ? 3 : 1;
    Object.assign(instance.position, { x: next.x, y: next.y, heading });
    d.lastMovement = Date.now();
    this.io.to(map).emit('npc_moved', { instanceId, position: { x: next.x, y: next.y, map, heading } });
    return true;
  }

  /** Lleva la mascota junto al dueño (teletransporte o cambio de mapa) */
  teleport(instanceId, d, owner) {
    const map = owner.map ?? owner.position.map;
    const spot = this.freeSpotNear(map, owner.position.x, owner.position.y);
    if (!spot) return false;
    const oldMap = d.instance.position.map;
    Object.assign(d.instance.position, { x: spot.x, y: spot.y, map });
    if (String(oldMap) !== String(map)) {
      this.io.to(oldMap).emit('npc_despawned', { instanceId, reason: 'pet' });
      this.io.to(map).emit('npc_spawned', this.payload(instanceId, d));
    } else {
      this.io.to(map).emit('npc_moved', { instanceId, position: { ...d.instance.position } });
    }
    return true;
  }

  async tickPet(instanceId, d, now = Date.now()) {
    const conn = this.players.get(d.pet.ownerSocketId);
    if (!conn || conn.characterId !== d.pet.ownerCharId) { this.despawn(instanceId); return; }
    const owner = { ...conn, socketId: d.pet.ownerSocketId };
    const ownerMap = owner.map ?? owner.position?.map;
    if (String(d.instance.position.map) !== String(ownerMap) || cheb(d.instance.position, owner.position) > PET_TELEPORT_DIST) {
      d.petTarget = null;
      this.teleport(instanceId, d, owner);
      return;
    }
    d.petTarget = pickPetTarget(d, owner, this.npcs.activeNPCs, now);
    if (d.petTarget) {
      const target = this.npcs.activeNPCs.get(d.petTarget);
      const tpos = target.instance.position;
      if (cheb(tpos, d.instance.position) <= 1) {
        if (now - d.lastAttack < PET_ATTACK_COOLDOWN) return;
        d.lastAttack = now;
        const damage = petDamage(d.npcType.stats, d.pet.taming, this.rng);
        const heading = tpos.x > d.instance.position.x ? 2 : tpos.x < d.instance.position.x ? 4 : tpos.y > d.instance.position.y ? 3 : 1;
        d.instance.position.heading = heading;
        this.io.to(ownerMap).emit('pet_attack', { instanceId, targetId: d.petTarget, damage });
        // El daño cuenta como del dueño: la experiencia y el botín son suyos
        const res = await this.npcs.damageNPC(d.petTarget, owner.socketId, d.npcType.name, damage);
        if (res?.died) d.petTarget = null;
      } else {
        this.step(instanceId, d, tpos.x, tpos.y);
      }
      return;
    }
    if (cheb(d.instance.position, owner.position) > PET_FOLLOW_DIST) {
      this.step(instanceId, d, owner.position.x, owner.position.y);
    }
  }

  async tick(now = Date.now()) {
    for (const [instanceId, d] of [...this.npcs.activeNPCs]) {
      if (d.pet) await this.tickPet(instanceId, d, now);
    }
  }
}

export default PetSystem;
