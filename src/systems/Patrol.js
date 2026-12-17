/**
 * Movimiento de patrulla de NPCs (behavior.movement === 'patrol').
 *
 * El NPC camina en línea recta en su dirección actual alrededor de su punto de
 * spawn sin alejarse más de `radius` casillas (distancia Chebyshev). Si choca
 * o llegaría al borde de su zona, gira (derecha, izquierda o media vuelta).
 * Si ya está fuera de la zona (p. ej. tras perseguir a alguien), vuelve hacia el spawn.
 */

export const PATROL_RADIUS = 5;

// heading: 1 Norte, 2 Este, 3 Sur, 4 Oeste (igual que randomMovement)
export const HEADINGS = {
  1: { dx: 0, dy: -1 },
  2: { dx: 1, dy: 0 },
  3: { dx: 0, dy: 1 },
  4: { dx: -1, dy: 0 }
};

const right = h => (h % 4) + 1;
const left = h => ((h + 2) % 4) + 1;
const back = h => ((h + 1) % 4) + 1;

const chebyshev = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/**
 * Siguiente paso de patrulla.
 * @param {{x:number,y:number,heading?:number}} pos posición actual
 * @param {{x:number,y:number}|null} home punto de spawn
 * @param {(x:number,y:number) => boolean} canStep true si la casilla está libre
 * @param {{radius?:number, rand?:() => number}} [opts]
 * @returns {{x:number,y:number,heading:number}|null} null si no puede moverse
 */
export function nextPatrolStep(pos, home, canStep, { radius = PATROL_RADIUS, rand = Math.random } = {}) {
  const center = home && Number.isFinite(home.x) && Number.isFinite(home.y) ? home : pos;
  const heading = HEADINGS[pos.heading] ? pos.heading : 3;
  const dist = chebyshev(pos.x, pos.y, center.x, center.y);

  let candidates;
  if (dist > radius) {
    // Fuera de su zona: primero el eje con más distancia hacia el spawn
    const hx = center.x > pos.x ? 2 : 4;
    const hy = center.y > pos.y ? 3 : 1;
    const dx = Math.abs(center.x - pos.x), dy = Math.abs(center.y - pos.y);
    candidates = dx >= dy ? [hx, hy] : [hy, hx];
    candidates = candidates.filter((h, i) => (i === 0 || (h === hx ? dx : dy) > 0));
  } else {
    // Sigue recto; al chocar gira a un lado al azar, luego al otro y por último media vuelta
    const sides = rand() < 0.5 ? [right(heading), left(heading)] : [left(heading), right(heading)];
    candidates = [heading, ...sides, back(heading)];
  }

  for (const h of candidates) {
    const { dx, dy } = HEADINGS[h];
    const nx = pos.x + dx, ny = pos.y + dy;
    const nd = chebyshev(nx, ny, center.x, center.y);
    // Dentro de la zona no sale de ella; fuera, solo acepta pasos que acerquen
    if (dist <= radius ? nd > radius : nd > dist) continue;
    if (!canStep(nx, ny)) continue;
    return { x: nx, y: ny, heading: h };
  }
  return null;
}
