/**
 * Bots del multijugador gestionados por el servidor.
 *
 * Cada bot se comporta ante los clientes como un jugador más: aparece en `onlinePlayers`/`playersInMap`
 * con `socketId = "bot:<id>"` e `isBot: true`, y sus cambios se emiten con los mismos eventos que los
 * jugadores (`player_joined`, `player_moved`, `player_left`, `player_state_changed`). Así web y Godot
 * los pintan sin cambios. El admin los crea, edita, resucita, mueve de mapa o retira.
 *
 * Dependencias inyectables (para tests): `io` (socket.io), `store` (persistencia) y `mapManager`.
 */

import Character from '../models/Character.js';

export const BOT_PREFIX = 'bot:';
// Atributos con los que empieza un personaje (mismos valores por defecto que models/Character.js)
const BASE_ATTRIBUTES = { strength: 18, dexterity: 18, intelligence: 18, constitution: 18, charisma: 18, mana: 50, maxMana: 50, stamina: 100, maxStamina: 100, minDamage: 1, maxDamage: 3 };
const CHARACTER_METHODS = Character.schema.methods;
export const EQUIPMENT_SLOTS = ['weapon', 'shield', 'helmet', 'armor', 'ring', 'amulet'];
const RACES = ['human', 'dwarf', 'creature', 'triton', 'gallotia', 'elf', 'orc', 'drago'];
const RACE_NUM = { human: 1, dwarf: 2, creature: 3, triton: 4, gallotia: 5, elf: 6, orc: 7, drago: 8 };
const BEHAVIORS = ['wander', 'idle'];
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const HEADING = { '0,-1': 1, '1,0': 2, '0,1': 3, '-1,0': 4 };

export const isBotSocketId = (sid) => typeof sid === 'string' && sid.startsWith(BOT_PREFIX);

const intIn = (v, min, max) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
};

/**
 * Valida y normaliza un parche del admin. Devuelve { patch } o { error }.
 * Solo acepta los campos editables; ignora el resto.
 */
export function sanitizeBotPatch(input = {}, current = null) {
  const patch = {};
  if ('name' in input) {
    const name = String(input.name ?? '').trim().slice(0, 24);
    if (!name) return { error: 'El nombre no puede estar vacío' };
    patch.name = name;
  }
  if ('class' in input && input.class) patch.class = String(input.class).slice(0, 20);
  if ('faction' in input && input.faction) patch.faction = String(input.faction).slice(0, 20);
  if ('race' in input) {
    if (!RACES.includes(input.race)) return { error: 'Raza no válida' };
    patch.race = input.race;
  }
  if ('behavior' in input) {
    if (!BEHAVIORS.includes(input.behavior)) return { error: 'Comportamiento no válido' };
    patch.behavior = input.behavior;
  }
  if ('level' in input) {
    const lvl = intIn(input.level, 1, 100);
    if (lvl === null) return { error: 'Nivel no válido' };
    patch.level = lvl;
  }
  if ('maxHp' in input) {
    const m = intIn(input.maxHp, 1, 100000);
    if (m === null) return { error: 'Vida máxima no válida' };
    patch.maxHp = m;
  }
  const maxHp = patch.maxHp ?? current?.maxHp ?? 100;
  if ('hp' in input) {
    const hp = intIn(input.hp, 0, maxHp);
    if (hp === null) return { error: 'Vida no válida' };
    patch.hp = hp;
  } else if (current && current.hp > maxHp) {
    patch.hp = maxHp;
  }
  if ('hp' in patch) patch.isAlive = patch.hp > 0;
  if (input.equipment && typeof input.equipment === 'object') {
    const eq = { ...(current?.equipment || {}) };
    for (const slot of EQUIPMENT_SLOTS) {
      if (slot in input.equipment) {
        const v = input.equipment[slot];
        eq[slot] = v === null || v === '' ? null : String(v).slice(0, 40);
      }
    }
    patch.equipment = eq;
  }
  if ('active' in input) patch.active = !!input.active;
  if ('ai' in input) patch.ai = !!input.ai;
  if ('personality' in input) patch.personality = String(input.personality ?? '').slice(0, 300);
  if ('gold' in input) {
    const g = intIn(input.gold, 0, 1e9);
    if (g === null) return { error: 'Oro no válido' };
    patch.gold = g;
  }
  if ('inventory' in input) {
    if (!Array.isArray(input.inventory)) return { error: 'Inventario no válido' };
    const inv = [];
    for (const it of input.inventory.slice(0, 30)) {
      const quantity = intIn(it?.quantity ?? 1, 1, 1e6);
      if (typeof it?.itemId !== 'string' || !it.itemId || quantity === null) continue;
      const st = inv.find(i => i.itemId === it.itemId);
      if (st) st.quantity += quantity; else inv.push({ slot: inv.length + 1, itemId: it.itemId.slice(0, 64), quantity });
    }
    patch.inventory = inv;
  }
  return { patch };
}

export class BotManager {
  constructor({ io = null, store = null, mapManager = null, rng = Math.random, now = () => Date.now() } = {}) {
    this.now = now;
    this.io = io;
    this.store = store;
    this.mapManager = mapManager;
    this.rng = rng;
    this.bots = new Map(); // id -> bot (objeto plano)
    this.timer = null;
  }

  async load() {
    if (!this.store) return 0;
    const docs = await this.store.find();
    this.bots.clear();
    for (const d of docs) this.bots.set(String(d._id ?? d.id), this._normalize(d));
    return this.bots.size;
  }

  _normalize(d) {
    const raw = typeof d.toObject === 'function' ? d.toObject() : d;
    const eq = {};
    for (const s of EQUIPMENT_SLOTS) eq[s] = raw.equipment?.[s] ?? null;
    return {
      id: String(raw._id ?? raw.id),
      name: raw.name,
      class: raw.class || 'guerrero',
      race: RACES.includes(raw.race) ? raw.race : 'human',
      faction: raw.faction || 'ciudadano',
      level: raw.level ?? 1,
      hp: raw.hp ?? raw.maxHp ?? 100,
      maxHp: raw.maxHp ?? 100,
      equipment: eq,
      appearance: raw.appearance || { body: 1, head: 1, heading: 3, race: RACE_NUM[raw.race] || 1 },
      map: raw.map || 'newbie_city',
      x: raw.x ?? 50,
      y: raw.y ?? 50,
      isAlive: raw.isAlive !== false && (raw.hp ?? 1) > 0,
      active: raw.active !== false,
      behavior: BEHAVIORS.includes(raw.behavior) ? raw.behavior : 'wander',
      ai: raw.ai !== false,
      personality: raw.personality || '',
      gold: raw.gold ?? 0,
      inventory: Array.isArray(raw.inventory) ? raw.inventory.map((i, n) => ({ slot: i.slot ?? n + 1, itemId: i.itemId, quantity: i.quantity })) : [],
      experience: raw.experience ?? 0,
      skillPoints: raw.skillPoints ?? null,
      restExp: raw.restExp ?? 0,
      attributes: { ...BASE_ATTRIBUTES, ...(raw.attributes || {}) },
      criminalStatus: raw.criminalStatus ?? 0
    };
  }

  socketId(bot) { return BOT_PREFIX + bot.id; }

  list() { return [...this.bots.values()].map(b => this.toAdmin(b)); }

  get(id) {
    const key = isBotSocketId(id) ? id.slice(BOT_PREFIX.length) : String(id);
    return this.bots.get(key) || null;
  }

  toAdmin(bot) { return { ...bot, socketId: this.socketId(bot), equipment: { ...bot.equipment } }; }

  /** Representación de jugador (mismo formato que getPlayersInMap del servidor) */
  toPlayer(bot) {
    const ghost = !bot.isAlive;
    return {
      socketId: this.socketId(bot),
      username: bot.name,
      position: { x: bot.x, y: bot.y, map: bot.map },
      class: bot.class,
      level: bot.level,
      appearance: { ...bot.appearance, race: RACE_NUM[bot.race] || 1 },
      equipment: { ...bot.equipment },
      race: bot.race,
      hp: bot.hp,
      maxHp: bot.maxHp,
      isAlive: !ghost,
      isGhost: ghost,
      faction: bot.faction,
      criminalStatus: bot.criminalStatus || 0,
      work: null,
      isBot: true
    };
  }

  playersInMap(map) {
    const out = [];
    for (const b of this.bots.values()) if (b.active && b.map === map) out.push(this.toPlayer(b));
    return out;
  }

  _emit(room, event, data) { if (this.io) this.io.to(room).emit(event, data); }
  _announceJoin(bot) { if (bot.active) this._emit(bot.map, 'player_joined', this.toPlayer(bot)); }
  _announceLeave(bot, map = bot.map) { this._emit(map, 'player_left', { socketId: this.socketId(bot) }); }
  _announceState(bot, reason) {
    if (!bot.active) return;
    this._emit(bot.map, 'player_state_changed', {
      socketId: this.socketId(bot), username: bot.name, isGhost: !bot.isAlive, isAlive: bot.isAlive,
      hp: bot.hp, maxHp: bot.maxHp, reason
    });
  }

  async _persist(bot) {
    if (!this.store) return;
    const { id, lastAttacker, ...doc } = bot;
    await this.store.update(id, doc);
  }

  _validPosition(map, x, y) {
    if (!this.mapManager) return true;
    if (this.mapManager.maps && !this.mapManager.maps.has(map)) return false;
    return this.mapManager.isWalkable(map, x, y);
  }

  _spawnPoint(map) {
    if (!this.mapManager?.findRandomWalkablePosition) return null;
    return this.mapManager.findRandomWalkablePosition(map);
  }

  async create(input = {}) {
    const { patch, error } = sanitizeBotPatch({ name: input.name ?? `Bot ${this.bots.size + 1}`, ...input });
    if (error) return { error };
    const map = String(input.map || 'newbie_city');
    if (this.mapManager?.maps && !this.mapManager.maps.has(map)) return { error: `Mapa desconocido: ${map}` };
    let x = intIn(input.x, 0, 10000), y = intIn(input.y, 0, 10000);
    if (x === null || y === null || !this._validPosition(map, x, y)) {
      const p = this._spawnPoint(map);
      if (p) ({ x, y } = p); else if (x === null || y === null) { x = 50; y = 50; }
    }
    const maxHp = patch.maxHp ?? 100;
    const data = {
      class: 'guerrero', race: 'human', faction: 'ciudadano', level: 1, behavior: 'wander', active: true,
      ...patch, maxHp, hp: patch.hp ?? maxHp, map, x, y
    };
    data.isAlive = data.hp > 0;
    const saved = this.store ? await this.store.create(data) : { ...data, _id: `local${Date.now()}${Math.floor(this.rng() * 1e6)}` };
    const bot = this._normalize(saved);
    this.bots.set(bot.id, bot);
    this._announceJoin(bot);
    return { bot: this.toAdmin(bot) };
  }

  async update(id, input = {}) {
    const bot = this.get(id);
    if (!bot) return { error: 'Bot no encontrado', status: 404 };
    const { patch, error } = sanitizeBotPatch(input, bot);
    if (error) return { error };
    const wasActive = bot.active;
    const wasAlive = bot.isAlive;
    Object.assign(bot, patch);
    if (wasActive && !bot.active) this._announceLeave(bot);
    else if (bot.active) {
      // Apariencia/equipo/nivel: se refresca la entidad en los clientes (salida + entrada)
      if (wasActive) this._announceLeave(bot);
      this._announceJoin(bot);
      if (wasAlive !== bot.isAlive) this._announceState(bot, bot.isAlive ? 'resurrect' : 'death');
    }
    await this._persist(bot);
    return { bot: this.toAdmin(bot) };
  }

  async remove(id) {
    const bot = this.get(id);
    if (!bot) return { error: 'Bot no encontrado', status: 404 };
    if (bot.active) this._announceLeave(bot);
    this.bots.delete(bot.id);
    if (this.store) await this.store.remove(bot.id);
    return { ok: true };
  }

  async resurrect(id) {
    const bot = this.get(id);
    if (!bot) return { error: 'Bot no encontrado', status: 404 };
    bot.hp = bot.maxHp;
    bot.isAlive = true;
    this._announceState(bot, 'resurrect');
    await this._persist(bot);
    return { bot: this.toAdmin(bot) };
  }

  /** Carga el bot en un mapa concreto (y posición opcional; si no es válida, busca una caminable) */
  async teleport(id, map, x, y) {
    const bot = this.get(id);
    if (!bot) return { error: 'Bot no encontrado', status: 404 };
    map = String(map || bot.map);
    if (this.mapManager?.maps && !this.mapManager.maps.has(map)) return { error: `Mapa desconocido: ${map}` };
    let nx = intIn(x, 0, 10000), ny = intIn(y, 0, 10000);
    if (nx === null || ny === null || !this._validPosition(map, nx, ny)) {
      const p = this._spawnPoint(map);
      if (p) { nx = p.x; ny = p.y; } else if (nx === null || ny === null) return { error: 'No hay posición libre en ese mapa' };
    }
    if (bot.active) this._announceLeave(bot);
    bot.map = map; bot.x = nx; bot.y = ny; bot.active = true;
    this._announceJoin(bot);
    await this._persist(bot);
    return { bot: this.toAdmin(bot) };
  }

  /**
   * Vista de jugador para los sistemas compartidos (grupos, comercio): mismos campos que
   * connectedPlayers (username, map, position, hp...), calculados en cada lectura.
   */
  playerView(id) {
    const bot = this.get(id);
    if (!bot || !bot.active) return null;
    return {
      socketId: this.socketId(bot), username: bot.name, map: bot.map, position: { x: bot.x, y: bot.y },
      hp: bot.isAlive ? bot.hp : 0, maxHp: bot.maxHp, level: bot.level, class: bot.class, faction: bot.faction,
      equipment: { ...bot.equipment }, isGhost: !bot.isAlive, isAlive: bot.isAlive, isBot: true, characterId: null,
      criminalStatus: bot.criminalStatus || 0
    };
  }

  /**
   * Personaje «tipo Character» para applyTrade (TradeSystem.js): inventario y oro del bot.
   * Lo equipado no está en el inventario del bot, así que no bloquea nada. save() lo guarda.
   */
  tradeCharacter(id) {
    const bot = this.get(id);
    if (!bot) return null;
    const me = this;
    return {
      name: bot.name,
      inventory: bot.inventory.map(i => ({ ...i })),
      stats: { gold: bot.gold || 0, level: bot.level },
      equipment: {},
      async save() {
        bot.inventory = this.inventory.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity }));
        bot.gold = Math.max(0, Math.floor(this.stats.gold || 0));
        await me._persist(bot);
      }
    };
  }

  /**
   * Personaje «tipo Character» del bot para las recompensas de los monstruos (NPCManager.updatePlayerRewards):
   * mismos campos y mismos métodos del modelo (addExperience/levelUp), así la experiencia, el oro y las
   * subidas de nivel siguen las reglas de los jugadores. save() vuelca el resultado en el bot.
   */
  rewardCharacter(id) {
    const bot = this.get(id);
    if (!bot) return null;
    const me = this;
    return {
      name: bot.name,
      class: bot.class,
      equipment: { ...bot.equipment },
      restExp: bot.restExp || 0,
      skillPoints: bot.skillPoints,
      skills: {},
      criminalStatus: bot.criminalStatus || 0,
      stats: { ...BASE_ATTRIBUTES, ...bot.attributes, level: bot.level, experience: bot.experience || 0, gold: bot.gold || 0, hp: bot.hp, maxHp: bot.maxHp },
      getExpForNextLevel: CHARACTER_METHODS.getExpForNextLevel,
      levelUp: CHARACTER_METHODS.levelUp,
      addExperience: CHARACTER_METHODS.addExperience,
      async save() {
        const { level, experience, gold, hp, maxHp, ...attrs } = this.stats;
        const levelChanged = level !== bot.level || maxHp !== bot.maxHp;
        Object.assign(bot, { level, experience, gold: Math.max(0, Math.floor(gold || 0)), maxHp, restExp: this.restExp, skillPoints: this.skillPoints, criminalStatus: this.criminalStatus || 0 });
        for (const k of Object.keys(BASE_ATTRIBUTES)) if (k in attrs) bot.attributes[k] = attrs[k];
        if (bot.isAlive) bot.hp = Math.min(hp, maxHp); // la subida de nivel cura (si sigue vivo)
        // Nivel/vida nuevos: los clientes refrescan la entidad
        if (levelChanged && bot.active) { me._announceLeave(bot); me._announceJoin(bot); }
        await me._persist(bot);
      }
    };
  }

  /** Suma criminalidad al bot (las reglas las decide pvpCriminalityGain, como para los jugadores) */
  addCriminality(id, points) {
    const bot = this.get(id);
    if (!bot || !(points > 0)) return bot?.criminalStatus ?? 0;
    bot.criminalStatus = (bot.criminalStatus || 0) + points;
    this._persist(bot).catch(() => {});
    return bot.criminalStatus;
  }

  /**
   * Cambio de mapa de un bot: con la misma validación que player_move (solo por un borde conectado
   * o un portal cercano; MapManager.validateMapChange). Si la llegada cae en un muro, busca la casilla
   * caminable más cercana (como hacen web y Godot).
   */
  changeMap(bot, map, x, y) {
    if (!bot.active || !bot.isAlive || map === bot.map || !this.mapManager?.validateMapChange) return { ok: false, reason: 'no' };
    const v = this.mapManager.validateMapChange(bot.map, bot.x, bot.y, map, x, y);
    if (!v.valid) return { ok: false, reason: v.reason };
    let land = null;
    for (let r = 0; r <= 3 && !land; r++) {
      for (let dx = -r; dx <= r && !land; dx++) for (let dy = -r; dy <= r && !land; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && this.mapManager.isWalkable(map, x + dx, y + dy)) land = { x: x + dx, y: y + dy };
      }
    }
    if (!land) return { ok: false, reason: 'Llegada bloqueada' };
    const oldMap = bot.map;
    this._announceLeave(bot, oldMap);
    bot.map = map; bot.x = land.x; bot.y = land.y;
    this._announceJoin(bot);
    this._persist(bot).catch(() => {});
    return { ok: true, via: v.via, from: oldMap };
  }

  /** Un paso de un bot (casilla caminable); avisa a los clientes como un player_moved */
  step(bot, dx, dy) {
    if (!bot.active || !bot.isAlive) return false;
    const nx = bot.x + dx, ny = bot.y + dy;
    if (!this.mapManager || !this.mapManager.isWalkable(bot.map, nx, ny)) return false;
    bot.x = nx; bot.y = ny;
    bot.appearance = { ...bot.appearance, heading: HEADING[`${dx},${dy}`] ?? bot.appearance.heading };
    this._emit(bot.map, 'player_moved', { socketId: this.socketId(bot), position: { x: nx, y: ny, map: bot.map }, heading: bot.appearance.heading });
    return true;
  }

  /** Paso aleatorio de «wander» (la mitad de los ticks no se mueve) */
  wanderStep(bot) {
    if (bot.behavior !== 'wander' || this.rng() < 0.5) return false;
    const [dx, dy] = DIRS[Math.floor(this.rng() * DIRS.length)];
    return this.step(bot, dx, dy);
  }

  /** Daño recibido (PvP de un jugador). Devuelve { bot, died } o null si no se puede atacar. */
  applyDamage(id, amount, attackerSid = null) {
    const bot = this.get(id);
    if (!bot || !bot.active || !bot.isAlive) return null;
    if (attackerSid) bot.lastAttacker = { sid: attackerSid, at: this.now() };
    bot.hp = Math.max(0, bot.hp - Math.max(0, Math.floor(amount)));
    const died = bot.hp === 0;
    if (died) {
      bot.isAlive = false;
      this._announceState(bot, 'death');
    }
    this._persist(bot).catch(() => {});
    return { bot, died };
  }

  /** Un paso de IA: los bots vivos con comportamiento «wander» dan un paso aleatorio caminable */
  // (si hay cerebro —BotBrain— él decide; si no, solo deambulan)
  tick() {
    let moved = 0;
    for (const bot of this.bots.values()) {
      if (!bot.active || !bot.isAlive || bot.behavior !== 'wander') continue;
      if (this.wanderStep(bot)) moved++;
    }
    return moved;
  }

  start(intervalMs = 1000) {
    this.stop();
    const run = () => (this.brain ? this.brain.tick() : this.tick());
    this.timer = setInterval(() => { try { Promise.resolve(run()).catch(e => console.error('BotBrain.tick:', e)); } catch (e) { console.error('BotManager.tick:', e); } }, intervalMs);
    this.timer.unref?.();
  }

  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** Guarda la posición de todos (autosave) */
  async saveAll() { for (const b of this.bots.values()) await this._persist(b); }
}

/**
 * Lista de jugadores conectados + bots, con la interfaz de Map que usan PartySystem y TradeSystem
 * (get/has/iteración). Así los bots pasan por las mismas reglas que los jugadores.
 */
export function playersWithBots(connectedPlayers, botManager) {
  return {
    get: (sid) => (isBotSocketId(sid) ? botManager.playerView(sid) : connectedPlayers.get(sid)) || undefined,
    has: (sid) => (isBotSocketId(sid) ? !!botManager.playerView(sid) : connectedPlayers.has(sid)),
    get size() { return connectedPlayers.size + [...botManager.bots.values()].filter(b => b.active).length; },
    *[Symbol.iterator]() {
      yield* connectedPlayers;
      for (const b of botManager.bots.values()) if (b.active) yield [botManager.socketId(b), botManager.playerView(b.id)];
    },
    entries() { return this[Symbol.iterator](); }
  };
}

/** Adaptador de persistencia sobre el modelo mongoose Bot */
export function mongooseBotStore(Model) {
  return {
    find: () => Model.find().lean(),
    create: (doc) => Model.create(doc),
    update: (id, doc) => Model.findByIdAndUpdate(id, doc).exec(),
    remove: (id) => Model.findByIdAndDelete(id).exec()
  };
}

export default BotManager;
