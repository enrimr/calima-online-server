// Grupos (party) estilo WoW / Argentum: invitar con /party, ver la vida de los
// compañeros y repartir la experiencia entre los miembros cercanos.
// En memoria: quien se desconecta sigue en el grupo como «desconectado» durante
// offlineGraceMs y recupera su sitio al volver a entrar con el mismo personaje.

export const PARTY_CONFIG = {
  maxMembers: 6,
  shareRange: 20,          // casillas: más lejos no recibe experiencia
  bonusPerMember: 0.1,     // +10% de experiencia total por cada compañero extra cercano
  inviteTtlMs: 60000,
  offlineGraceMs: 15 * 60 * 1000 // tiempo que se guarda el hueco de un miembro desconectado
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

  static offlineId(username) { return `offline:${String(username || '').toLowerCase()}`; }
  isOffline(id) { return typeof id === 'string' && id.startsWith('offline:'); }
  nameOf(party, id) { return this.isOffline(id) ? party.offline?.get(id)?.username : this.players.get(id)?.username; }
  onlineMembers(party) { return party.members.filter(m => !this.isOffline(m)); }

  /**
   * Desconexión: el jugador conserva su hueco en el grupo durante offlineGraceMs.
   * Si no queda nadie conectado en el grupo, se disuelve.
   */
  disconnect(sid, now = Date.now()) {
    this.invites.delete(sid);
    const party = this.getParty(sid);
    const p = this.players.get(sid);
    if (!party) return { ok: false };
    if (!p?.username || this.onlineMembers(party).length <= 1) return this.leave(sid, 'se ha desconectado');
    const off = PartySystem.offlineId(p.username);
    if (party.members.includes(off)) return this.leave(sid, 'se ha desconectado');
    party.offline = party.offline || new Map();
    party.offline.set(off, { username: p.username, level: p.level ?? 1, maxHp: p.maxHp ?? 100, map: p.map, until: now + this.cfg.offlineGraceMs });
    party.members[party.members.indexOf(sid)] = off;
    this.memberOf.delete(sid);
    this.memberOf.set(off, party.id);
    if (party.leader === sid) party.leader = this.onlineMembers(party)[0];
    const mins = Math.round(this.cfg.offlineGraceMs / 60000);
    this.broadcast(party, `${p.username} se ha desconectado (guarda su sitio en el grupo ${mins} min)`);
    return { ok: true, kept: true };
  }

  /** Al entrar al juego: si su hueco sigue guardado, vuelve al grupo. */
  reconnect(sid, username, now = Date.now()) {
    const off = PartySystem.offlineId(username);
    const party = this.getParty(off);
    if (!party || this.memberOf.has(sid)) return { ok: false };
    const info = party.offline?.get(off);
    party.offline?.delete(off);
    this.memberOf.delete(off);
    if (!info || now > info.until) { party.members = party.members.filter(m => m !== off); return { ok: false }; }
    party.members[party.members.indexOf(off)] = sid;
    this.memberOf.set(sid, party.id);
    this.broadcast(party, `${this.players.get(sid)?.username || info.username} ha vuelto al grupo`);
    return { ok: true, party };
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
    const name = this.nameOf(party, sid) || 'Un jugador';
    party.members = party.members.filter(m => m !== sid);
    this.memberOf.delete(sid);
    party.offline?.delete(sid);
    if (!this.isOffline(sid)) this.emit(sid, 'party_update', null);
    if (party.members.length <= 1 || this.onlineMembers(party).length === 0) {
      for (const m of party.members) {
        this.memberOf.delete(m);
        if (this.isOffline(m)) continue;
        this.emit(m, 'party_update', null);
        this.emit(m, 'party_message', { message: `${name} ${reason}. El grupo se ha disuelto.` });
      }
      this.parties.delete(party.id);
      return { ok: true, disbanded: true };
    }
    if (party.leader === sid) party.leader = this.onlineMembers(party)[0];
    this.broadcast(party, `${name} ${reason}`);
    return { ok: true };
  }

  kick(leaderSid, targetName) {
    const party = this.getParty(leaderSid);
    if (!party) return { ok: false, reason: 'No estás en ningún grupo' };
    if (party.leader !== leaderSid) return { ok: false, reason: 'Solo el líder puede expulsar' };
    const target = party.members.find(m => (this.nameOf(party, m) || '').toLowerCase() === String(targetName || '').trim().toLowerCase());
    if (!target || target === leaderSid) return { ok: false, reason: 'Ese jugador no está en tu grupo' };
    return this.leave(target, 'ha sido expulsado del grupo');
  }

  /** Estado visible del grupo (vida de los compañeros incluida). */
  snapshot(party) {
    return {
      partyId: party.id,
      leader: party.leader,
      members: party.members.map(sid => {
        if (this.isOffline(sid)) {
          const o = party.offline?.get(sid) || {};
          return { socketId: null, username: o.username, hp: 0, maxHp: o.maxHp ?? 100, level: o.level ?? 1, map: o.map, isGhost: false, online: false };
        }
        const p = this.players.get(sid) || {};
        return {
          online: true,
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
    for (const m of this.onlineMembers(party)) {
      this.emit(m, 'party_update', snap);
      if (message) this.emit(m, 'party_message', { message });
    }
  }

  /** Reenvía el estado solo de los grupos cuya vida/mapa ha cambiado. */
  tick(now = Date.now()) {
    for (const party of [...this.parties.values()]) {
      for (const [off, o] of [...(party.offline || [])]) {
        if (now > o.until) this.leave(off, 'no ha vuelto a tiempo y sale del grupo');
      }
      if (!this.parties.has(party.id)) continue;
      const key = JSON.stringify(this.snapshot(party).members.map(m => [m.online, m.hp, m.maxHp, m.map, m.level]));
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
