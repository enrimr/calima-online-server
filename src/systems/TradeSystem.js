// Comercio seguro entre jugadores (UO / AO) y banco.
// El intercambio solo se ejecuta cuando los dos confirman la MISMA oferta;
// cualquier cambio en la oferta anula las confirmaciones.

export const TRADE_CONFIG = {
  maxDistance: 4,       // casillas entre los dos jugadores
  maxOfferItems: 10,
  requestTtlMs: 30000,
  inventorySlots: 30,
  bankSlots: 40
};

const emptyOffer = () => ({ items: [], gold: 0 });

export class TradeSystem {
  /**
   * @param {object} opts
   * @param {Map} opts.players socketId -> { username, map, position, isGhost }
   * @param {(sid:string, ev:string, data:any)=>void} opts.emit
   * @param {(a:{sid,offer}, b:{sid,offer})=>Promise<{ok:boolean, reason?:string}>} opts.execute
   */
  constructor({ players, emit, execute, config = {} }) {
    this.players = players;
    this.emit = emit;
    this.execute = execute;
    this.cfg = { ...TRADE_CONFIG, ...config };
    this.requests = new Map(); // targetSid -> { from, at }
    this.trades = new Map();   // sid -> trade
  }

  near(a, b) {
    const pa = this.players.get(a), pb = this.players.get(b);
    if (!pa || !pb || pa.map !== pb.map || !pa.position || !pb.position) return false;
    return Math.hypot(pa.position.x - pb.position.x, pa.position.y - pb.position.y) <= this.cfg.maxDistance;
  }

  request(fromSid, targetSid, now = Date.now()) {
    const from = this.players.get(fromSid), target = this.players.get(targetSid);
    if (!from || !target || fromSid === targetSid) return { ok: false, reason: 'Jugador no encontrado' };
    if (from.isGhost || target.isGhost) return { ok: false, reason: 'No se puede comerciar estando muerto' };
    if (this.trades.has(fromSid)) return { ok: false, reason: 'Ya estás comerciando' };
    if (this.trades.has(targetSid)) return { ok: false, reason: `${target.username} ya está comerciando` };
    if (!this.near(fromSid, targetSid)) return { ok: false, reason: 'Acércate más para comerciar' };
    // Si el otro ya nos lo había pedido, abrir directamente
    const pending = this.requests.get(fromSid);
    if (pending && pending.from === targetSid && now - pending.at <= this.cfg.requestTtlMs) return this.accept(fromSid, now);
    this.requests.set(targetSid, { from: fromSid, at: now });
    this.emit(targetSid, 'trade_request', { fromSocketId: fromSid, fromUsername: from.username });
    return { ok: true, pending: true };
  }

  accept(sid, now = Date.now()) {
    const req = this.requests.get(sid);
    this.requests.delete(sid);
    if (!req || now - req.at > this.cfg.requestTtlMs) return { ok: false, reason: 'No tienes ninguna petición de comercio' };
    const other = req.from;
    if (!this.players.has(other)) return { ok: false, reason: 'El otro jugador ya no está conectado' };
    if (this.trades.has(sid) || this.trades.has(other)) return { ok: false, reason: 'Uno de los dos ya está comerciando' };
    if (!this.near(sid, other)) return { ok: false, reason: 'Acércate más para comerciar' };
    const trade = { a: other, b: sid, offers: { [other]: emptyOffer(), [sid]: emptyOffer() }, confirmed: new Set(), busy: false };
    this.trades.set(other, trade);
    this.trades.set(sid, trade);
    this.sendState(trade, 'open');
    return { ok: true };
  }

  decline(sid) {
    const req = this.requests.get(sid);
    this.requests.delete(sid);
    if (req) this.emit(req.from, 'trade_closed', { reason: `${this.players.get(sid)?.username || 'El jugador'} ha rechazado el comercio` });
    return { ok: !!req };
  }

  /** offer: { items: [{slot, itemId, quantity}], gold } — se valida contra el inventario real al ejecutar */
  setOffer(sid, offer) {
    const trade = this.trades.get(sid);
    if (!trade || trade.busy) return { ok: false, reason: 'No estás comerciando' };
    const items = Array.isArray(offer?.items) ? offer.items.slice(0, this.cfg.maxOfferItems) : [];
    const clean = [];
    const seen = new Set();
    for (const it of items) {
      const slot = Math.floor(Number(it?.slot));
      const quantity = Math.floor(Number(it?.quantity));
      if (!Number.isFinite(slot) || slot < 1 || slot > this.cfg.inventorySlots || seen.has(slot)) continue;
      if (!Number.isFinite(quantity) || quantity < 1) continue;
      if (typeof it.itemId !== 'string' || !it.itemId) continue;
      seen.add(slot);
      clean.push({ slot, itemId: it.itemId.slice(0, 64), quantity });
    }
    const gold = Math.max(0, Math.floor(Number(offer?.gold) || 0));
    trade.offers[sid] = { items: clean, gold };
    trade.confirmed.clear(); // cualquier cambio obliga a volver a confirmar
    this.sendState(trade);
    return { ok: true };
  }

  async confirm(sid) {
    const trade = this.trades.get(sid);
    if (!trade || trade.busy) return { ok: false, reason: 'No estás comerciando' };
    trade.confirmed.add(sid);
    if (trade.confirmed.size < 2) { this.sendState(trade); return { ok: true, waiting: true }; }
    if (!this.near(trade.a, trade.b)) { this.close(trade, 'Os habéis alejado demasiado'); return { ok: false, reason: 'Demasiado lejos' }; }
    trade.busy = true;
    let res;
    try {
      res = await this.execute({ sid: trade.a, offer: trade.offers[trade.a] }, { sid: trade.b, offer: trade.offers[trade.b] });
    } catch (e) {
      res = { ok: false, reason: 'Error del servidor' };
    }
    this.close(trade, res.ok ? null : res.reason, res.ok);
    return res;
  }

  cancel(sid, reason) {
    this.requests.delete(sid);
    const trade = this.trades.get(sid);
    if (!trade || trade.busy) return { ok: false };
    const name = this.players.get(sid)?.username || 'El otro jugador';
    this.close(trade, reason || `${name} ha cancelado el comercio`);
    return { ok: true };
  }

  close(trade, reason, completed = false) {
    this.trades.delete(trade.a);
    this.trades.delete(trade.b);
    for (const s of [trade.a, trade.b]) this.emit(s, 'trade_closed', { completed, reason: reason || null });
  }

  sendState(trade, phase = 'update') {
    for (const me of [trade.a, trade.b]) {
      const other = me === trade.a ? trade.b : trade.a;
      this.emit(me, 'trade_state', {
        phase,
        partnerSocketId: other,
        partnerUsername: this.players.get(other)?.username,
        myOffer: trade.offers[me],
        theirOffer: trade.offers[other],
        myConfirmed: trade.confirmed.has(me),
        theirConfirmed: trade.confirmed.has(other)
      });
    }
  }
}

// ---------- Lógica de inventario (pura, sobre documentos Character o equivalentes) ----------

function stackOf(inv, itemId) { return inv.find(i => i.itemId === itemId); }

function freeSlot(inv, max) {
  const used = new Set(inv.map(i => i.slot));
  for (let s = 1; s <= max; s++) if (!used.has(s)) return s;
  return null;
}

export function addToInventory(inv, itemId, quantity, max = TRADE_CONFIG.inventorySlots) {
  const st = stackOf(inv, itemId);
  if (st) { st.quantity += quantity; return true; }
  const slot = freeSlot(inv, max);
  if (slot === null) return false;
  inv.push({ slot, itemId, quantity });
  return true;
}

const EQUIP_SLOTS = ['weapon', 'shield', 'helmet', 'armor', 'ring', 'amulet'];

/** Unidades de itemId que el personaje lleva puestas (el objeto equipado sigue en el inventario). */
export function equippedCount(char, itemId) {
  const eq = char?.equipment || {};
  return EQUIP_SLOTS.filter(s => eq[s] && eq[s] === itemId).length;
}

/** Comprueba que la oferta existe en el inventario/oro reales y que no incluye lo que lleva puesto. */
export function validateOffer(char, offer) {
  if ((char.stats?.gold || 0) < offer.gold) return 'No tiene suficiente oro';
  for (const it of offer.items) {
    const inv = char.inventory.find(i => i.slot === it.slot);
    if (!inv || inv.itemId !== it.itemId || inv.quantity < it.quantity) return `Ya no tiene ${it.itemId} x${it.quantity}`;
    if (inv.quantity - equippedCount(char, it.itemId) < it.quantity) return `${char.name || 'Un jugador'} lleva puesto ${it.itemId}: hay que quitárselo antes de comerciarlo`;
  }
  return null;
}

function plain(inv) { return inv.map(i => ({ slot: i.slot, itemId: i.itemId, quantity: i.quantity })); }

/** Huecos consecutivos 1..n (el cliente web numera así su inventario al guardarlo). */
export function compactInventory(inv) {
  return [...inv].sort((a, b) => a.slot - b.slot).map((i, n) => ({ slot: n + 1, itemId: i.itemId, quantity: i.quantity }));
}

/**
 * Aplica el intercambio sobre los dos personajes (en memoria). Devuelve
 * { ok, reason, invA, invB } sin tocar los documentos si algo falla.
 */
export function applyTrade(charA, offerA, charB, offerB) {
  const errA = validateOffer(charA, offerA);
  if (errA) return { ok: false, reason: errA };
  const errB = validateOffer(charB, offerB);
  if (errB) return { ok: false, reason: errB };
  const invA = plain(charA.inventory), invB = plain(charB.inventory);
  const take = (inv, offer) => {
    for (const it of offer.items) {
      const st = inv.find(i => i.slot === it.slot);
      st.quantity -= it.quantity;
      if (st.quantity <= 0) inv.splice(inv.indexOf(st), 1);
    }
  };
  take(invA, offerA);
  take(invB, offerB);
  for (const it of offerA.items) if (!addToInventory(invB, it.itemId, it.quantity)) return { ok: false, reason: 'Inventario lleno' };
  for (const it of offerB.items) if (!addToInventory(invA, it.itemId, it.quantity)) return { ok: false, reason: 'Inventario lleno' };
  const goldA = (charA.stats.gold || 0) - offerA.gold + offerB.gold;
  const goldB = (charB.stats.gold || 0) - offerB.gold + offerA.gold;
  return { ok: true, invA: compactInventory(invA), invB: compactInventory(invB), goldA, goldB };
}

// ---------- Banco ----------

/** op: { action: 'deposit'|'withdraw'|'deposit_gold'|'withdraw_gold', slot?, itemId?, quantity?, amount? } */
export function applyBankOp(char, op, cfg = TRADE_CONFIG) {
  const inv = plain(char.inventory || []);
  const bank = (char.bank?.items || []).map(i => ({ itemId: i.itemId, quantity: i.quantity }));
  let gold = char.stats?.gold || 0;
  let bankGold = char.bank?.gold || 0;
  const qty = Math.floor(Number(op?.quantity));
  switch (op?.action) {
    case 'deposit': {
      const st = inv.find(i => i.slot === Math.floor(Number(op.slot)));
      if (!st) return { ok: false, reason: 'Ese objeto ya no está en tu inventario' };
      const free = st.quantity - equippedCount(char, st.itemId);
      if (free <= 0) return { ok: false, reason: 'Llevas puesto ese objeto: quítatelo antes de guardarlo en el banco' };
      const n = Number.isFinite(qty) && qty > 0 ? Math.min(qty, free) : free;
      const b = bank.find(i => i.itemId === st.itemId);
      if (!b && bank.length >= cfg.bankSlots) return { ok: false, reason: `El banco está lleno (${cfg.bankSlots} huecos)` };
      st.quantity -= n;
      if (st.quantity <= 0) inv.splice(inv.indexOf(st), 1);
      if (b) b.quantity += n; else bank.push({ itemId: st.itemId, quantity: n });
      break;
    }
    case 'withdraw': {
      const b = bank.find(i => i.itemId === op.itemId);
      if (!b) return { ok: false, reason: 'Ese objeto no está en el banco' };
      const n = Number.isFinite(qty) && qty > 0 ? Math.min(qty, b.quantity) : b.quantity;
      if (!addToInventory(inv, b.itemId, n, cfg.inventorySlots)) return { ok: false, reason: 'Inventario lleno' };
      b.quantity -= n;
      if (b.quantity <= 0) bank.splice(bank.indexOf(b), 1);
      break;
    }
    case 'deposit_gold': case 'withdraw_gold': {
      const amount = Math.floor(Number(op.amount));
      if (!Number.isFinite(amount) || amount < 1) return { ok: false, reason: 'Cantidad no válida' };
      if (op.action === 'deposit_gold') {
        if (gold < amount) return { ok: false, reason: 'No llevas tanto oro' };
        gold -= amount; bankGold += amount;
      } else {
        if (bankGold < amount) return { ok: false, reason: 'No tienes tanto oro en el banco' };
        bankGold -= amount; gold += amount;
      }
      break;
    }
    default:
      return { ok: false, reason: 'Operación no válida' };
  }
  return { ok: true, inventory: compactInventory(inv), bank: { items: bank, gold: bankGold }, gold };
}

export default TradeSystem;
