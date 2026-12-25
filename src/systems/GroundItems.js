/**
 * Objetos tirados al suelo, compartidos por todos los jugadores del mapa.
 *
 * El servidor guarda cada montón (mapa, casilla, objeto, cantidad y quién lo tiró). Al tirarlo se avisa
 * a todo el mapa; al entrar en un mapa se manda la lista; el primero que lo recoge se lo queda y el resto
 * lo ve desaparecer. Viven en memoria: duran GROUND_TTL_MS o hasta que el servidor se reinicia.
 */
import { MAX_GROUND_DROPS } from './Smithing.js';

export const GROUND_TTL_MS = 30 * 60 * 1000;
export const MAX_GROUND_PER_MAP = 300;

export class GroundItems {
  constructor({ now = () => Date.now(), ttlMs = GROUND_TTL_MS, maxPerMap = MAX_GROUND_PER_MAP, maxPerOwner = MAX_GROUND_DROPS } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.maxPerMap = maxPerMap;
    this.maxPerOwner = maxPerOwner;
    this.drops = new Map(); // dropId -> { dropId, itemId, qty, map, x, y, owner, at }
  }

  /** Quita los caducados; devuelve los quitados (para avisar a sus mapas) */
  sweep() {
    const limit = this.now() - this.ttlMs;
    const gone = [];
    for (const d of this.drops.values()) if (d.at < limit) gone.push(d);
    for (const d of gone) this.drops.delete(d.dropId);
    return gone;
  }

  countByOwner(owner) {
    let n = 0;
    for (const d of this.drops.values()) if (d.owner === owner) n++;
    return n;
  }

  canDrop(owner) {
    return this.countByOwner(owner) < this.maxPerOwner;
  }

  /** Apunta un montón; si el mapa está lleno se quita el más antiguo. Devuelve { drop, evicted[] } */
  add({ itemId, qty, map, x, y }, owner) {
    const evicted = [];
    const inMap = this.list(map, { raw: true });
    while (inMap.length >= this.maxPerMap) {
      const old = inMap.shift();
      this.drops.delete(old.dropId);
      evicted.push(old);
    }
    const dropId = `g${this.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const drop = { dropId, itemId, qty, map: map ?? null, x, y, owner: owner ?? null, at: this.now() };
    this.drops.set(dropId, drop);
    return { drop, evicted };
  }

  get(dropId) {
    const d = this.drops.get(dropId);
    if (d && d.at < this.now() - this.ttlMs) return undefined;
    return d;
  }

  /** Lo quita del suelo (el que lo recoge se lo queda); devuelve el montón o undefined */
  take(dropId) {
    const d = this.get(dropId);
    if (d) this.drops.delete(dropId);
    return d;
  }

  /** Lo vuelve a poner (si no se pudo guardar al recogerlo) */
  restore(drop) {
    if (drop?.dropId) this.drops.set(drop.dropId, drop);
  }

  /** Montones de un mapa, del más antiguo al más nuevo */
  list(map, { raw = false } = {}) {
    const limit = this.now() - this.ttlMs;
    const out = [];
    for (const d of this.drops.values()) {
      if (String(d.map ?? '') === String(map ?? '') && d.at >= limit) out.push(raw ? d : publicDrop(d));
    }
    return out.sort((a, b) => a.at - b.at);
  }
}

/** ¿Lo ha tirado (ground_drop) este personaje? El botín de monstruos y lo que suelta un muerto no cuenta */
export function isThrownBy(d, characterId) {
  return !!d?.thrownBy && characterId != null && d.thrownBy === String(characterId);
}

/** Lo que ven los clientes */
export function publicDrop(d) {
  return { dropId: d.dropId, itemId: d.itemId, qty: d.qty, map: d.map, x: d.x, y: d.y, at: d.at };
}

/**
 * Reparte el botín de un monstruo por el suelo: el primer objeto en la casilla donde murió y el resto
 * en casillas pisables de alrededor (radio 1; si no hay, en la misma casilla).
 * @returns {Array<{itemId, qty, map, x, y}>}
 */
export function scatterLoot({ items, map, x, y, isWalkable = () => true, rnd = Math.random }) {
  const out = [];
  for (const it of items || []) {
    const qty = Math.floor(Number(it?.amount ?? it?.qty ?? it?.quantity) || 0);
    if (!it?.itemId || qty <= 0) continue;
    let px = x, py = y;
    if (out.length > 0) {
      const dx = Math.floor(rnd() * 3) - 1;
      const dy = Math.floor(rnd() * 3) - 1;
      if (isWalkable(map, x + dx, y + dy)) { px = x + dx; py = y + dy; }
    }
    out.push({ itemId: it.itemId, qty, map, x: px, y: py });
  }
  return out;
}
