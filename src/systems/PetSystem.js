/**
 * Mascotas del Domador: el animal domado se une al jugador, le sigue y lucha a su lado.
 * Se guarda en Character.pet ({ npcTypeId, name, hp, faintedUntil }), así que sobrevive
 * a reinicios del servidor y no depende del animal salvaje (que reaparece como salvaje).
 * La mascota vive solo en memoria (npcManager.activeNPCs, con isPet) mientras el dueño está conectado.
 */
import { v4 as uuidv4 } from 'uuid';

export const PET_TICK_MS = 1000;
export const PET_FOLLOW_DISTANCE = 2;     // se queda a esta distancia del dueño
export const PET_TELEPORT_DISTANCE = 12;  // más lejos (o en otro mapa): aparece junto al dueño
export const PET_ASSIST_RANGE = 8;        // defiende al dueño de lo que le ataca a esta distancia
export const PET_ATTACK_COOLDOWN = 1500;
export const PET_FAINT_MS = 60000;        // derrotada: vuelve al minuto con la vida llena
export const PET_REGEN_RATIO = 0.03;      // fuera de combate recupera un 3% por segundo

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Objeto mínimo compatible con lo que usa NPCManager de un NPCInstance (sin BD) */
function petInstance(instanceId, npcType, pos, hp) {
  const maxHp = npcType.stats?.maxHp || 30;
  return {
    instanceId,
    npcTypeId: npcType.npcTypeId,
    position: { x: pos.x, y: pos.y, map: pos.map, heading: 3 },
    spawnPosition: { x: pos.x, y: pos.y, map: pos.map },
    state: { isAlive: true, hp: Math.max(1, Math.min(maxHp, Number(hp) || maxHp)), maxHp, isMoving: false, isInCombat: false },
    target: { type: 'none', id: null },
    damageDealt: [],
    save: () => Promise.resolve()
  };
}

/** Elige a quién atacar: su objetivo actual, lo que ataca al dueño (o a ella) o lo último que atacó el dueño */
export function choosePetTarget(petId, pet, owner, activeNPCs, now = Date.now()) {
  const map = owner.map || owner.position?.map;
  const valid = (id, maxFromOwner) => {
    const n = id && activeNPCs.get(id);
    if (!n || n.isPet || !n.instance.state?.isAlive || n.instance.state.hp <= 0) return null;
    if (String(n.instance.position.map) !== String(map)) return null;
    if (dist(n.instance.position, owner.position) > maxFromOwner) return null;
    return n;
  };
  if (pet.instance.target.type === 'npc' && valid(pet.instance.target.id, PET_ASSIST_RANGE + 2)) return pet.instance.target.id;
  let best = null, bestD = Infinity;
  for (const [id, n] of activeNPCs) {
    if (n.isPet || id === petId) continue;
    const t = n.instance.target || {};
    const threat = (t.type === 'player' && t.id === pet.ownerSocketId) || (t.type === 'npc' && t.id === petId);
    if (!threat || !valid(id, PET_ASSIST_RANGE)) continue;
    const d = dist(n.instance.position, pet.instance.position);
    if (d < bestD) { bestD = d; best = id; }
  }
  if (best) return best;
  const last = owner.lastAttackedNpc;
  if (last && now - last.at < 10000 && valid(last.instanceId, PET_ASSIST_RANGE)) return last.instanceId;
  return null;
}

export class PetSystem {
  constructor({ io, npcManager, Character, NPC }) {
    this.io = io;
    this.npcManager = npcManager;
    this.Character = Character;
    this.NPC = NPC;
    this.byOwner = new Map();    // characterId -> instanceId
    this.timers = new Map();     // instanceId -> interval
    this.returnTimers = new Map(); // characterId -> timeout (mascota derrotada)
  }

  getPetId(characterId) { return this.byOwner.get(String(characterId)) || null; }

  /** Datos que ve el cliente para su panel/avisos */
  describe(characterId, saved) {
    const id = this.getPetId(characterId);
    const p = id && this.npcManager.activeNPCs.get(id);
    if (p) return { instanceId: id, npcTypeId: p.npcType.npcTypeId, name: p.npcType.name, hp: p.instance.state.hp, maxHp: p.instance.state.maxHp, fainted: false };
    if (saved?.npcTypeId != null) {
      return { instanceId: null, npcTypeId: saved.npcTypeId, name: saved.name, hp: saved.hp, maxHp: null,
        fainted: !!(saved.faintedUntil && new Date(saved.faintedUntil) > new Date()), faintedUntil: saved.faintedUntil || null };
    }
    return null;
  }

  sendUpdate(socketId, characterId, saved, extra = {}) {
    this.io.to(socketId).emit('pet_update', { pet: this.describe(characterId, saved), ...extra });
  }

  /** Al entrar al juego: saca la mascota guardada (o programa su vuelta si está derrotada) */
  async restore(socketId, player, saved) {
    if (!saved || saved.npcTypeId == null) return null;
    const left = saved.faintedUntil ? new Date(saved.faintedUntil).getTime() - Date.now() : 0;
    if (left > 0) { this.scheduleReturn(player.characterId, left); this.sendUpdate(socketId, player.characterId, saved); return null; }
    const id = await this.summon(socketId, player, saved);
    this.sendUpdate(socketId, player.characterId, saved);
    return id;
  }

  /** Crea la mascota junto al dueño */
  async summon(socketId, player, saved, at = null) {
    const charId = String(player.characterId);
    if (this.byOwner.has(charId)) return this.byOwner.get(charId);
    const npcType = await this.NPC.findOne({ npcTypeId: saved.npcTypeId });
    if (!npcType) return null;
    const map = player.map || player.position?.map;
    const pos = at && String(at.map) === String(map) ? at : this.spotNear(map, player.position);
    const instanceId = `pet_${saved.npcTypeId}_${uuidv4()}`;
    const entry = {
      instance: petInstance(instanceId, npcType, { ...pos, map }, saved.hp),
      npcType, isPet: true, ownerCharId: charId, ownerSocketId: socketId, ownerName: player.username,
      lastMovement: Date.now(), lastAttack: 0
    };
    this.npcManager.activeNPCs.set(instanceId, entry);
    this.byOwner.set(charId, instanceId);
    this.io.to(map).emit('npc_spawned', this.npcManager.npcPayload(instanceId));
    this.timers.set(instanceId, setInterval(() => this.tick(instanceId).catch(err => console.error('Error en mascota:', err.message)), PET_TICK_MS));
    return instanceId;
  }

  spotNear(map, p) {
    const m = this.npcManager;
    for (let r = 1; r <= 3; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = p.x + dx, y = p.y + dy;
        if (m.mapManager && !m.mapManager.isWalkable(map, x, y)) continue;
        if (m.isPositionOccupiedByNPC(x, y, map) || m.isPositionOccupiedByPlayer(x, y, map)) continue;
        return { x, y };
      }
    }
    return { x: p.x, y: p.y };
  }

  /** Quita la mascota del mundo (desconexión, liberar, derrota). Devuelve su vida actual */
  remove(characterId) {
    const charId = String(characterId);
    const id = this.byOwner.get(charId);
    this.byOwner.delete(charId);
    if (!id) return null;
    clearInterval(this.timers.get(id));
    this.timers.delete(id);
    const p = this.npcManager.activeNPCs.get(id);
    if (!p) return null;
    this.npcManager.activeNPCs.delete(id);
    // Los que luchaban contra ella la olvidan
    for (const n of this.npcManager.activeNPCs.values()) {
      if (n.instance.target?.type === 'npc' && n.instance.target.id === id) {
        n.instance.target.type = 'none'; n.instance.target.id = null; n.instance.state.isInCombat = false;
      }
    }
    this.io.to(p.instance.position.map).emit('npc_died', { instanceId: id, npcName: p.npcType.name, position: p.instance.position, despawn: true });
    return p.instance.state.hp;
  }

  /** Desconexión: guarda la vida y la retira */
  async dismiss(characterId) {
    const t = this.returnTimers.get(String(characterId));
    if (t) { clearTimeout(t); this.returnTimers.delete(String(characterId)); }
    const hp = this.remove(characterId);
    if (hp != null) await this.Character.updateOne({ _id: characterId, pet: { $ne: null } }, { $set: { 'pet.hp': hp } }).catch(() => {});
  }

  /** Liberar: la mascota se va para siempre */
  async release(characterId) {
    this.remove(characterId);
    const t = this.returnTimers.get(String(characterId));
    if (t) { clearTimeout(t); this.returnTimers.delete(String(characterId)); }
    await this.Character.updateOne({ _id: characterId }, { $set: { pet: null } });
  }

  /** Recibe daño de un NPC: si llega a 0 queda derrotada y vuelve al minuto */
  async damagePet(instanceId, damage, attackerName) {
    const p = this.npcManager.activeNPCs.get(instanceId);
    if (!p?.isPet) return;
    const st = p.instance.state;
    st.hp = Math.max(0, st.hp - damage);
    p.lastHitAt = Date.now();
    this.onPetCombat?.(p.ownerSocketId, false);    // recibir golpes también entrena Domar
    this.io.to(p.instance.position.map).emit('npc_hp_changed', { instanceId, hp: st.hp, maxHp: st.maxHp, damage, attackerName });
    if (st.hp > 0) return;
    const { ownerCharId, ownerSocketId } = p;
    this.remove(ownerCharId);
    const faintedUntil = new Date(Date.now() + PET_FAINT_MS);
    await this.Character.updateOne({ _id: ownerCharId }, { $set: { 'pet.hp': st.maxHp, 'pet.faintedUntil': faintedUntil } }).catch(() => {});
    this.scheduleReturn(ownerCharId, PET_FAINT_MS);
    this.io.to(ownerSocketId).emit('pet_update', { pet: { instanceId: null, npcTypeId: p.npcType.npcTypeId, name: p.npcType.name, hp: st.maxHp, maxHp: st.maxHp, fainted: true, faintedUntil }, event: 'fainted' });
  }

  scheduleReturn(characterId, ms) {
    const charId = String(characterId);
    clearTimeout(this.returnTimers.get(charId));
    this.returnTimers.set(charId, setTimeout(async () => {
      this.returnTimers.delete(charId);
      const socketId = this.findOwnerSocket(charId);
      if (!socketId) return;
      const ch = await this.Character.findById(charId).select('pet').lean();
      if (!ch?.pet) return;
      const saved = { ...ch.pet, faintedUntil: null };
      await this.Character.updateOne({ _id: charId }, { $set: { 'pet.faintedUntil': null } }).catch(() => {});
      const player = this.npcManager.getPlayer(socketId);
      if (!player) return;
      await this.summon(socketId, player, saved);
      this.sendUpdate(socketId, charId, saved, { event: 'returned' });
    }, Math.max(0, ms)));
  }

  findOwnerSocket(charId) {
    return this.findSocket ? this.findSocket(charId) : null;
  }

  /** Un paso de la mascota: seguir al dueño, defenderle y atacar lo que él ataca */
  async tick(instanceId) {
    const p = this.npcManager.activeNPCs.get(instanceId);
    if (!p?.isPet) { clearInterval(this.timers.get(instanceId)); this.timers.delete(instanceId); return; }
    const owner = this.npcManager.getPlayer(p.ownerSocketId);
    if (!owner) { await this.dismiss(p.ownerCharId); return; }
    const inst = p.instance;
    const ownerMap = owner.map || owner.position?.map;
    p.ownerName = owner.username;

    // Otro mapa o muy lejos: aparece junto al dueño
    if (String(inst.position.map) !== String(ownerMap) || dist(inst.position, owner.position) > PET_TELEPORT_DISTANCE) {
      const old = inst.position.map;
      const spot = this.spotNear(ownerMap, owner.position);
      inst.target.type = 'none'; inst.target.id = null;
      this.io.to(old).emit('npc_died', { instanceId, npcName: p.npcType.name, position: inst.position, despawn: true });
      inst.position = { x: spot.x, y: spot.y, map: ownerMap, heading: 3 };
      this.io.to(ownerMap).emit('npc_spawned', this.npcManager.npcPayload(instanceId));
      return;
    }
    if (this.npcManager.isParalyzed(p)) return;

    const targetId = owner.isGhost || owner.hp <= 0 ? null : choosePetTarget(instanceId, p, owner, this.npcManager.activeNPCs);
    if (targetId) {
      inst.target.type = 'npc'; inst.target.id = targetId; inst.state.isInCombat = true;
      const t = this.npcManager.activeNPCs.get(targetId);
      if (dist(inst.position, t.instance.position) > (p.npcType.behavior?.attackRange || 1) + 0.5) {
        await this.npcManager.chaseTarget(instanceId, t.instance);
        return;
      }
      const now = Date.now();
      if (now - p.lastAttack < PET_ATTACK_COOLDOWN) return;
      p.lastAttack = now;
      const min = p.npcType.stats?.minHit || 1, max = Math.max(min, p.npcType.stats?.maxHit || 3);
      const damage = min + Math.floor(Math.random() * (max - min + 1));
      this.io.to(ownerMap).emit('npc_combat_action', { instanceId, npcName: p.npcType.name, targetInstanceId: targetId, damage, isPet: true });
      this.onPetCombat?.(p.ownerSocketId, true);   // entrena Domar del dueño
      await this.npcManager.damageNPC(targetId, p.ownerSocketId, `${p.npcType.name} de ${p.ownerName}`, damage, { petId: instanceId });
      return;
    }

    inst.target.type = 'none'; inst.target.id = null; inst.state.isInCombat = false;
    // Fuera de combate se cura poco a poco
    if (inst.state.hp < inst.state.maxHp && (!p.lastHitAt || Date.now() - p.lastHitAt > 5000)) {
      inst.state.hp = Math.min(inst.state.maxHp, inst.state.hp + Math.max(1, Math.round(inst.state.maxHp * PET_REGEN_RATIO)));
      this.io.to(ownerMap).emit('npc_hp_changed', { instanceId, hp: inst.state.hp, maxHp: inst.state.maxHp, damage: 0 });
    }
    if (dist(inst.position, owner.position) > PET_FOLLOW_DISTANCE) {
      await this.npcManager.chaseTarget(instanceId, owner);
    }
  }
}
