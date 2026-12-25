// node src/tests/testNeighborView.js — mundo continuo: lo que se ve de los mapas contiguos
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { neighborOffsets, buildNeighborView, startNeighborView } from '../systems/NeighborView.js';
import { readServerSource } from './serverSource.js';

const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill(0));
const maps = {
  c: { layers: { base: grid(10, 8) }, adjacentMaps: { north: 'n', east: 'e' } },
  n: { layers: { base: grid(10, 6) }, adjacentMaps: { south: 'c', east: 'ne' } },
  e: { layers: { base: grid(12, 8) }, adjacentMaps: { west: 'c' } },
  ne: { layers: { base: grid(12, 6) }, adjacentMaps: { west: 'n', south: 'e' } }
};
const getMap = (id) => maps[id];

// Desplazamientos: misma geometría que la llegada (fila 0 de c = fila H-2 del norte)
const off = Object.fromEntries(neighborOffsets('c', getMap).map(o => [o.mapId, [o.dx, o.dy]]));
assert.deepStrictEqual(off, { n: [0, -4], ne: [8, -4], e: [8, 0] });

const players = {
  n: [{ socketId: 'a', username: 'Ana', position: { x: 3, y: 5 } }, // fila H-1 del norte → y=1 en c
      { socketId: 'h', username: 'Oculto', position: { x: 3, y: 4 }, isHidden: true }],
  e: [{ socketId: 'b', username: 'Bea', position: { x: 4, y: 2 } }, // x=12 en c, fuera del mapa
      { socketId: 'far', username: 'Lejos', position: { x: 11, y: 2 } }] // dentro de la banda (16)
};
const npcs = { ne: [{ instanceId: 'w1', npcTypeId: 'wolf', name: 'Lobo', position: { x: 2, y: 1 }, stats: { level: 2 } }] };
const items = { e: [{ dropId: 'd1', itemId: 'GOLD', qty: 5, x: 0, y: 3 }] };
const src = { getMap, playersInMap: (id) => players[id] || [], npcsInMap: (id) => npcs[id] || [], itemsInMap: (id) => items[id] || [] };

const v = buildNeighborView('c', src);
assert.strictEqual(v.map, 'c');
assert.deepStrictEqual(v.players.map(p => [p.username, p.fromMap, p.x, p.y]), [['Ana', 'n', 3, 1], ['Bea', 'e', 12, 2], ['Lejos', 'e', 19, 2]]);
assert.deepStrictEqual(v.npcs.map(n => [n.instanceId, n.fromMap, n.x, n.y, n.level]), [['w1', 'ne', 10, -3, 2]]);
assert.deepStrictEqual(v.items.map(i => [i.dropId, i.x, i.y]), [['d1', 8, 3]]);

// Lo que queda lejos del borde no se envía
const v2 = buildNeighborView('c', src, 4);
assert.deepStrictEqual(v2.players.map(p => p.username), ['Ana', 'Bea']);
// Sin vecinos, vacío
assert.deepStrictEqual(buildNeighborView('zz', src), { map: 'zz', players: [], npcs: [], items: [] });

// Emisión: solo a los mapas con jugadores y solo cuando cambia
const sent = [];
const io = { to: (room) => ({ emit: (ev, data) => sent.push([room, ev, data]) }) };
const connectedPlayers = new Map([['s1', { map: 'c' }]]);
const nv = startNeighborView({ io, connectedPlayers, intervalMs: 1e9, ...src });
nv.tick(); nv.tick();
assert.strictEqual(sent.length, 1);
assert.deepStrictEqual(sent[0].slice(0, 2), ['c', 'neighbor_view']);
players.n[0].position = { x: 4, y: 5 };
nv.tick();
assert.strictEqual(sent.length, 2);
assert.strictEqual(sent[1][2].players[0].x, 4);
const direct = [];
nv.sendTo({ emit: (ev, d) => direct.push([ev, d.map]) }, 'c');
assert.deepStrictEqual(direct, [['neighbor_view', 'c']]);
nv.stop();

// Integración en el servidor: al entrar/cambiar de mapa también se manda
const server = readServerSource();
assert.ok(/startNeighborView\(/.test(server), 'el servidor arranca la vista de mapas contiguos');
assert.ok(/neighborView\.sendTo\(socket, map\)/.test(server));

// Mapas reales: las dos filas de borde compartidas son idénticas en cada par de vecinos
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/maps');
const real = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) real[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
let checked = 0;
for (const [id, m] of Object.entries(real)) {
  const A = m.layers.base;
  for (const dirName of ['south', 'east']) {
    const B = real[m.adjacentMaps?.[dirName]]?.layers?.base;
    if (!B) continue;
    for (let k = 0; k < 2; k++) {
      // Las esquinas 2x2 las comparte también el mapa en diagonal: se quedan como estaban
      const L = dirName === 'south' ? Math.min(A[0].length, B[0].length) : Math.min(A.length, B.length);
      for (let i = 2; i < L - 2; i++) {
        if (dirName === 'south') assert.strictEqual(A[A.length - 2 + k][i], B[k][i], `${id} sur ${i},${k}`);
        else assert.strictEqual(A[i][A[i].length - 2 + k], B[i][k], `${id} este ${i},${k}`);
      }
    }
    checked++;
  }
}
assert.ok(checked > 40, `pares comprobados: ${checked}`);

console.log('✅ testNeighborView OK');
