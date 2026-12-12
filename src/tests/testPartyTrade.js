// node src/tests/testPartyTrade.js — grupos con experiencia repartida, comercio seguro y banco
import assert from 'assert';
import { PartySystem } from '../systems/PartySystem.js';
import { TradeSystem, applyTrade, applyBankOp } from '../systems/TradeSystem.js';

const players = new Map([
  ['a', { username: 'Ana', map: 'm1', position: { x: 10, y: 10 }, hp: 80, maxHp: 100, level: 3 }],
  ['b', { username: 'Beto', map: 'm1', position: { x: 12, y: 10 }, hp: 50, maxHp: 90, level: 2 }],
  ['c', { username: 'Cris', map: 'm1', position: { x: 60, y: 60 }, hp: 70, maxHp: 70, level: 5 }],
  ['d', { username: 'Dani', map: 'm2', position: { x: 10, y: 10 }, hp: 70, maxHp: 70, level: 5 }]
]);
const sent = [];
const emit = (sid, ev, data) => sent.push([sid, ev, data]);

// ---- Grupos ----
const ps = new PartySystem({ players, emit });
assert.equal(ps.invite('a', 'nadie').ok, false);
assert.equal(ps.invite('a', 'Ana').ok, false);
assert.ok(ps.invite('a', 'beto').ok, 'invitar por nombre sin distinguir mayúsculas');
assert.ok(sent.some(([s, e]) => s === 'b' && e === 'party_invite'));
assert.ok(ps.accept('b').ok);
assert.equal(ps.accept('b').ok, false, 'no se acepta dos veces');
ps.invite('a', 'Cris'); ps.accept('c');
ps.invite('a', 'Dani'); ps.accept('d');
assert.equal(ps.getParty('a').members.length, 4);
assert.equal(ps.invite('b', 'x').ok, false, 'solo el líder invita');

// Vida de los compañeros en party_update
const snap = ps.snapshot(ps.getParty('a'));
assert.deepEqual(snap.members.find(m => m.username === 'Beto').hp, 50);
assert.deepEqual(snap.members.find(m => m.username === 'Beto').maxHp, 90);

// Reparto: Ana mata (100 exp, 20 oro). Beto está cerca → comparte; Cris lejos y Dani en otro mapa no.
let dist = ps.shareRewards([{ playerId: 'a', playerName: 'Ana', experience: 100, gold: 20, wasKiller: true }]);
const by = Object.fromEntries(dist.map(r => [r.playerId, r]));
assert.equal(by.a.experience, 55); // 100 * 1.1 / 2
assert.equal(by.b.experience, 55);
assert.equal(by.a.gold, 20); assert.equal(by.b.gold, 0, 'el oro es de quien lo gana');
assert.ok(by.a.wasKiller && !by.b.wasKiller);
assert.ok(!by.c && !by.d, 'lejos u otro mapa: sin experiencia');
// Fantasmas no reciben
players.get('b').isGhost = true;
dist = ps.shareRewards([{ playerId: 'a', playerName: 'Ana', experience: 100, gold: 0, wasKiller: true }]);
assert.equal(dist.length, 1); assert.equal(dist[0].experience, 100);
players.get('b').isGhost = false;
// Sin grupo: sin cambios
const solo = new PartySystem({ players, emit }).shareRewards([{ playerId: 'a', experience: 7, gold: 1, wasKiller: true }]);
assert.equal(solo[0].experience, 7);

// Salir / disolver
assert.equal(ps.kick('a', 'Dani').ok, true);
ps.leave('a');
assert.equal(ps.getParty('b').leader, 'b', 'el liderazgo pasa al siguiente');
ps.leave('b');
assert.equal(ps.getParty('c'), null, 'grupo de 1 se disuelve');

// ---- Comercio ----
const chars = {
  a: { inventory: [{ slot: 1, itemId: 'scimitar', quantity: 1 }, { slot: 2, itemId: 'potion', quantity: 5 }], stats: { gold: 100 } },
  b: { inventory: [{ slot: 1, itemId: 'potion', quantity: 1 }], stats: { gold: 500 } }
};
let executed = null;
const ts = new TradeSystem({ players, emit, execute: async (x, y) => {
  const r = applyTrade(chars[x.sid], x.offer, chars[y.sid], y.offer);
  if (r.ok) executed = r;
  return r;
} });
assert.equal(ts.request('a', 'c').ok, false, 'demasiado lejos');
assert.ok(ts.request('a', 'b').pending);
assert.ok(ts.accept('b').ok);
ts.setOffer('a', { items: [{ slot: 1, itemId: 'scimitar', quantity: 1 }, { slot: 2, itemId: 'potion', quantity: 2 }], gold: 0 });
ts.setOffer('b', { items: [], gold: 300 });
assert.ok((await ts.confirm('a')).waiting);
// Cambiar la oferta anula las confirmaciones
ts.setOffer('b', { items: [], gold: 250 });
assert.ok((await ts.confirm('b')).waiting, 'la confirmación de Ana se anuló al cambiar la oferta');
assert.equal(executed, null);
assert.ok((await ts.confirm('a')).ok);
assert.equal(executed.goldA, 350); assert.equal(executed.goldB, 250);
assert.deepEqual(executed.invA, [{ slot: 1, itemId: 'potion', quantity: 3 }]);
assert.ok(executed.invB.find(i => i.itemId === 'scimitar'));
assert.equal(executed.invB.find(i => i.itemId === 'potion').quantity, 3, 'se apila');
assert.ok(!ts.trades.has('a') && !ts.trades.has('b'));

// Ofertas falsas (objeto o oro que no tiene) no se ejecutan
assert.equal(applyTrade(chars.a, { items: [{ slot: 1, itemId: 'dragon_sword', quantity: 1 }], gold: 0 }, chars.b, { items: [], gold: 0 }).ok, false);
assert.equal(applyTrade(chars.a, { items: [], gold: 999 }, chars.b, { items: [], gold: 0 }).ok, false);
// Cantidades negativas se descartan al ofertar
ts.request('a', 'b'); ts.accept('b');
ts.setOffer('a', { items: [{ slot: 2, itemId: 'potion', quantity: -5 }], gold: -100 });
assert.deepEqual(ts.trades.get('a').offers.a, { items: [], gold: 0 });
assert.ok(ts.cancel('b').ok);
assert.ok(sent.some(([s, e, d]) => s === 'a' && e === 'trade_closed' && !d.completed));

// ---- Banco ----
const ch = { inventory: [{ slot: 3, itemId: 'silk', quantity: 4 }], stats: { gold: 50 }, bank: { items: [], gold: 0 } };
let r = applyBankOp(ch, { action: 'deposit', slot: 3, quantity: 3 });
assert.ok(r.ok); assert.deepEqual(r.bank.items, [{ itemId: 'silk', quantity: 3 }]); assert.equal(r.inventory[0].quantity, 1);
Object.assign(ch, { inventory: r.inventory, bank: r.bank, stats: { gold: r.gold } });
r = applyBankOp(ch, { action: 'deposit_gold', amount: 40 }); assert.ok(r.ok); assert.equal(r.gold, 10); assert.equal(r.bank.gold, 40);
assert.equal(applyBankOp(ch, { action: 'deposit_gold', amount: 999 }).ok, false);
assert.equal(applyBankOp(ch, { action: 'withdraw_gold', amount: 1 }).ok, false, 'banco vacío de oro');
r = applyBankOp(ch, { action: 'withdraw', itemId: 'silk' });
assert.ok(r.ok); assert.equal(r.inventory[0].quantity, 4); assert.equal(r.bank.items.length, 0);
const full = { inventory: Array.from({ length: 30 }, (_, i) => ({ slot: i + 1, itemId: 'x' + i, quantity: 1 })), stats: { gold: 0 }, bank: { items: [{ itemId: 'new', quantity: 1 }], gold: 0 } };
assert.equal(applyBankOp(full, { action: 'withdraw', itemId: 'new' }).ok, false, 'inventario lleno');
assert.equal(applyBankOp(ch, { action: 'hack' }).ok, false);

console.log('✅ testPartyTrade: grupos, comercio y banco OK');
