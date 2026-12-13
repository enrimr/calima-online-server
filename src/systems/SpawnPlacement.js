// Reparto de casillas de aparición para que los personajes no queden uno encima del otro.
// Puro (sin BD ni sockets) para poder probarlo: recibe funciones isWalkable/isOccupied.

/**
 * Casillas de un cuadrado de radio `radius` alrededor de `center`, ordenadas por anillos
 * (primero el centro, luego distancia 1, 2...).
 */
export function tilesInZone(center, radius) {
  const tiles = [];
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; // solo el borde del anillo
        tiles.push({ x: center.x + dx, y: center.y + dy });
      }
    }
  }
  return tiles;
}

/**
 * Casilla aleatoria, caminable y libre dentro de la zona de aparición (para personajes nuevos).
 * Si no hay ninguna libre, una caminable cualquiera; si tampoco, el centro.
 */
export function pickSpawnTile({ center, radius, isWalkable = () => true, isOccupied = () => false, random = Math.random }) {
  const walkable = tilesInZone(center, radius).filter(t => isWalkable(t.x, t.y));
  const free = walkable.filter(t => !isOccupied(t.x, t.y));
  const pool = free.length ? free : walkable;
  if (!pool.length) return { x: center.x, y: center.y };
  return { ...pool[Math.floor(random() * pool.length)] };
}

/**
 * Si `pos` está ocupada por otro personaje, la casilla libre y caminable más cercana dentro de `radius`.
 * Si está libre (o no hay hueco), devuelve `pos` tal cual.
 */
export function resolveOverlap({ pos, radius, isWalkable = () => true, isOccupied = () => false }) {
  if (!isOccupied(pos.x, pos.y)) return { x: pos.x, y: pos.y };
  const spot = tilesInZone(pos, radius).find(t => isWalkable(t.x, t.y) && !isOccupied(t.x, t.y));
  return spot ? { ...spot } : { x: pos.x, y: pos.y };
}
