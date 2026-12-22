/**
 * Hada de los novatos: acompaña a los jugadores hasta nivel FAIRY_MAX_LEVEL (7) y les ayuda.
 *
 * El servidor decide las ayudas que tocan su estado:
 *  - Curar: si la vida baja de FAIRY_HEAL.threshold, cura un poco (vida en memoria, como la subida de nivel).
 *  - Atacar: pica a los monstruos que pelean con el jugador, a los que él ataca o a los hostiles muy cerca.
 * Recoger objetos lo hace el cliente (los objetos del suelo los recoge el cliente); los montones del
 * servidor (ground_pickup) aceptan FAIRY_PICKUP_RANGE casillas si el jugador tiene hada.
 *
 * Una ayuda por tick como mucho, con enfriamientos y valores bajos para no desequilibrar.
 * Al pasar de nivel 7 el hada se va: hasFairy() mira el nivel actual, así que deja de ayudar sola.
 */

export const FAIRY_MAX_LEVEL = 7;
export const FAIRY_TICK_MS = 1000;
export const FAIRY_PICKUP_RANGE = 3;
export const FAIRY_HEAL = { threshold: 0.35, ratio: 0.2, min: 10, cooldownMs: 30000 };
export const FAIRY_ATTACK = { range: 4, hostileRange: 2, cooldownMs: 5000, lastAttackMs: 10000 };
/** Pausa mínima entre dos ayudas cualesquiera (no cura y ataca a la vez) */
export const FAIRY_ACTION_GAP_MS = 2000;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** ¿Le acompaña el hada? Solo a novatos (nivel ≤ 7) vivos */
export function hasFairy(player) {
  if (!player || player.isGhost || player.isAlive === false) return false;
  const level = Number(player.level) || 1;
  return level <= FAIRY_MAX_LEVEL;
}

/** Daño del hada: poco y fijo según nivel (3-6) */
export function fairyDamage(level) {
  return 3 + Math.floor(Math.max(1, Math.min(FAIRY_MAX_LEVEL, Number(level) || 1)) / 2);
}

/** Vida que cura (o 0 si no hace falta): un 20% de la máxima, mínimo 10, sin pasar del máximo */
export function fairyHealAmount(player) {
  const max = Number(player?.maxHp) || 0, hp = Number(player?.hp) || 0;
  if (max <= 0 || hp <= 0 || hp >= max * FAIRY_HEAL.threshold) return 0;
  return Math.min(max - hp, Math.max(FAIRY_HEAL.min, Math.round(max * FAIRY_HEAL.ratio)));
}

/** Monstruo al que pica: el que pelea con el jugador, el que él atacó hace poco o un hostil pegado a él */
export function chooseFairyTarget(socketId, player, activeNPCs, now = Date.now()) {
  const map = String(player.map ?? player.position?.map ?? '');
  const ok = (n, range) => n && !n.isPet && n.instance?.state?.isAlive && n.instance.state.hp > 0 &&
    String(n.instance.position?.map ?? '') === map && dist(n.instance.position, player.position) <= range;
  let best = null, bestD = Infinity;
  const consider = (id, n) => {
    const d = dist(n.instance.position, player.position);
    if (d < bestD) { bestD = d; best = id; }
  };
  for (const [id, n] of activeNPCs) {
    const t = n.instance?.target || {};
    if (t.type === 'player' && t.id === socketId && ok(n, FAIRY_ATTACK.range)) consider(id, n);
  }
  if (best) return best;
  const last = player.lastAttackedNpc;
  if (last && now - last.at < FAIRY_ATTACK.lastAttackMs && ok(activeNPCs.get(last.instanceId), FAIRY_ATTACK.range)) return last.instanceId;
  for (const [id, n] of activeNPCs) {
    if (n.npcType?.behavior?.hostile === true && ok(n, FAIRY_ATTACK.hostileRange)) consider(id, n);
  }
  return best;
}

export class FairySystem {
  constructor({ io, npcManager, connectedPlayers, now = () => Date.now() }) {
    this.io = io;
    this.npcManager = npcManager;
    this.players = connectedPlayers;
    this.now = now;
    this.state = new Map(); // socketId -> { lastAction, lastHeal, lastAttack }
  }

  stateOf(socketId) {
    let s = this.state.get(socketId);
    if (!s) this.state.set(socketId, s = { lastAction: 0, lastHeal: 0, lastAttack: 0 });
    return s;
  }

  forget(socketId) { this.state.delete(socketId); }

  async tick() {
    for (const id of this.state.keys()) if (!this.players.has(id)) this.state.delete(id);
    for (const [socketId, player] of this.players) {
      if (!hasFairy(player)) { this.forget(socketId); continue; }
      try { await this.help(socketId, player); } catch (err) { console.error('Error en hada:', err.message); }
    }
  }

  /** Una ayuda como mucho: curar primero (si hace falta) y si no, atacar */
  async help(socketId, player) {
    const now = this.now(), s = this.stateOf(socketId);
    if (now - s.lastAction < FAIRY_ACTION_GAP_MS) return null;

    const heal = now - s.lastHeal >= FAIRY_HEAL.cooldownMs ? fairyHealAmount(player) : 0;
    if (heal > 0) {
      player.hp = Math.min(player.maxHp, player.hp + heal);
      s.lastHeal = s.lastAction = now;
      const out = { type: 'heal', amount: heal, hp: player.hp, maxHp: player.maxHp };
      this.io.to(socketId).emit('fairy_action', out);
      return out;
    }

    if (now - s.lastAttack < FAIRY_ATTACK.cooldownMs) return null;
    const targetId = chooseFairyTarget(socketId, player, this.npcManager.activeNPCs, now);
    if (!targetId) return null;
    const target = this.npcManager.activeNPCs.get(targetId);
    const damage = fairyDamage(player.level);
    s.lastAttack = s.lastAction = now;
    const out = { type: 'attack', instanceId: targetId, npcName: target.npcType?.name, damage };
    this.io.to(socketId).emit('fairy_action', out);
    await this.npcManager.damageNPC(targetId, socketId, `Hada de ${player.username || 'novato'}`, damage);
    return out;
  }
}
