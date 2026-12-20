/**
 * Estados alterados gestionados por el servidor (parálisis y veneno).
 *
 * Eventos al cliente:
 *  - npc_status_changed    {instanceId, effect: 'paralyzed'|'poisoned', active, duration?}  (a la sala del mapa)
 *  - player_status_changed {effect: 'poisoned', active, source?}                           (al jugador)
 *  - player_poison_tick    {damage, hp}                                                     (al jugador)
 *  - player_status_broadcast {socketId, effect: 'poisoned', active}                         (a la sala del mapa del jugador)
 * Eventos del cliente (registrados en server.js):
 *  - cast_status_spell {instanceId, spellId: 'PARALYZE'|'POISON'}
 *  - cure_status       {effect: 'poisoned'}   (Antídoto / Poción Verde)
 */

// Valores de js/systems/SpellTypes.js del front web
const STATUS_SPELLS = {
  PARALYZE: { effect: 'paralyzed', duration: 5000, range: 6 },
  POISON: { effect: 'poisoned', min: 3, max: 5, ticks: 5, interval: 2000, range: 6 }
};

const PLAYER_POISON = { chance: 0.25, ticks: 5, interval: 2000 };

class StatusEffects {
  /**
   * @param {object} deps
   * @param {object} deps.io               servidor socket.io
   * @param {object} deps.npcManager       NPCManager (activeNPCs, damageNPC)
   * @param {Map}    deps.connectedPlayers socketId -> jugador
   */
  constructor({ io, npcManager, connectedPlayers, now = () => Date.now() }) {
    this.io = io;
    this.npcManager = npcManager;
    this.connectedPlayers = connectedPlayers;
    this.now = now;
    this.npcPoison = new Map();    // instanceId -> timer
    this.playerPoison = new Map(); // socketId -> {timer, ticksLeft, damage}
  }

  // ==================== NPCs ====================

  isNPCParalyzed(instanceId) {
    const npcData = this.npcManager.activeNPCs.get(instanceId);
    return !!(npcData && npcData.paralyzedUntil && npcData.paralyzedUntil > this.now());
  }

  /** Aplica un hechizo de estado lanzado por un jugador sobre un NPC */
  async castOnNPC(socketId, instanceId, spellId) {
    const spell = STATUS_SPELLS[spellId];
    if (!spell) return { success: false, reason: 'Hechizo desconocido' };
    const npcData = this.npcManager.activeNPCs.get(instanceId);
    if (!npcData || !npcData.instance.state.isAlive) {
      return { success: false, reason: 'NPC no encontrado' };
    }
    const caster = this.connectedPlayers.get(socketId);
    if (!caster || caster.hp <= 0 || caster.isGhost) {
      return { success: false, reason: 'No puedes lanzar hechizos estando muerto' };
    }
    const pos = npcData.instance.position;
    if (caster.position && pos) {
      const dist = Math.abs(caster.position.x - pos.x) + Math.abs(caster.position.y - pos.y);
      if (dist > spell.range + 1) return { success: false, reason: 'Fuera de alcance' };
    }
    if (spell.effect === 'paralyzed') {
      this.paralyzeNPC(instanceId, spell.duration);
    } else {
      this.poisonNPC(instanceId, socketId, caster.username, spell);
    }
    return { success: true, effect: spell.effect };
  }

  paralyzeNPC(instanceId, duration) {
    const npcData = this.npcManager.activeNPCs.get(instanceId);
    if (!npcData) return;
    npcData.paralyzedUntil = this.now() + duration;
    this._emitNPC(npcData, { instanceId, effect: 'paralyzed', active: true, duration });
    setTimeout(() => {
      if (npcData.paralyzedUntil && npcData.paralyzedUntil <= this.now()) {
        npcData.paralyzedUntil = 0;
        this._emitNPC(npcData, { instanceId, effect: 'paralyzed', active: false });
      }
    }, duration + 10);
  }

  poisonNPC(instanceId, attackerSocketId, attackerName, spell) {
    const npcData = this.npcManager.activeNPCs.get(instanceId);
    if (!npcData) return;
    if (this.npcPoison.has(instanceId)) clearInterval(this.npcPoison.get(instanceId));
    this._emitNPC(npcData, { instanceId, effect: 'poisoned', active: true });
    let left = spell.ticks;
    const timer = setInterval(async () => {
      left--;
      const dmg = spell.min + Math.floor(Math.random() * (spell.max - spell.min + 1));
      let res = { success: false };
      try {
        res = await this.npcManager.damageNPC(instanceId, attackerSocketId, attackerName, dmg);
      } catch (err) {
        console.error('Error aplicando veneno a NPC:', err.message);
      }
      if (left <= 0 || !res.success || res.died) {
        clearInterval(timer);
        this.npcPoison.delete(instanceId);
        this._emitNPC(npcData, { instanceId, effect: 'poisoned', active: false });
      }
    }, spell.interval);
    this.npcPoison.set(instanceId, timer);
  }

  _emitNPC(npcData, payload) {
    const map = npcData.instance && npcData.instance.position && npcData.instance.position.map;
    if (map) this.io.to(map).emit('npc_status_changed', payload);
  }

  // ==================== JUGADORES ====================

  isPlayerPoisoned(socketId) {
    return this.playerPoison.has(socketId);
  }

  /** Tras un golpe de NPC: si el tipo puede envenenar, probabilidad de envenenar al jugador */
  maybePoisonFromNPC(socketId, npcType, rnd = Math.random()) {
    const ab = npcType && npcType.abilities;
    if (!ab || !ab.canPoison || rnd >= PLAYER_POISON.chance) return false;
    this.poisonPlayer(socketId, ab.poisonDamage || 5, npcType.name || 'NPC');
    return true;
  }

  poisonPlayer(socketId, damage, source) {
    const prev = this.playerPoison.get(socketId);
    if (prev) clearInterval(prev.timer);
    const state = { damage, ticksLeft: PLAYER_POISON.ticks, timer: null };
    state.timer = setInterval(() => this._tickPlayer(socketId), PLAYER_POISON.interval);
    this.playerPoison.set(socketId, state);
    this._setPersisted(socketId, true);
    if (!prev) {
      this.io.to(socketId).emit('player_status_changed', { effect: 'poisoned', active: true, source });
      this._emitPlayerMap(socketId, true);
    }
  }

  _tickPlayer(socketId) {
    const state = this.playerPoison.get(socketId);
    const player = this.connectedPlayers.get(socketId);
    if (!state) return;
    if (!player || player.hp <= 0 || player.isGhost) {
      this.curePlayer(socketId);
      return;
    }
    state.ticksLeft--;
    player.hp = Math.max(0, player.hp - state.damage);
    this.io.to(socketId).emit('player_poison_tick', { damage: state.damage, hp: player.hp });
    if (state.ticksLeft <= 0 || player.hp <= 0) this.curePlayer(socketId);
  }

  curePlayer(socketId, effect = 'poisoned') {
    if (effect !== 'poisoned') return false;
    const state = this.playerPoison.get(socketId);
    if (!state) return false;
    clearInterval(state.timer);
    this.playerPoison.delete(socketId);
    this._setPersisted(socketId, false);
    this.io.to(socketId).emit('player_status_changed', { effect: 'poisoned', active: false });
    this._emitPlayerMap(socketId, false);
    return true;
  }

  /** Avisa a todo el mapa del jugador de que se ha envenenado o curado (para dibujarlo) */
  _emitPlayerMap(socketId, active) {
    const player = this.connectedPlayers.get(socketId);
    const map = player && (player.map || (player.position && player.position.map));
    if (map) this.io.to(map).emit('player_status_broadcast', { socketId, effect: 'poisoned', active: !!active });
  }

  /** Marca state.isPoisoned en el personaje (sin bloquear) */
  _setPersisted(socketId, value) {
    const player = this.connectedPlayers.get(socketId);
    if (!player) return;
    player.isPoisoned = value;
    if (this.onPersist && player.characterId) {
      Promise.resolve(this.onPersist(player.characterId, value)).catch(() => {});
    }
  }

  /** Al desconectar: limpiar timers del jugador */
  clearPlayer(socketId) {
    const state = this.playerPoison.get(socketId);
    if (state) clearInterval(state.timer);
    this.playerPoison.delete(socketId);
  }
}

export { StatusEffects, STATUS_SPELLS, PLAYER_POISON };
