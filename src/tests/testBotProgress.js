/**
 * Bots como jugadores (3 arreglos):
 *  1) Matar monstruos les da experiencia y oro con las mismas funciones que a un jugador
 *     (NPCManager.updatePlayerRewards + PartySystem.shareRewards).
 *  2) Siguen al líder del grupo cuando cambia de mapa (borde/portal validados como player_move).
 *  3) Pegar a un jugador les suma criminalidad con las reglas de player_attack.
 * Ejecutar: node src/tests/testBotProgress.js
 */
import assert from 'assert';
import Character from '../models/Character.js';
import NPCManager from '../systems/NPCManager.js';
import { BotManager, playersWithBots, isBotSocketId } from '../systems/BotManager.js';
import { BotBrain } from '../systems/BotBrain.js';
import { PartySystem } from '../systems/PartySystem.js';
import { pvpCriminalityGain, CRIMINAL_POINTS_PER_ATTACK, CRIMINAL_POINTS_PER_KILL } from '../systems/PlayerDamage.js';
import { PvpEvent } from '../systems/PvpEvent.js';

let clock = 1_000_000;
const now = () => clock;
const events = [];
const io = { to: (room) => ({ emit: (ev, data) => events.push({ room, ev, data }) }) };
const W = 50, H = 50;
const mapManager = {
  maps: new Map([['field', { adjacentMaps: { east: 'forest' } }], ['forest', { adjacentMaps: { west: 'field' } }], ['city', {}]]),
  isWalkable: (m, x, y) => x >= 0 && y >= 0 && x < W && y < H,
  isSafeZone: (m) => m === 'city',
  getMapDimensions: () => ({ width: W, height: H })
};
// Validación real de cambios de mapa (MapManager.validateMapChange sobre estos mapas de prueba)
const { MapManager } = await import('../systems/MapManager.js');
mapManager.validateMapChange = (...a) => MapManager.prototype.validateMapChange.call(mapManager, ...a);

function world() {
  events.length = 0;
  const bm = new BotManager({ io, mapManager, rng: () => 0.9, now });
  const connected = new Map();
  const players = playersWithBots(connected, bm);
  let brain;
  const emit = (sid, ev, data) => (isBotSocketId(sid) ? brain.onEvent(sid, ev, data) : io.to(sid).emit(ev, data));
  const party = new PartySystem({ players, emit });
  const chars = new Map();
  // NPCManager real, conectado como en server.js
  const npcm = new NPCManager(io);
  npcm.getPlayer = (sid) => connected.get(sid) || null;
  npcm.getRewardPlayer = (sid) => players.get(sid) || null;
  npcm.loadCharacter = (sid, p) => (isBotSocketId(sid) ? bm.rewardCharacter(sid) : chars.get(p.characterId));
  npcm.shareRewards = (d) => party.shareRewards(d);
  npcm.damageNPC = async () => ({ success: true, died: false });
  npcm.clearPlayerAsTarget = async () => {};
  brain = new BotBrain({ botManager: bm, partySystem: party, tradeSystem: { request() {}, accept() {}, cancel() {}, decline() {} }, npcManager: npcm, mapManager, connectedPlayers: connected, io, rng: () => 0, now, pvpEvent: new PvpEvent() });
  const addPlayer = (sid, name, x, y, map = 'field', extra = {}) => {
    const cid = `c-${sid}`;
    const ch = new Character({ name, userId: '000000000000000000000001', class: 'guerrero', race: 'human', stats: { level: 1, gold: 0, experience: 0 } });
    ch.save = async function () { return this; };
    chars.set(cid, ch);
    connected.set(sid, { username: name, map, position: { x, y }, hp: 100, maxHp: 100, level: 1, characterId: cid, equipment: {}, class: 'guerrero', isAlive: true, ...extra });
    return ch;
  };
  return { bm, brain, party, connected, chars, npcm, addPlayer };
}
const mk = async (w, input) => w.bm.get((await w.bm.create(input)).bot.id);

// 1) Experiencia y oro al matar monstruos: igual que un jugador de la misma clase y nivel
{
  const w = world();
  const bot = await mk(w, { name: 'Rodrigo', class: 'guerrero', map: 'field', x: 10, y: 10 });
  const ch = w.addPlayer('s1', 'Ana', 30, 30);
  await w.npcm.updatePlayerRewards(`bot:${bot.id}`, 40, 25);
  await w.npcm.updatePlayerRewards('s1', 40, 25);
  assert.strictEqual(bot.experience, ch.stats.experience, 'misma experiencia que el jugador');
  assert.strictEqual(bot.gold, ch.stats.gold, 'mismo oro que el jugador');
  assert.ok(bot.experience > 0 || bot.level > 1);
  assert.strictEqual(bot.gold, 25);
  // Mucha experiencia: sube de nivel como el jugador (vida máxima y atributos)
  await w.npcm.updatePlayerRewards(`bot:${bot.id}`, 5000, 0);
  await w.npcm.updatePlayerRewards('s1', 5000, 0);
  assert.ok(bot.level > 1, 'el bot sube de nivel');
  assert.strictEqual(bot.level, ch.stats.level);
  assert.strictEqual(bot.maxHp, ch.stats.maxHp);
  assert.strictEqual(bot.experience, ch.stats.experience);
  assert.strictEqual(bot.attributes.strength, ch.stats.strength);
  assert.strictEqual(bot.hp, bot.maxHp, 'la subida de nivel cura');

  // Reparto en grupo (mismas reglas de PartySystem.shareRewards): bot que remata + jugador cerca
  const w2 = world();
  const b2 = await mk(w2, { name: 'Lola', map: 'field', x: 10, y: 10 });
  const c2 = w2.addPlayer('p1', 'Pepe', 11, 10);
  const solo = w2.addPlayer('p2', 'Solo', 40, 40);
  const bsid = `bot:${b2.id}`;
  assert.ok(w2.party.invite('p1', 'Lola', now()).ok);
  assert.ok(w2.party.accept(bsid, now()).ok);
  const dist = w2.party.shareRewards([{ playerId: bsid, playerName: 'Lola', experience: 100, gold: 30, wasKiller: true }]);
  assert.strictEqual(dist.length, 2, 'el bot reparte con su compañero');
  for (const r of dist) await w2.npcm.updatePlayerRewards(r.playerId, r.experience, r.gold);
  const share = dist.find(r => r.playerId === 'p1');
  const mine = dist.find(r => r.playerId === bsid);
  assert.strictEqual(mine.experience, share.experience);
  assert.strictEqual(b2.gold, 30, 'el oro es de quien lo gana');
  assert.strictEqual(c2.stats.gold, 0);
  await w2.npcm.updatePlayerRewards('p2', mine.experience, 0);
  assert.strictEqual(b2.experience, solo.stats.experience, 'misma experiencia que un jugador con esa parte');
  assert.strictEqual(b2.experience, c2.stats.experience);
  console.log('✓ experiencia y oro de los monstruos para los bots (solo y en grupo)');
}

// 2) Seguir al líder entre mapas
{
  const w = world();
  const bot = await mk(w, { name: 'Rodrigo', map: 'field', x: 40, y: 20 });
  const bsid = `bot:${bot.id}`;
  w.addPlayer('L', 'Lider', 42, 20);
  assert.ok(w.party.invite('L', 'Rodrigo', now()).ok);
  await w.brain.tick(); // acepta y le sigue
  assert.strictEqual(w.brain.memory(bot).follow, 'L');
  const leader = w.connected.get('L');
  // El líder camina hasta el borde este y cruza al bosque
  for (const x of [44, 46, 48, 49]) { leader.position = { x, y: 20 }; clock += 1000; await w.brain.tick(); }
  assert.ok(mapManager.validateMapChange('field', 49, 20, 'forest', 1, 20).valid, 'el borde este conecta con el bosque');
  leader.map = 'forest'; leader.position = { x: 1, y: 20 };
  let crossed = false;
  for (let i = 0; i < 20 && !crossed; i++) { clock += 1000; await w.brain.tick(); crossed = bot.map === 'forest'; }
  assert.ok(crossed, 'el bot cruza al mapa del líder');
  assert.ok(events.some(e => e.room === 'field' && e.ev === 'player_left' && e.data.socketId === bsid), 'sale del mapa viejo');
  assert.ok(events.some(e => e.room === 'forest' && e.ev === 'player_joined' && e.data.socketId === bsid), 'entra en el nuevo');
  // Y sigue siguiéndole en el mapa nuevo
  leader.position = { x: 10, y: 20 };
  for (let i = 0; i < 15; i++) { clock += 1000; await w.brain.tick(); }
  assert.strictEqual(w.brain.memory(bot).follow, 'L');
  assert.ok(Math.hypot(bot.x - 10, bot.y - 20) <= 2, `sigue al líder en el bosque (${bot.x},${bot.y})`);
  // Sin conexión entre mapas no se teletransporta
  leader.map = 'city'; leader.position = { x: 5, y: 5 };
  for (let i = 0; i < 10; i++) { clock += 1000; await w.brain.tick(); }
  assert.strictEqual(bot.map, 'forest', 'no hay atajos: solo bordes/portales válidos');
  console.log('✓ el bot sigue al líder al cambiar de mapa');
}

// 3) Criminalidad al pegar a un jugador (devolver el golpe), con las reglas de player_attack
{
  assert.strictEqual(pvpCriminalityGain({ defenderCriminalStatus: 0 }), CRIMINAL_POINTS_PER_ATTACK);
  assert.strictEqual(pvpCriminalityGain({ defenderCriminalStatus: 0, died: true }), CRIMINAL_POINTS_PER_ATTACK + CRIMINAL_POINTS_PER_KILL);
  assert.strictEqual(pvpCriminalityGain({ defenderCriminalStatus: 60 }), 0, 'pegar a un criminal no suma');
  assert.strictEqual(pvpCriminalityGain({ defenderCriminalStatus: 0, inEvent: true }), 0, 'evento todos contra todos');

  const w = world();
  const bot = await mk(w, { name: 'Rodrigo', map: 'field', x: 10, y: 10 });
  assert.strictEqual(bot.criminalStatus, 0, 'los bots tienen criminalidad');
  w.addPlayer('a1', 'Agresor', 11, 10, 'field', { hp: 500, maxHp: 500 });
  w.bm.applyDamage(bot.id, 5, 'a1'); // el jugador le pega
  await w.brain.tick(); // devuelve el golpe
  assert.strictEqual(w.connected.get('a1').hp < 500, true, 'devuelve el golpe');
  assert.strictEqual(bot.criminalStatus, CRIMINAL_POINTS_PER_ATTACK, 'suma criminalidad como un jugador');
  assert.strictEqual(w.bm.toPlayer(bot).criminalStatus, CRIMINAL_POINTS_PER_ATTACK, 'los clientes la ven');
  // Contra un criminal no suma
  const w2 = world();
  const b2 = await mk(w2, { name: 'Lola', map: 'field', x: 10, y: 10 });
  w2.addPlayer('k1', 'Malo', 11, 10, 'field', { hp: 500, maxHp: 500, criminalStatus: 80 });
  w2.bm.applyDamage(b2.id, 5, 'k1');
  await w2.brain.tick();
  assert.ok(w2.connected.get('k1').hp < 500);
  assert.strictEqual(b2.criminalStatus, 0);
  // Si lo mata: +10 +20
  const w3 = world();
  const b3 = await mk(w3, { name: 'Pita', map: 'field', x: 10, y: 10 });
  w3.addPlayer('d1', 'Debil', 11, 10, 'field', { hp: 1 });
  w3.bm.applyDamage(b3.id, 5, 'd1');
  await w3.brain.tick();
  assert.strictEqual(b3.criminalStatus, CRIMINAL_POINTS_PER_ATTACK + CRIMINAL_POINTS_PER_KILL);
  console.log('✓ criminalidad de los bots con las reglas de los jugadores');
}

console.log('\n✅ testBotProgress OK');
process.exit(0);
