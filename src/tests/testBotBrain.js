/**
 * IA de los bots (systems/BotBrain.js): leen el chat y responden, comercian con TradeSystem,
 * se unen a grupos (y siguen/ayudan al líder), atacan con las reglas de combate, y funcionan
 * sin modelo de lenguaje (respaldo) o con uno (simulado) que falla o responde.
 * Ejecutar: node src/tests/testBotBrain.js
 */
import assert from 'assert';
import { BotManager, playersWithBots, isBotSocketId } from '../systems/BotManager.js';
import { BotBrain, ruleIntent, offerValue } from '../systems/BotBrain.js';
import { PartySystem } from '../systems/PartySystem.js';
import { TradeSystem, applyTrade } from '../systems/TradeSystem.js';
import { createLlmClient, llmConfigFromEnv, parseJsonReply } from '../systems/LlmClient.js';

let clock = 1_000_000;
const now = () => clock;
const events = [];
const io = { to: (room) => ({ emit: (ev, data) => events.push({ room, ev, data }) }) };
const sent = (room, ev) => events.filter(e => e.room === room && e.ev === ev);
const mapManager = { maps: new Map([['field', {}], ['city', {}]]), isWalkable: (m, x, y) => x >= 0 && y >= 0 && x < 50 && y < 50, isSafeZone: (m) => m === 'city' };

function world() {
  events.length = 0;
  const bm = new BotManager({ io, mapManager, rng: () => 0.9, now });
  const connected = new Map();
  const players = playersWithBots(connected, bm);
  let brain;
  const emit = (sid, ev, data) => (isBotSocketId(sid) ? brain.onEvent(sid, ev, data) : io.to(sid).emit(ev, data));
  const chars = new Map(); // characterId -> Character simulado
  const party = new PartySystem({ players, emit });
  const trade = new TradeSystem({
    players, emit,
    execute: async (a, b) => {
      const load = (sid) => (isBotSocketId(sid) ? bm.tradeCharacter(sid) : chars.get(connected.get(sid).characterId));
      const ca = load(a.sid), cb = load(b.sid);
      const r = applyTrade(ca, a.offer, cb, b.offer);
      if (!r.ok) return r;
      ca.inventory = r.invA; ca.stats.gold = r.goldA; cb.inventory = r.invB; cb.stats.gold = r.goldB;
      await ca.save(); await cb.save();
      return { ok: true };
    }
  });
  const npcs = new Map();
  const npcManager = {
    activeNPCs: npcs, hits: [],
    async damageNPC(id, sid, name, dmg) {
      const n = npcs.get(id); if (!n?.instance.state.isAlive) return { success: false };
      n.instance.state.hp = Math.max(0, n.instance.state.hp - dmg); this.hits.push({ id, sid, dmg });
      const died = n.instance.state.hp === 0; if (died) n.instance.state.isAlive = false;
      return { success: true, died, newHp: n.instance.state.hp };
    },
    async clearPlayerAsTarget() {}
  };
  brain = new BotBrain({ botManager: bm, partySystem: party, tradeSystem: trade, npcManager, mapManager, connectedPlayers: connected, io, rng: () => 0, now });
  bm.brain = brain;
  const addPlayer = (sid, name, x, y, map = 'field', extra = {}) => {
    const cid = `c-${sid}`;
    chars.set(cid, { name, inventory: extra.inventory || [], stats: { gold: extra.gold ?? 0, level: 5 }, equipment: {}, async save() {} });
    connected.set(sid, { username: name, map, position: { x, y }, hp: 100, maxHp: 100, level: 5, characterId: cid, equipment: {}, class: 'guerrero' });
    return chars.get(cid);
  };
  return { bm, brain, party, trade, connected, chars, npcs, npcManager, addPlayer };
}
const mk = async (w, input) => w.bm.get((await w.bm.create(input)).bot.id); // objeto vivo del bot
const chat = (brain, from, username, message, type = 'local', targetSocketId) => brain.onChat({ socketId: from, username, message, type, targetSocketId, timestamp: clock });

// ---------- Respaldo sin IA ----------
assert.strictEqual(createLlmClient({ env: {} }), null, 'sin clave no hay IA');
assert.strictEqual(llmConfigFromEnv({ BOT_AI_API_KEY: 'k', BOT_AI_ENABLED: 'false' }), null);
assert.strictEqual(llmConfigFromEnv({ ANTHROPIC_API_KEY: 'k', BOT_AI_PROVIDER: 'anthropic' }).model, 'claude-haiku-4-5');
assert.deepStrictEqual(parseJsonReply('ok ```json\n{"say":"hola"}\n```'), { say: 'hola' });
assert.strictEqual(parseJsonReply('nada'), null);
assert.strictEqual(ruleIntent('¡Hola Rodrigo!'), 'greet');
assert.strictEqual(ruleIntent('¿Te unes al grupo?'), 'party');
assert.strictEqual(ruleIntent('comerciamos?'), 'trade');
assert.strictEqual(ruleIntent('sígueme'), 'follow');
assert.strictEqual(offerValue({ gold: 5, items: [{ itemId: 'FISH', quantity: 2 }] }, { FISH: 10 }), 25);

// 1) Chat: responde en local a un saludo, en privado a un privado; ignora lo que no oye
{
  const w = world();
  const bot = await mk(w, { name: 'Rodrigo', map: 'field', x: 10, y: 10 });
  const botSid = `bot:${bot.id}`;
  w.addPlayer('s1', 'Ana', 12, 10);
  w.addPlayer('s2', 'Lejos', 40, 40);
  assert.strictEqual(chat(w.brain, 's2', 'Lejos', 'hola'), 0, 'demasiado lejos para oír el chat local');
  assert.strictEqual(chat(w.brain, 's1', 'Ana', 'hola Rodrigo'), 1);
  await w.brain.tick();
  const reply = sent('field', 'chat_message').at(-1);
  assert.ok(reply, 'responde en el chat local');
  assert.strictEqual(reply.data.socketId, botSid);
  assert.strictEqual(reply.data.username, 'Rodrigo');
  assert.match(reply.data.message, /Ana/);
  clock += 2000;
  chat(w.brain, 's1', 'Ana', '¿qué tal?', 'private', botSid);
  await w.brain.tick();
  const pm = sent('s1', 'chat_message').at(-1);
  assert.ok(pm && pm.data.type === 'private' && pm.data.socketId === botSid, 'responde al privado');
  // Mensajes de otros bots no se procesan (sin bucles bot↔bot)
  assert.strictEqual(chat(w.brain, botSid, 'Rodrigo', 'hola'), 0);
}

// 2) Comercio: acepta la petición, no confirma si pierde valor, confirma un trato justo y se ejecuta
{
  const w = world();
  const bot = await mk(w, { name: 'Mercader', map: 'field', x: 10, y: 10, gold: 100, inventory: [{ itemId: 'FISH', quantity: 5 }] });
  const botSid = `bot:${bot.id}`;
  const ana = w.addPlayer('s1', 'Ana', 11, 10, 'field', { gold: 50, inventory: [{ slot: 1, itemId: 'LEATHER', quantity: 2 }] });
  assert.ok(w.trade.request('s1', botSid, clock).ok);
  await w.brain.tick();
  assert.ok(w.trade.trades.has(botSid), 'el bot acepta abrir el comercio');
  // Ana pide 50 de oro a cambio de nada: el bot no confirma
  // (simulado: el bot pone oro por orden del chat/IA y Ana no ofrece nada)
  w.brain.tradeOffer(bot, { gold: 50 });
  await w.trade.confirm('s1');
  await w.brain.tick(); await w.brain.tick();
  assert.ok(w.trade.trades.has(botSid), 'trato injusto: sigue abierto, sin confirmar');
  assert.strictEqual(bot.gold, 100);
  // Ana ofrece 2 de cuero (valor 60) por 50 de oro: trato justo, el bot confirma
  w.trade.setOffer('s1', { items: [{ slot: 1, itemId: 'LEATHER', quantity: 2 }], gold: 0 });
  await w.brain.tick();
  const r = await w.trade.confirm('s1');
  assert.ok(r.ok && !r.waiting, r.reason || 'intercambio completado');
  assert.strictEqual(bot.gold, 50);
  assert.ok(bot.inventory.some(i => i.itemId === 'LEATHER' && i.quantity === 2), 'el bot recibe el cuero');
  assert.strictEqual(ana.stats.gold, 100);
  assert.ok(!ana.inventory.some(i => i.itemId === 'LEATHER'));
  // El bot pide comerciar cuando se lo dicen en el chat (respaldo)
  clock += 5000;
  chat(w.brain, 's1', 'Ana', 'Mercader, ¿comerciamos?');
  await w.brain.tick();
  assert.ok(w.trade.requests.get('s1')?.from === botSid, 'el bot envía la petición de comercio');
  // Lejos no se puede (misma validación de distancia que entre jugadores)
  w.connected.get('s1').position = { x: 30, y: 30 };
  assert.strictEqual(w.brain.tradeRequest(bot, 's1').ok, false);
}

// 3) Grupo: acepta la invitación, sigue al líder, ayuda a pegar a su NPC y envía invitaciones
{
  const w = world();
  const bot = await mk(w, { name: 'Escudero', map: 'field', x: 10, y: 10, level: 5 });
  const botSid = `bot:${bot.id}`;
  w.addPlayer('s1', 'Líder', 20, 10);
  assert.ok(w.party.invite('s1', 'Escudero', clock).ok, 'se puede invitar a un bot por su nombre');
  await w.brain.tick();
  const p = w.party.getParty(botSid);
  assert.ok(p && p.members.includes('s1') && p.leader === 's1', 'el bot se une al grupo');
  assert.ok(sent('s1', 'chat_message').some(e => e.data.type === 'group' && e.data.socketId === botSid), 'saluda por el chat de grupo');
  const x0 = bot.x;
  await w.brain.tick();
  assert.ok(bot.x > x0, 'sigue al líder');
  // El líder ataca un monstruo: el bot va a ayudarle
  w.npcs.set('orc1', { npcType: { name: 'Orco', behavior: { hostile: true }, stats: { defense: 0 } }, instance: { position: { x: bot.x + 1, y: bot.y, map: 'field' }, state: { isAlive: true, hp: 500 } } });
  w.connected.get('s1').lastAttackedNpc = { instanceId: 'orc1', at: clock };
  await w.brain.tick();
  assert.strictEqual(w.npcManager.hits.at(-1)?.sid, botSid, 'el bot pega al NPC del grupo');
  // Reparto: la experiencia de un NPC que mata el líder también la reparte con el bot cercano
  w.connected.get('s1').position = { x: bot.x + 2, y: bot.y };
  const share = w.party.shareRewards([{ playerId: 's1', playerName: 'Líder', experience: 100, gold: 10, wasKiller: true }]);
  assert.ok(share.some(s => s.playerId === botSid && s.partyShare), 'el bot cuenta para el reparto de experiencia del grupo');
  assert.strictEqual(share.find(s => s.playerId === botSid).gold, 0, 'el oro sigue siendo de quien lo gana');
  // El bot envía una invitación a otro jugador si se lo piden (no es líder: el sistema lo rechaza)
  w.addPlayer('s2', 'Nuevo', bot.x + 1, bot.y);
  clock += 5000;
  chat(w.brain, 's2', 'Nuevo', 'Escudero, invítame al grupo');
  await w.brain.tick();
  assert.ok(!w.party.invites.has('s2'), 'solo el líder invita (misma regla que los jugadores)');
  // Un bot sin grupo sí invita
  const b2 = await mk(w, { name: 'Solitario', map: 'field', x: 30, y: 30 });
  w.addPlayer('s3', 'Eva', 31, 30);
  chat(w.brain, 's3', 'Eva', 'Solitario, ¿party?');
  await w.brain.tick();
  assert.strictEqual(w.party.invites.get('s3')?.from, `bot:${b2.id}`, 'el bot envía la invitación');
  assert.ok(w.party.accept('s3', clock).ok);
  assert.strictEqual(w.party.getParty('s3').leader, `bot:${b2.id}`);
}

// 4) Combate: ataca monstruos hostiles cerca, respeta rango y cadencia; PvP solo con las reglas
{
  const w = world();
  const bot = await mk(w, { name: 'Cazador', map: 'field', x: 10, y: 10, level: 10, behavior: 'idle' });
  const botSid = `bot:${bot.id}`;
  w.npcs.set('pet', { isPet: true, npcType: { behavior: { hostile: true } }, instance: { position: { x: 11, y: 10, map: 'field' }, state: { isAlive: true, hp: 50 } } });
  w.npcs.set('wolf', { npcType: { name: 'Lobo', behavior: { hostile: true }, stats: {} }, instance: { position: { x: 13, y: 10, map: 'field' }, state: { isAlive: true, hp: 300 } } });
  await w.brain.tick();
  assert.strictEqual(w.npcManager.hits.length, 0, 'fuera de rango: no pega, se acerca');
  assert.strictEqual(bot.x, 11);
  await w.brain.tick();
  assert.strictEqual(w.npcManager.hits.length, 1);
  assert.strictEqual(w.npcManager.hits[0].id, 'wolf', 'nunca ataca mascotas');
  await w.brain.tick();
  assert.strictEqual(w.npcManager.hits.length, 1, 'cadencia: no repite golpe antes de tiempo');
  clock += 2000;
  await w.brain.tick();
  assert.strictEqual(w.npcManager.hits.length, 2);
  w.npcs.clear();
  // PvP: se defiende de quien le pega fuera de la ciudad
  w.addPlayer('s1', 'Pk', bot.x + 1, bot.y);
  w.bm.applyDamage(bot.id, 5, 's1');
  clock += 2000;
  await w.brain.tick();
  assert.ok(w.connected.get('s1').hp < 100, 'devuelve el golpe');
  assert.ok(sent('s1', 'player_attacked').length === 1);
  // En la ciudad (zona segura) no hay PvP: no ataca
  const cityBot = await mk(w, { name: 'Guardia', map: 'city', x: 5, y: 5, behavior: 'idle' });
  w.addPlayer('s2', 'Vecino', 6, 5, 'city');
  w.bm.applyDamage(cityBot.id, 5, 's2');
  clock += 2000;
  await w.brain.tick();
  assert.strictEqual(w.connected.get('s2').hp, 100, 'zona segura: sin PvP');
  // Recién atacado por s1: rechaza su invitación de grupo
  assert.ok(w.party.invite('s1', 'Cazador', clock).ok);
  await w.brain.tick();
  assert.strictEqual(w.party.getParty(botSid), null, 'no se agrupa con quien le acaba de atacar');
  // Pasado un rato acepta, y a los compañeros de grupo no les pega
  clock += 60000;
  assert.ok(w.party.invite('s1', 'Cazador', clock).ok);
  await w.brain.tick();
  assert.strictEqual(w.brain.canAttackPlayer(bot, 's1'), false);
}

// 5) Con IA: usa la decisión del modelo (validada); si el modelo falla, respaldo por reglas
{
  const w = world();
  const calls = [];
  w.brain.llm = { provider: 'test', model: 'fake', async complete(req) {
    calls.push(req);
    return '{"say":"¡Claro, te sigo!","channel":"local","actions":[{"type":"trade_offer","items":[{"itemId":"FISH","quantity":99}],"gold":5000},{"type":"hack"}]}';
  } };
  const bot = await mk(w, { name: 'Sabio', map: 'field', x: 10, y: 10, gold: 10, inventory: [{ itemId: 'FISH', quantity: 3 }], personality: 'Pescador gruñón' });
  w.addPlayer('s1', 'Ana', 11, 10);
  chat(w.brain, 's1', 'Ana', 'Sabio, véndeme pescado');
  await w.brain.tick();
  assert.strictEqual(calls.length, 1, 'consulta al modelo');
  assert.match(calls[0].system, /Pescador gruñón/);
  assert.match(calls[0].user, /véndeme pescado/);
  assert.strictEqual(sent('field', 'chat_message').at(-1).data.message, '¡Claro, te sigo!');
  assert.ok(w.brain.memory(bot).plannedOffer, 'oferta preparada para cuando se abra el comercio');
  w.trade.request('s1', `bot:${bot.id}`, clock);
  await w.brain.tick(); // acepta
  await w.brain.tick(); // pone la oferta, limitada a lo que tiene
  const offer = w.trade.trades.get('s1').offers[`bot:${bot.id}`];
  assert.deepStrictEqual([offer.items[0].quantity, offer.gold], [3, 10], 'solo ofrece lo que tiene');
  // El modelo falla → respaldo
  w.brain.llm = { async complete() { throw new Error('timeout'); } };
  clock += 5000;
  const warn = console.warn; console.warn = () => {};
  chat(w.brain, 's1', 'Ana', 'hola Sabio');
  await w.brain.tick();
  console.warn = warn;
  assert.match(sent('field', 'chat_message').at(-1).data.message, /Ana/, 'respuesta de respaldo');
  // Bot con IA desactivada no llama al modelo
  bot.ai = false; calls.length = 0;
  w.brain.llm = { async complete(r) { calls.push(r); return '{}'; } };
  clock += 5000;
  chat(w.brain, 's1', 'Ana', 'hola Sabio');
  await w.brain.tick();
  assert.strictEqual(calls.length, 0);
}

// 6) Cliente LLM (fetch simulado): formato OpenAI y Anthropic
{
  let req;
  const fetchImpl = async (url, opts) => { req = { url, body: JSON.parse(opts.body), headers: opts.headers }; return { ok: true, json: async () => (url.endsWith('/messages') ? { content: [{ type: 'text', text: 'hola' }] } : { choices: [{ message: { content: 'hey' } }] }) }; };
  const oa = createLlmClient({ env: { BOT_AI_API_KEY: 'k' }, fetchImpl });
  assert.strictEqual(await oa.complete({ system: 's', user: 'u' }), 'hey');
  assert.ok(req.url.endsWith('/chat/completions') && req.headers.authorization === 'Bearer k');
  const an = createLlmClient({ env: { BOT_AI_API_KEY: 'k', BOT_AI_PROVIDER: 'anthropic', BOT_AI_MODEL: 'm' }, fetchImpl });
  assert.strictEqual(await an.complete({ system: 's', user: 'u' }), 'hola');
  assert.deepStrictEqual([req.body.model, req.body.system, req.headers['x-api-key']], ['m', 's', 'k']);
  const bad = createLlmClient({ env: { BOT_AI_API_KEY: 'k' }, fetchImpl: async () => ({ ok: false, status: 500 }) });
  await assert.rejects(() => bad.complete({ system: 's', user: 'u' }), /500/);
}

console.log('✅ testBotBrain: chat, comercio, grupo, combate e IA con respaldo');
