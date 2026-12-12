// Grupos (party) estilo WoW / Argentum: invitar con /party, ver la vida de los
// compañeros y repartir la experiencia entre los miembros cercanos.
// Todo en memoria (los grupos se deshacen al desconectarse).

export const PARTY_CONFIG = {
  maxMembers: 6,
  shareRange: 20,          // casillas: más lejos no recibe experiencia
  bonusPerMember: 0.1,     // +10% de experiencia total por cada compañero extra cercano
  inviteTtlMs: 60000
};

export class PartySystem {
  /**
   * @param {object} opts
   * @param {Map} opts.players  socketId -> { username, map, position, hp, maxHp, level, isGhost }
   * @param {(socketId:string, event:string, data:any)=>void} opts.emit
   */
  constructor({ players, emit, config = {} }) {
    this.players = players;
    this.emit = emit;
    this.cfg = { ...PARTY_CONFIG, ...config };
    this.parties = new Map();     // partyId -> { id, leader, members: string[] }
    this.memberOf = new Map();    // socketId -> partyId
    this.invites = new Map();     // targetSocketId -> { from, partyId, at }
    this.nextId = 1;
  }

  getParty(socketId) {
    const id = this.memberOf.get(socketId);
    return id ? this.parties.get(id) : null;
  }

  findByName(name) {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return null;
    for (const [sid, p] of this.players) {
      if ((p.username || '').toLowerCase() === n) return sid;
    }
    return null;
  }

  invite(fromSid, targetName, now = Date.now()) {
    const from = this.players.get(fromSid);
    if (!from) return { ok: false, reason: 'No estás conectado' };
    const targetSid = this.findByName(targetName);
    if (!targetSid) return { ok: false, reason: `No hay ningún jugador conectado llamado "${targetName}"` };
    if (targetSid === fromSid) return { ok: false, reason: 'No puedes invitarte a ti mismo' };
    if (this.memberOf.has(targetSid)) return { ok: false, reason: `${this.players.get(targetSid).username} ya está en un grupo` };
    let party = this.getParty(fromSid);
    if (party && party.leader !== fromSid) return { ok: false, reason: 'Solo el líder puede invitar' };
    if (party && party.members.length >= this.cfg.maxMembers) return { ok: false, reason: `El grupo está lleno (máx. ${this.cfg.maxMembers})` };
    this.invites.set(targetSid, { from: fromSid, at: now });
    this.emit(targetSid, 'party_invite', { fromSocketId: fromSid, fromUsername: from.username });
    return { ok: true, targetSid, targetName: this.players.get(targetSid).username };
  }

  accept(sid, now = Date.now()) {
    const inv = this.invites.get(sid);
    this.invites.delete(sid);
    if (!inv || now - inv.at > this.cfg.inviteTtlMs) return { ok: false, reason: 'No tienes ninguna invitación pendiente' };
    if (this.memberOf.has(sid)) return { ok: false, reason: 'Ya estás en un grupo' };
    if (!this.players.has(inv.from)) return { ok: false, reason: 'Quien te invitó ya no está conectado' };
    let party = this.getParty(inv.from);
    if (party && party.leader !== inv.from) return { ok: false, reason: 'La invitación ya no es válida' };
    if (!party) {
      party = { id: `p${this.nextId++}`, leader: inv.from, members: [inv.from] };
      this.parties.set(party.id, party);
      this.memberOf.set(inv.from, party.id);
    }
    if (party.members.length >= this.cfg.maxMembers) return { ok: false, reason: 'El grupo está lleno' };
    party.members.push(sid);
    this.memberOf.set(sid, party.id);
    this.broadcast(party, `${this.players.get(sid)?.username} se ha unido al grupo`);
    return { ok: true, party };
  }

  decline(sid) {
    const inv = this.invites.get(sid);
    this.invites.delete(sid);
    if (inv) this.emit(inv.from, 'party_message', { message: `${this.players.get(sid)?.username || 'El jugador'} ha rechazado la invitación` });
    return { ok: !!inv };
  }

  leave(sid, reason = 'ha dejado el grupo') {
    this.invites.delete(sid);
    const party = this.getParty(sid);
    if (!party) return { ok: false, reason: 'No estás en ningún grupo' };
    const name = this.players.get(sid)?.username || 'Un jugador';
    party.members = party.members.filter(m => m !== sid);
    this.memberOf.delete(sid);
    this.emit(sid, 'party_update', null);
    if (party.members.length <= 1) {
      for (const m of party.members) {
        this.memberOf.delete(m);
        this.emit(m, 'party_update', null);
        this.emit(m, 'party_message', { message: `${name} ${reason}. El grupo se ha disuelto.` });
      }
      this.parties.delete(party.id);
      return { ok: true, disbanded: true };
    }
    if (party.leader === sid) party.leader = party.members[0];
    this.broadcast(party, `${name} ${reason}`);
    return { ok: true };
  }

  kick(leaderSid, targetName) {
    const party = this.getParty(leaderSid);
    if (!party) return { ok: false, reason: 'No estás en ningún grupo' };
    if (party.leader !== leaderSid) return { ok: false, reason: 'Solo el líder puede expulsar' };
    const target = party.members.find(m => (this.players.get(m)?.username || '').toLowerCase() === String(targetName || '').trim().toLowerCase());
    if (!target || target === leaderSid) return { ok: false, reason: 'Ese jugador no está en tu grupo' };
    return this.leave(target, 'ha sido expulsado del grupo');
  }

  /** Estado visible del grupo (vida de los compañeros incluida). */
  snapshot(party) {
    return {
      partyId: party.id,
      leader: party.leader,
      members: party.members.map(sid => {
        const p = this.players.get(sid) || {};
        return {
          socketId: sid,
          username: p.username,
          hp: p.isGhost ? 0 : (p.hp ?? 0),
          maxHp: p.maxHp ?? 100,
          level: p.level ?? 1,
          map: p.map,
          isGhost: !!p.isGhost
        };
      })
    };
  }

  broadcast(party, message) {
    const snap = this.snapshot(party);
    for (const m of party.members) {
      this.emit(m, 'party_update', snap);
      if (message) this.emit(m, 'party_message', { message });
    }
  }

  /** Reenvía el estado solo de los grupos cuya vida/mapa ha cambiado. */
  tick() {
    for (const party of this.parties.values()) {
      const key = JSON.stringify(this.snapshot(party).members.map(m => [m.hp, m.maxHp, m.map, m.level]));
      if (key !== party._last) {
        party._last = key;
        this.broadcast(party);
      }
    }
  }

  /**
   * Reparte la experiencia de una muerte de NPC entre los miembros del grupo cercanos
   * (mismo mapa, vivos, a menos de shareRange casillas de quien la ganó).
   * El oro y el botín siguen siendo de quien los ganó.
   * @param {Array<{playerId,playerName,experience,gold,wasKiller}>} distribution
   */
  shareRewards(distribution) {
    const out = new Map();
    const add = (sid, exp, gold, wasKiller, playerName) => {
      const r = out.get(sid) || { playerId: sid, playerName, experience: 0, gold: 0, wasKiller: false, partyShare: false };
      r.experience += exp;
      r.gold += gold;
      r.wasKiller = r.wasKiller || wasKiller;
      out.set(sid, r);
      return r;
    };
    for (const r of distribution) {
      const party = this.getParty(r.playerId);
      const earner = this.players.get(r.playerId);
      if (!party || !earner) { add(r.playerId, r.experience, r.gold, r.wasKiller, r.playerName); continue; }
      const near = party.members.filter(sid => {
        const p = this.players.get(sid);
        if (!p || p.isGhost || p.isAlive === false || p.map !== earner.map) return false;
        if (sid === r.playerId) return true;
        const a = p.position, b = earner.position;
        return a && b && Math.hypot(a.x - b.x, a.y - b.y) <= this.cfg.shareRange;
      });
      if (!near.includes(r.playerId)) near.push(r.playerId);
      const total = r.experience * (1 + this.cfg.bonusPerMember * (near.length - 1));
      const each = Math.max(1, Math.floor(total / near.length));
      for (const sid of near) {
        const isEarner = sid === r.playerId;
        const e = add(sid, each, isEarner ? r.gold : 0, isEarner && r.wasKiller, this.players.get(sid)?.username);
        if (near.length > 1) e.partyShare = true;
      }
    }
    return [...out.values()];
  }
}

export default PartySystem;
