#!/usr/bin/env node
/**
 * buildWorld.js — Generates the whole Calima world (src/data/maps/*.json).
 *
 * Deterministic (seeded) so the output is stable between runs. The server is the
 * master copy of the maps; pass extra directories to copy the result to the clients:
 *
 *   node src/scripts/buildWorld.js ../calima-online-godot/data/maps ../calima-online/js/world/maps
 *
 * World layout (north is up, every outdoor map is 60x40 and edge exits line up):
 *
 *                                   mountain_peak (end)
 *                                        |
 *                                   mountain_pass_upper ── [mountain_dungeon → mountain_dungeon_deep]
 *                                        |
 *  [lava_tube] ─── volcano_crater ─ mountain_pass_middle
 *                                        |
 *   mountain_city ─ masca_ravine ─ mountain_pass_lower
 *                                        |
 *                                   roque_nublo                  elf_village
 *                                        |                            |
 *                                   dark_forest_north         garajonay_forest
 *                                        |                            |
 *                  [forest_crypt] ─ dark_forest_center ─ dark_forest_east ── [forest_cave]
 *                                        |
 *                                   dark_forest_south
 *                                        |
 *                                   tamadaba_pines
 *                                        |
 *                                   forest_outskirts_1
 *                                        |
 *                    newbie_city ─ training_fields ─ forest_outskirts_2 ─ forest_outskirts_3 ── [bandit_cave]
 *                                                         |
 *   desert_city ─ maspalomas_dunes ─ desert_ruins ─ sunny_coast
 *                                                         ≈ (by sea: needs a boat)
 *                                                    dragon_isle
 *
 * Ullathorpe (newbie_city) is ringed by two levels of farmland (fields_*, see ULLA_FIELDS) to
 * the west, north and south; the southern fields lead down to the desert row and the coast,
 * which sits two rows further south than the drawing above suggests.
 *
 * Intermediate maps between towns are inspired by the Canary Islands: Pinar de Tamadaba,
 * Roque Nublo, Barranco de Masca, Laurisilva de Garajonay and Dunas de Maspalomas.
 *
 * Waystones (teleport portals): newbie_city ⇄ dark_forest_center ⇄ mountain_city,
 * mountain_peak → newbie_city, mountain_dungeon_deep → mountain_peak.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { BONFIRES } from '../data/bonfires.js';
import { QUEST_GIVERS, SIDE_QUESTS } from '../data/sideQuests.js';
import { applyCanaryFlora } from '../data/canaryFlora.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MAPS_DIR = path.join(__dirname, '../data/maps');
const W = 60;
const H = 40;

const T = {
  GRASS: 0, WATER: 1, STONE: 2, TREE: 3, WALL: 4, BUILDING: 5, FLOOR: 6, DUNGEON_WALL: 7, PATH: 8,
  FACADE: 15, SAND: 20, DUNE: 21, MOUNTAIN: 22, ROCK: 23, VOLCANIC_ROCK: 24, LAVA: 25, PALM_TREE: 26, CACTUS: 27,
  SEASHELL: 28, VOLCANO: 29, OBSIDIAN: 30, ASH: 31, PUMICE: 32, GEYSER: 33, DEAD_TREE: 34, CORAL: 35,
  RUINS_WALL: 36, COLUMN: 37, BRIDGE: 38
};
const WALKABLE = new Set([0, 6, 8, 9, 11, 14, 17, 19, 20, 21, 28, 31, 32, 38]);

// Edge exits: 4-tile gaps, identical coordinates on both sides of every border
const EXIT = {
  north: { xs: [28, 29, 30, 31], y: 0 },
  south: { xs: [28, 29, 30, 31], y: H - 1 },
  east: { ys: [18, 19, 20, 21], x: W - 1 },
  west: { ys: [18, 19, 20, 21], x: 0 }
};
const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' };

// ---------------------------------------------------------------- utilities
function rng(seed) {
  let s = 0;
  for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const grid = (v) => Array.from({ length: H }, () => new Array(W).fill(v));
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

function blob(g, cx, cy, r, tile, rand, protect) {
  r = Math.round(r);
  for (let y = cy - r - 1; y <= cy + r + 1; y++) {
    for (let x = cx - r - 1; x <= cx + r + 1; x++) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      const d = Math.hypot(x - cx, y - cy) + rand() * 1.2;
      if (d <= r && !(protect && protect(x, y))) g[y][x] = tile;
    }
  }
}

/** Winding 2-wide road from a to b (L-shaped with random jitter). */
function carveRoad(g, a, b, rand, tile = T.PATH, width = 2) {
  let { x, y } = a;
  const put = (px, py) => {
    for (let oy = 0; oy < width; oy++) {
      for (let ox = 0; ox < width; ox++) {
        const tx = px + ox, ty = py + oy;
        if (!inside(tx, ty)) continue;
        const cur = g[ty][tx];
        if (cur === T.WATER || cur === T.BRIDGE) g[ty][tx] = tile === T.PATH ? T.BRIDGE : tile;
        else g[ty][tx] = tile;
      }
    }
  };
  put(x, y);
  let guard = 0;
  while ((x !== b.x || y !== b.y) && guard++ < 1000) {
    const dx = Math.sign(b.x - x), dy = Math.sign(b.y - y);
    const horizontal = dx !== 0 && (dy === 0 || rand() < Math.abs(b.x - x) / (Math.abs(b.x - x) + Math.abs(b.y - y)));
    if (horizontal) x += dx; else y += dy;
    put(x, y);
  }
}

function clearArea(g, cx, cy, r, tile) {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) g[y][x] = tile;
    }
  }
}

function exitPoint(dir) {
  // Inner point (one step into the map) where the road for that exit ends
  if (dir === 'north') return { x: 29, y: 0 };
  if (dir === 'south') return { x: 29, y: H - 2 };
  if (dir === 'east') return { x: W - 2, y: 19 };
  return { x: 0, y: 19 };
}

function openExits(g, adjacent, tile) {
  for (const [dir, target] of Object.entries(adjacent)) {
    if (!target) continue;
    const e = EXIT[dir];
    if (e.xs) for (const x of e.xs) { g[e.y][x] = tile; g[e.y === 0 ? 1 : H - 2][x] = tile; }
    else for (const y of e.ys) { g[y][e.x] = tile; g[y][e.x === 0 ? 1 : W - 2] = tile; }
  }
}

// ---------------------------------------------------------------- generators
const BIOMES = {
  field: { ground: T.GRASS, border: T.TREE, obstacles: [[T.TREE, 0.05], [T.STONE, 0.015]], ponds: 2, glades: 0 },
  forest: { ground: T.GRASS, border: T.TREE, obstacles: [[T.TREE, 0.22], [T.STONE, 0.01]], ponds: 1, glades: 4 },
  dark_forest: { ground: T.GRASS, border: T.TREE, obstacles: [[T.TREE, 0.3], [T.DEAD_TREE, 0.08]], ponds: 2, glades: 5 },
  mountain: { ground: T.PUMICE, border: T.MOUNTAIN, obstacles: [[T.ROCK, 0.12], [T.MOUNTAIN, 0.1]], ponds: 0, glades: 4, ridges: 3 },
  peak: { ground: T.ASH, border: T.MOUNTAIN, obstacles: [[T.ROCK, 0.1], [T.MOUNTAIN, 0.06]], ponds: 0, glades: 2, ridges: 2 },
  desert: { ground: T.SAND, border: T.CACTUS, obstacles: [[T.CACTUS, 0.035], [T.DUNE, 0.08], [T.ROCK, 0.015]], ponds: 0, glades: 0 },
  volcanic: { ground: T.ASH, border: T.VOLCANIC_ROCK, obstacles: [[T.VOLCANIC_ROCK, 0.06], [T.OBSIDIAN, 0.025], [T.GEYSER, 0.006]], ponds: 0, glades: 0 },
  // Canary Islands inspired biomes
  pine: { ground: T.GRASS, border: T.TREE, obstacles: [[T.TREE, 0.15], [T.ROCK, 0.03], [T.STONE, 0.01]], ponds: 0, glades: 5, ridges: 1 },
  laurel: { ground: T.GRASS, border: T.TREE, obstacles: [[T.TREE, 0.34], [T.STONE, 0.015]], ponds: 0, glades: 6 },
  summit: { ground: T.PUMICE, border: T.MOUNTAIN, obstacles: [[T.ROCK, 0.08], [T.TREE, 0.06], [T.MOUNTAIN, 0.04]], ponds: 1, glades: 3, ridges: 2 }
};

/** Outdoor map: noise obstacles + ponds, then roads joining every point of interest. */
function outdoor(id, def) {
  const rand = rng(id);
  const b = BIOMES[def.biome];
  const g = grid(b.ground);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { g[y][x] = b.border; continue; }
    let r = rand();
    for (const [tile, p] of b.obstacles) { if (r < p) { g[y][x] = tile; break; } r -= p; }
  }
  for (let i = 0; i < (b.ridges || 0); i++) {
    // Rocky ridges that force the path to wind
    const y0 = 6 + Math.floor(rand() * (H - 12));
    const fromLeft = rand() < 0.5;
    const len = 18 + Math.floor(rand() * 16);
    for (let k = 0; k < len; k++) {
      const x = fromLeft ? 1 + k : W - 2 - k;
      for (let t = 0; t < 2; t++) if (inside(x, y0 + t)) g[y0 + t][x] = T.MOUNTAIN;
    }
  }
  for (let i = 0; i < b.ponds; i++) {
    blob(g, 8 + Math.floor(rand() * (W - 16)), 6 + Math.floor(rand() * (H - 12)), 2 + Math.floor(rand() * 3), T.WATER, rand);
  }
  for (let i = 0; i < b.glades; i++) {
    blob(g, 6 + Math.floor(rand() * (W - 12)), 5 + Math.floor(rand() * (H - 10)), 2 + Math.floor(rand() * 3), b.ground, rand);
  }
  return finishOutdoor(g, def, rand, b.ground);
}

/** Beach: meadow to the north, sand with palms, dunes and shells, sea with coral to the south. */
function coast(id, def) {
  const rand = rng(id);
  const g = grid(T.SAND);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const grassLine = 8 + Math.round(Math.sin(x / 7 + 1) * 2);
    const seaLine = 29 + Math.round(Math.sin(x / 5) * 2 + Math.sin(x / 13) * 1.5);
    const r = rand();
    if (y >= seaLine) g[y][x] = y <= seaLine + 2 && r < 0.16 ? T.CORAL : T.WATER;
    else if (y < grassLine) g[y][x] = r < 0.07 ? T.TREE : T.GRASS;
    else if (y < grassLine + 2) g[y][x] = r < 0.5 ? T.GRASS : T.SAND;
    else g[y][x] = r < 0.045 ? T.PALM_TREE : r < 0.075 ? T.SEASHELL : r < 0.09 && y > seaLine - 4 ? T.SEASHELL : T.SAND;
    if (x === 0 || y === 0 || x === W - 1) g[y][x] = y < grassLine ? T.TREE : y < seaLine ? T.PALM_TREE : T.WATER;
  }
  for (let i = 0; i < 4; i++) blob(g, 8 + Math.floor(rand() * (W - 16)), 14 + Math.floor(rand() * 8), 2 + Math.floor(rand() * 2), T.DUNE, rand);
  // Rocky islet with a few palms
  blob(g, 46, 35, 2, T.SAND, rand);
  g[35][46] = T.PALM_TREE; g[34][45] = T.ROCK;
  return finishOutdoor(g, def, rand, T.SAND);
}

/** Island surrounded by sea (reachable only by boat): beach ring, wild meadow and the dragon's ashen lair to the south. */
function island(id, def) {
  const rand = rng(id);
  const g = grid(T.WATER);
  const cx = 30, cy = 23;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const e = Math.hypot((x - cx) / 21, (y - cy) / 13) + (rand() - 0.5) * 0.1;
    const r = rand();
    if (e < 0.75) g[y][x] = r < 0.07 ? T.TREE : r < 0.1 ? T.ROCK : r < 0.12 ? T.DEAD_TREE : T.GRASS;
    else if (e < 1) g[y][x] = r < 0.05 ? T.PALM_TREE : r < 0.09 ? T.SEASHELL : T.SAND;
    else if (e < 1.12 && r < 0.12) g[y][x] = T.CORAL;
  }
  // Dragon's lair: scorched ground ringed by volcanic rock
  blob(g, 30, 30, 5, T.ASH, rand);
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2;
    const x = Math.round(30 + Math.cos(a) * 6), y = Math.round(30 + Math.sin(a) * 4);
    if (inside(x, y) && g[y][x] !== T.WATER) g[y][x] = T.VOLCANIC_ROCK;
  }
  // Open sea lane from the north edge down to the landing beach (sailing route)
  for (let y = 0; y < 11; y++) for (const x of EXIT.north.xs) if (g[y][x] !== T.SAND) g[y][x] = T.WATER;
  return finishOutdoor(g, def, rand, T.GRASS);
}

/** Desert with the remains of an old walled town: broken walls, columns and flagstones. */
function desert(id, def) {
  const g0 = outdoor(id, def);
  const rand = rng(`${id}:ruins`);
  const keep = new Set(poi(def).map(p => `${p.x},${p.y}`));
  for (const [x0, y0, w, h] of def.ruins) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      if (!inside(x, y) || x === 0 || y === 0 || x === W - 1 || y === H - 1) continue;
      const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
      const cur = g0[y][x];
      if (cur === T.PATH || keep.has(`${x},${y}`)) continue;
      // Walls with gaps (collapsed stretches), floor of worn flagstones and sand drifts inside
      if (edge) g0[y][x] = rand() < 0.72 ? T.RUINS_WALL : T.SAND;
      else g0[y][x] = rand() < 0.75 ? T.FLOOR : T.SAND;
    }
    for (const [ox, oy] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) {
      const x = x0 + ox, y = y0 + oy;
      if (g0[y][x] === T.FLOOR && !keep.has(`${x},${y}`)) g0[y][x] = T.COLUMN;
    }
  }
  // Oasis
  blob(g0, 12, 30, 3, T.WATER, rand);
  for (const [x, y] of [[8, 27], [16, 28], [9, 34], [15, 33]]) if (g0[y][x] === T.SAND) g0[y][x] = T.PALM_TREE;
  return g0;
}

/** Volcanic field: ash and pumice, rivers of lava, a smoking cone and geysers. */
function volcanic(id, def) {
  const g0 = outdoor(id, def);
  const rand = rng(`${id}:lava`);
  for (let i = 0; i < 5; i++) blob(g0, 6 + Math.floor(rand() * (W - 12)), 5 + Math.floor(rand() * (H - 10)), 2 + Math.floor(rand() * 2), T.PUMICE, rand);
  // Lava rivers that wind down from the cone
  for (const [sx, sy, dx] of [[def.cone[0] - 2, def.cone[1] + 1, -1], [def.cone[0] + 2, def.cone[1] + 3, 1]]) {
    let x = sx;
    for (let y = sy; y < H - 1; y++) {
      for (let k = 0; k < 2; k++) if (inside(x + k, y) && x + k > 0 && x + k < W - 1) g0[y][x + k] = T.LAVA;
      if (rand() < 0.45) x += dx * (rand() < 0.8 ? 1 : -1);
    }
  }
  // Cone: crater surrounded by basalt and obsidian
  const [cx, cy] = def.cone;
  for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 5; x <= cx + 5; x++) {
    const d = Math.hypot((x - cx) / 4, (y - cy) / 3);
    // Massif of rock (drawn as mountain with cliffs), scattered basalt and obsidian at its foot
    if (d <= 0.8) g0[y][x] = T.MOUNTAIN;
    else if (d <= 1.15 && rand() < 0.4) g0[y][x] = rand() < 0.5 ? T.OBSIDIAN : T.VOLCANIC_ROCK;
  }
  // Crater lake of lava on top, small smoking vents around the foot
  for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0]]) g0[cy + oy][cx + ox] = T.LAVA;
  for (const [ox, oy] of [[-7, 3], [7, -2], [3, 6]]) if (inside(cx + ox, cy + oy) && g0[cy + oy][cx + ox] !== T.PATH) g0[cy + oy][cx + ox] = T.VOLCANO;
  // Roads cross the lava over cooled basalt: carve them again over the rivers
  const hub = def.hub || { x: 29, y: 19 };
  for (const dir of Object.keys(def.adjacent)) carveRoad(g0, hub, exitPoint(dir), rand);
  for (const p of poi(def)) carveRoad(g0, hub, { x: p.x, y: p.y }, rand);
  return g0;
}

/** Canary pine forest (Tamadaba): pines and rocks, cliffs falling to the sea on the west side. */
function pines(id, def) {
  const g = outdoor(id, def);
  const rand = rng(`${id}:cliffs`);
  for (let y = 1; y < H - 1; y++) {
    const sea = 3 + Math.round(Math.sin(y / 4) * 1.2 + rand() * 0.8);
    for (let x = 1; x <= sea + 1; x++) if (g[y][x] !== T.PATH) g[y][x] = x <= sea ? T.WATER : T.ROCK;
  }
  for (let y = 0; y < H; y++) g[y][0] = T.WATER;
  return g;
}

/** Laurel forest (Garajonay): very dense, damp woods crossed by a winding stream. */
function laurel(id, def) {
  const rand = rng(`${id}:stream`);
  const b = BIOMES[def.biome];
  const g = grid(b.ground);
  const base = outdoor(id, def);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y][x] = base[y][x] === T.PATH ? b.ground : base[y][x];
  let y = 8 + Math.floor(rand() * 4);
  for (let x = 1; x < W - 1; x++) {
    for (let k = 0; k < 2; k++) if (y + k > 0 && y + k < H - 1) g[y + k][x] = T.WATER;
    if (rand() < 0.35) y = Math.max(4, Math.min(H - 6, y + (rand() < 0.45 ? -1 : 1)));
  }
  // Mossy rock (Roque de Agando) in a clearing
  blob(g, 44, 28, 3, b.ground, rand);
  for (const [ox, oy] of [[0, 0], [1, 0], [0, -1], [1, -1]]) g[28 + oy][44 + ox] = T.MOUNTAIN;
  return finishOutdoor(g, def, rand, b.ground);
}

/** Summit (Roque Nublo): rocky plateau with pines, a reservoir and the great rock monolith. */
function summit(id, def) {
  const rand = rng(`${id}:roque`);
  const g = outdoor(id, def);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === T.PATH) g[y][x] = T.PUMICE; else if (g[y][x] === T.BRIDGE) g[y][x] = T.WATER;
  for (const [cx, cy, rx, ry] of [[42, 9, 3, 4], [14, 29, 2, 2]]) {
    for (let y = cy - ry - 2; y <= cy + ry + 2; y++) for (let x = cx - rx - 2; x <= cx + rx + 2; x++) {
      if (!inside(x, y) || x === 0 || y === 0 || x === W - 1 || y === H - 1) continue;
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (d <= 1) g[y][x] = T.MOUNTAIN;
      else if (d <= 1.6) g[y][x] = rand() < 0.35 ? T.ROCK : T.ASH;
    }
  }
  return finishOutdoor(g, def, rand, T.PUMICE);
}

/** Deep ravine (Masca): sheer walls north and south, a stream and palms along the floor. */
function ravine(id, def) {
  const rand = rng(id);
  const g = grid(T.MOUNTAIN);
  for (let x = 1; x < W - 1; x++) {
    const top = 12 + Math.round(Math.sin(x / 6) * 3 + rand());
    const bottom = 27 + Math.round(Math.sin(x / 5 + 2) * 3 + rand());
    for (let y = 1; y < H - 1; y++) {
      const r = rand();
      if (y > top && y < bottom) g[y][x] = r < 0.04 ? T.PALM_TREE : r < 0.08 ? T.ROCK : T.PUMICE;
      else if (y === top || y === bottom) g[y][x] = r < 0.6 ? T.ROCK : T.MOUNTAIN;
      else g[y][x] = r < 0.12 ? T.ROCK : T.MOUNTAIN;
    }
  }
  // Stream winding along the floor of the ravine
  let y = 23;
  for (let x = 1; x < W - 1; x++) {
    if (g[y][x] !== T.MOUNTAIN) g[y][x] = T.WATER;
    if (rand() < 0.3) y = Math.max(17, Math.min(25, y + (rand() < 0.5 ? -1 : 1)));
  }
  // Hamlet of Masca: a few stone houses on the slope
  for (const [x0, y0, w, h] of def.houses || []) {
    for (let yy = y0; yy < y0 + h; yy++) for (let xx = x0; xx < x0 + w; xx++) g[yy][xx] = yy === y0 + h - 1 ? T.FACADE : T.BUILDING;
  }
  return finishOutdoor(g, def, rand, T.PUMICE);
}

/** Dunes (Maspalomas): waves of sand, a palm-fringed lagoon and the lighthouse by the sea. */
function dunes(id, def) {
  const rand = rng(id);
  const g = grid(T.SAND);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const seaLine = 33 + Math.round(Math.sin(x / 6) * 1.5);
    const r = rand();
    if (y >= seaLine) g[y][x] = y <= seaLine + 1 && r < 0.12 ? T.CORAL : T.WATER;
    else if (Math.sin(x / 3.5 + y / 2.2 + Math.sin(y / 5) * 2) > 0.55) g[y][x] = r < 0.85 ? T.DUNE : T.SAND;
    else g[y][x] = r < 0.012 ? T.CACTUS : r < 0.03 ? T.SEASHELL : T.SAND;
    if ((x === 0 || x === W - 1 || y === 0) && y < seaLine) g[y][x] = T.CACTUS;
  }
  // La Charca: lagoon ringed by palms
  blob(g, 16, 10, 3, T.WATER, rand);
  for (const [x, yy] of [[11, 8], [21, 8], [12, 13], [20, 13], [16, 5], [10, 11], [22, 11]]) g[yy][x] = T.PALM_TREE;
  // Lighthouse on a stone platform
  clearArea(g, 50, 29, 2, T.FLOOR);
  g[29][50] = T.COLUMN;
  return finishOutdoor(g, def, rand, T.SAND);
}

/**
 * Small walled town: plaza, buildings and roads to the gates. `def.style` changes the look
 * (mountain_city: grass and stone walls; desert_city: sand, ruin walls, palms and an oasis;
 * elf_village: meadow ringed by trees, groves and a pond).
 */
const TOWN_STYLES = {
  stone: { ground: T.GRASS, wall: T.WALL, plaza: T.FLOOR },
  desert: { ground: T.SAND, wall: T.RUINS_WALL, plaza: T.FLOOR, scatter: [[T.PALM_TREE, 0.02]], pond: [12, 19, 2, T.PALM_TREE] },
  elven: { ground: T.GRASS, wall: T.TREE, plaza: T.GRASS, scatter: [[T.TREE, 0.05]], pond: [48, 19, 2, T.TREE] }
};
function town(id, def) {
  const rand = rng(id);
  const st = TOWN_STYLES[def.style || 'stone'];
  const g = grid(st.ground);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { g[y][x] = st.wall; continue; }
    if (!st.scatter) continue;
    let r = rand();
    for (const [tile, p] of st.scatter) { if (r < p) { g[y][x] = tile; break; } r -= p; }
  }
  // Buildings (solid blocks with a facade row)
  const houses = def.houses || [[5, 4, 10, 6], [20, 4, 9, 5], [40, 4, 12, 6], [5, 28, 10, 7], [22, 29, 8, 6], [40, 28, 12, 7]];
  for (const [x0, y0, w, h] of houses) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y][x] = y === y0 + h - 1 ? T.FACADE : T.BUILDING;
  }
  if (st.pond) {
    // Oasis / pond with a ring of palms or trees
    const [px, py, pr, ring] = st.pond;
    blob(g, px, py, pr, T.WATER, rand);
    for (const [ox, oy] of [[-pr - 1, -pr], [pr + 1, -pr], [-pr - 1, pr], [pr + 1, pr]]) g[py + oy][px + ox] = ring;
  }
  // Plaza
  clearArea(g, 30, 19, 6, st.plaza);
  g[19][30] = T.STONE; // fountain/monument
  return finishOutdoor(g, def, rand, st.ground);
}

function finishOutdoor(g, def, rand, ground) {
  const hub = def.hub || { x: 29, y: 19 };
  clearArea(g, hub.x, hub.y, 2, g[hub.y][hub.x] === T.FLOOR ? T.FLOOR : T.PATH);
  for (const dir of Object.keys(def.adjacent)) carveRoad(g, hub, exitPoint(dir), rand);
  openExits(g, def.adjacent, T.PATH);
  for (const p of poi(def)) {
    carveRoad(g, hub, { x: p.x, y: p.y }, rand);
    clearArea(g, p.x, p.y, 1, T.PATH);
  }
  return g;
}

/** Points of interest that must be reachable: portals (+ arrival tile), NPCs, treasures, spawn. */
function poi(def) {
  const pts = [];
  for (const p of def.portals || []) pts.push({ x: p.x, y: p.y });
  for (const n of def.npcs || []) pts.push({ x: n.x, y: n.y });
  for (const t of def.treasures || []) pts.push({ x: t.x, y: t.y });
  if (def.spawn) pts.push(def.spawn);
  return pts;
}

/** Underground map (cave or dungeon): rooms joined in order by corridors. */
function underground(id, def) {
  const rand = rng(id);
  const cave = def.kind === 'cave';
  const wall = def.tube ? T.VOLCANIC_ROCK : cave ? T.MOUNTAIN : T.DUNGEON_WALL;
  const floor = cave ? T.ASH : T.FLOOR;
  const g = grid(wall);
  const rooms = def.rooms; // [{x,y,w,h}] centre-based, in path order
  for (const r of rooms) {
    if (cave) blob(g, r.x, r.y, Math.max(2, Math.min(r.w, r.h) / 2 + 1), floor, rand);
    else for (let y = r.y - (r.h >> 1); y <= r.y + (r.h >> 1); y++) for (let x = r.x - (r.w >> 1); x <= r.x + (r.w >> 1); x++) if (x > 0 && y > 0 && x < W - 1 && y < H - 1) g[y][x] = floor;
    if (!cave && r.w >= 9 && r.h >= 7) {
      // Columns in the corners of the big halls
      for (const [ox, oy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) g[r.y + oy][r.x + ox] = T.COLUMN;
    }
  }
  for (let i = 1; i < rooms.length; i++) carveRoad(g, rooms[i - 1], rooms[i], rand, floor, cave ? 3 : 2);
  for (const extra of def.links || []) carveRoad(g, rooms[extra[0]], rooms[extra[1]], rand, floor, 2);
  for (const p of poi(def)) clearArea(g, p.x, p.y, 1, floor);
  if (!cave) for (const r of rooms) for (const [ox, oy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    if (r.w >= 9 && r.h >= 7 && !poi(def).some(p => Math.abs(p.x - r.x - ox) <= 1 && Math.abs(p.y - r.y - oy) <= 1)) g[r.y + oy][r.x + ox] = T.COLUMN;
  }
  // Lava tube: lava seeps along the walls (only wall tiles change, so paths stay open)
  if (def.tube) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (g[y][x] !== wall) continue;
    const nearFloor = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy][x + dx] === floor);
    if (nearFloor && rand() < 0.14) g[y][x] = T.LAVA;
    else if (nearFloor && rand() < 0.08) g[y][x] = T.OBSIDIAN;
  }
  // Keep the outer frame solid
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x === 0 || y === 0 || x === W - 1 || y === H - 1) g[y][x] = wall;
  return g;
}

/**
 * Farmland around Ullathorpe: open meadow with a few trees, ponds and farm plots
 * (ploughed furrows ringed by hedges with gaps) so it reads as cultivated countryside.
 * Optional variety: `woods` ('full' | 'north' | 'east') grows clumps of woodland,
 * `coast` ('west' | 'east') opens a bay to the sea (`cliffs` turns the shore into rocks with
 * a sandy cove) and `stream` runs a brook across the map (roads cross it on bridges).
 */
function farmland(id, def) {
  const rand = rng(id);
  const g = grid(T.GRASS);
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  // Woodland: smooth sine noise gives clumps and clearings instead of scattered trees
  const vrand = rng(`${id}:variety`); // separate stream so plain farmland keeps its layout
  const ph = Array.from({ length: 6 }, () => vrand() * Math.PI * 2);
  const noise = (x, y) => (Math.sin(x / 4.1 + ph[0]) * Math.cos(y / 3.7 + ph[1]) + Math.sin((x + y) / 6.3 + ph[2]) * 0.6 +
    Math.cos((x - y) / 5.1 + ph[3]) * 0.4 + Math.sin(x / 1.9 + ph[4]) * Math.sin(y / 2.3 + ph[5]) * 0.3) / 2.3 * 0.5 + 0.5;
  const woodsMask = (x, y) => def.woods === 'full' ? 1 : def.woods === 'north' ? clamp01((H * 0.5 - y) / 7)
    : def.woods === 'east' ? clamp01((x - W * 0.5) / 8) : 0;
  // Coast: a bay that is deepest mid-map and closes towards the top and bottom edges
  const shore = (y) => 1 + 11 * Math.sin(Math.PI * y / (H - 1)) ** 0.7 + Math.sin(y / 2.7 + ph[0]) * 1.2 + Math.sin(y / 6 + ph[1]);
  const fromSea = (x, y) => def.coast ? (def.coast === 'west' ? x : W - 1 - x) - shore(y) : 99; // <0: sea
  // Brook: wavy band south of the crossroads (kept clear of farm plots)
  const hubY = (def.hub || { y: 19 }).y;
  const brookY = hubY + 6 + Math.floor(vrand() * 4);
  const brook = (x) => Math.round(brookY + Math.sin(x / 6 + ph[2]) * 2.5 + Math.sin(x / 2.5) * 0.6);
  const reserved = (x, y) => woodsMask(x, y) > 0.25 || fromSea(x, y) < 6 || (def.stream && y >= brook(x) - 2 && y <= brook(x) + 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { g[y][x] = T.TREE; continue; }
    const r = rand();
    const m = woodsMask(x, y);
    const n = noise(x, y);
    if (m > 0 && n * m > 0.5) g[y][x] = r < 0.78 ? T.TREE : r < 0.82 ? T.STONE : T.GRASS; // thicket
    else if (m > 0 && r < m * 0.22 * n + 0.02) g[y][x] = T.TREE; // scattered trees around the clumps
    else g[y][x] = r < 0.025 ? T.TREE : r < 0.035 ? T.STONE : T.GRASS;
  }
  const hub = def.hub || { x: 29, y: 19 };
  const keep = poi(def);
  const clash = (x0, y0, w, h) => Math.abs(x0 + w / 2 - hub.x) < w / 2 + 4 && Math.abs(y0 + h / 2 - hub.y) < h / 2 + 4 ||
    keep.some(p => p.x >= x0 - 2 && p.x <= x0 + w + 1 && p.y >= y0 - 2 && p.y <= y0 + h + 1) ||
    Array.from({ length: w * h }, (_, i) => [x0 + (i % w), y0 + Math.floor(i / w)]).some(([x, y]) => reserved(x, y));
  // Up to one plot per quadrant, away from the crossroads, the points of interest, the woods and the shore
  for (const [qx, qy] of [[3, 3], [33, 3], [3, 23], [33, 23]]) {
    if (rand() < 0.2) continue;
    const w = 12 + Math.floor(rand() * 10), h = 7 + Math.floor(rand() * 5);
    const x0 = qx + Math.floor(rand() * (24 - w)), y0 = qy + Math.floor(rand() * (14 - h));
    if (clash(x0, y0, w, h)) continue;
    const vertical = rand() < 0.5;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
      if (edge) g[y][x] = rand() < 0.8 ? T.TREE : T.GRASS; // hedge with gaps
      else g[y][x] = ((vertical ? x - x0 : y - y0) % 2) ? T.PATH : T.GRASS; // furrows
    }
    // Field gate in the middle of the side facing the crossroads
    const gx = x0 + (w >> 1), gy = y0 + (h >> 1);
    if (y0 > hub.y) { g[y0][gx] = T.GRASS; g[y0][gx + 1] = T.GRASS; } else { g[y0 + h - 1][gx] = T.GRASS; g[y0 + h - 1][gx + 1] = T.GRASS; }
    if (x0 > hub.x) g[gy][x0] = T.GRASS; else g[gy][x0 + w - 1] = T.GRASS;
  }
  if (def.coast) {
    // Sea with reefs, then a beach (or cliffs with a small sandy cove), then dune grass into the meadow
    const coveY = 12 + Math.floor(rand() * 16);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = fromSea(x, y);
      if (d > 4.5) continue;
      const r = rand();
      const cove = Math.abs(y - coveY) < 4;
      if (d < 0) g[y][x] = d > -2.5 && r < 0.1 ? (def.cliffs ? T.ROCK : T.CORAL) : T.WATER;
      else if (def.cliffs && !cove) g[y][x] = d < 2 ? (r < 0.85 ? T.ROCK : T.STONE) : d < 3 ? (r < 0.35 ? T.ROCK : T.GRASS) : g[y][x];
      else if (d < 3) g[y][x] = r < 0.05 ? T.PALM_TREE : r < 0.1 ? T.SEASHELL : T.SAND;
      else g[y][x] = r < 0.5 ? T.SAND : (g[y][x] === T.TREE ? T.PALM_TREE : T.GRASS);
    }
    // Keep the frame solid (palms on the beach) so the shore never opens a stray edge exit
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && WALKABLE.has(g[y][x])) g[y][x] = g[y][x] === T.GRASS ? T.TREE : T.PALM_TREE;
    }
  }
  if (def.stream) {
    // Brook from the west edge to the east edge, south of the crossroads, with trees on its banks
    for (let x = 1; x < W - 1; x++) {
      const yc = brook(x);
      for (let y = yc; y < yc + 2; y++) if (inside(x, y) && y < H - 1) g[y][x] = T.WATER;
      for (const by of [yc - 1, yc + 2]) if (by > 0 && by < H - 1 && rand() < 0.12) g[by][x] = T.TREE;
    }
  }
  for (let i = 0; i < (def.ponds ?? 1); i++) {
    const px = 8 + Math.floor(rand() * (W - 16)), py = 6 + Math.floor(rand() * (H - 12));
    if ((Math.abs(px - hub.x) > 6 || Math.abs(py - hub.y) > 5) && fromSea(px, py) > 8) blob(g, px, py, 2 + Math.floor(rand() * 2), T.WATER, rand);
  }
  return finishOutdoor(g, def, rand, T.GRASS);
}

// ---------------------------------------------------------------- world data
const enemies = (spawnAreas, types) => ({ enabled: true, types: types.map(([type, count, minLevel, maxLevel]) => ({ type, count, minLevel, maxLevel })), spawnAreas, respawnTime: 180000 });
const portal = (x, y, targetMap, targetX, targetY, name) => ({ x, y, targetMap, targetX, targetY, name });
const chest = (x, y, contents) => ({ x, y, type: 'chest', contents });

const WAY = '🌀 Piedra de viaje';

const WORLD = {
  training_fields: {
    name: '🏞️ Campos de Entrenamiento', description: 'Praderas al este de Ullathorpe. Niveles 1-4.', type: 'field', biome: 'field',
    pos: [4, 10], adjacent: { west: 'newbie_city', north: 'forest_outskirts_1', east: 'forest_outskirts_2', south: 'fields_brook' },
    spawn: { x: 3, y: 19 },
    npcs: [{ type: 'training_master', x: 24, y: 14, name: 'Maestro de Armas' }],
    enemies: enemies('field', [['slime', 8, 1, 3], ['goblin', 5, 2, 4]])
  },
  forest_outskirts_2: {
    name: '🌲 Linde del Bosque', description: 'Bosque claro con limos y lobos jóvenes. Niveles 2-5.', type: 'forest', biome: 'forest',
    pos: [5, 10], adjacent: { west: 'training_fields', east: 'forest_outskirts_3', south: 'fields_east_pasture' },
    enemies: enemies('forest', [['slime', 6, 2, 4], ['wolf', 4, 3, 5]])
  },
  forest_outskirts_3: {
    name: '🌲 Bosque de los Bandidos', description: 'El bosque se cierra; los bandidos se esconden en una cueva. Niveles 4-7.', type: 'forest', biome: 'forest',
    pos: [6, 10], adjacent: { west: 'forest_outskirts_2' },
    portals: [portal(48, 10, 'bandit_cave', 8, 33, '🕳️ Cueva de los Bandidos')],
    enemies: enemies('forest', [['wolf', 6, 4, 7], ['goblin', 5, 4, 7]])
  },
  bandit_cave: {
    name: '🕳️ Cueva de los Bandidos', description: 'Primera cueva: goblins, murciélagos y el botín de los bandidos. Niveles 6-9.', type: 'dungeon', kind: 'cave',
    pos: [6, 11], adjacent: {}, spawn: { x: 8, y: 33 },
    rooms: [{ x: 8, y: 32, w: 6, h: 6 }, { x: 20, y: 26, w: 8, h: 6 }, { x: 18, y: 12, w: 8, h: 7 }, { x: 36, y: 16, w: 9, h: 7 }, { x: 50, y: 28, w: 9, h: 8 }],
    links: [[1, 3]],
    portals: [portal(8, 35, 'forest_outskirts_3', 48, 11, '🌲 Salida al bosque')],
    treasures: [chest(52, 27, [{ type: 'gold', quantity: 120 }, { type: 'consumable', id: 'health_potion', quantity: 3 }])],
    enemies: enemies('dungeon', [['goblin', 8, 6, 9], ['bat', 6, 6, 8]])
  },
  forest_outskirts_1: {
    name: '🌲 Sendero del Norte', description: 'Camino forestal hacia el Bosque Oscuro. Niveles 3-6.', type: 'forest', biome: 'forest',
    pos: [4, 9], adjacent: { south: 'training_fields', north: 'tamadaba_pines', west: 'fields_north' },
    enemies: enemies('forest', [['slime', 6, 3, 5], ['wolf', 6, 4, 6], ['spider', 4, 4, 6]])
  },
  dark_forest_south: {
    name: '🌲🌑 Bosque Oscuro (Sur)', description: 'La luz apenas atraviesa las copas. Niveles 7-10.', type: 'forest', biome: 'dark_forest',
    pos: [4, 7], adjacent: { south: 'tamadaba_pines', north: 'dark_forest_center' },
    enemies: enemies('forest', [['wolf', 8, 7, 10], ['spider', 6, 7, 10]])
  },
  dark_forest_center: {
    name: '🌲🌑 Claro del Ermitaño', description: 'Campamento seguro en el corazón del Bosque Oscuro, con piedra de viaje. Niveles 9-12.', type: 'forest', biome: 'dark_forest',
    pos: [4, 6], adjacent: { south: 'dark_forest_south', north: 'dark_forest_north', east: 'dark_forest_east' },
    spawn: { x: 30, y: 22 },
    npcs: [
      { type: 'guide', x: 26, y: 16, name: 'Guía del Bosque' },
      { type: 'priest', x: 33, y: 16, name: 'Ermitaño Sanador', dialogue: { greeting: 'La luz también llega al bosque. ¿Necesitas volver a la vida?' } }
    ],
    portals: [
      portal(27, 23, 'newbie_city', 26, 26, `${WAY}: Ullathorpe`),
      portal(32, 23, 'mountain_city', 28, 25, `${WAY}: Piedra Alta`),
      portal(8, 8, 'forest_crypt', 8, 33, '⚰️ Cripta Olvidada')
    ],
    treasures: [chest(50, 32, [{ type: 'gold', quantity: 150 }, { type: 'consumable', id: 'health_potion', quantity: 2 }])],
    enemies: enemies('forest', [['wolf', 6, 9, 12], ['spider', 6, 9, 12], ['bear', 4, 10, 12]])
  },
  forest_crypt: {
    name: '⚰️ Cripta Olvidada', description: 'Mazmorra bajo el bosque: pasillos de piedra y no muertos. Niveles 12-16.', type: 'dungeon', kind: 'dungeon',
    pos: [3, 6], adjacent: {}, spawn: { x: 8, y: 33 },
    rooms: [{ x: 8, y: 32, w: 7, h: 7 }, { x: 8, y: 14, w: 7, h: 9 }, { x: 24, y: 8, w: 11, h: 7 }, { x: 28, y: 24, w: 11, h: 9 }, { x: 46, y: 12, w: 9, h: 9 }, { x: 48, y: 31, w: 13, h: 9 }],
    links: [[0, 3]],
    portals: [portal(8, 35, 'dark_forest_center', 8, 9, '🌲 Subir al bosque')],
    treasures: [chest(52, 31, [{ type: 'gold', quantity: 300 }, { type: 'consumable', id: 'mana_potion', quantity: 3 }])],
    enemies: enemies('dungeon', [['orc', 6, 12, 15], ['cave_troll', 3, 14, 16], ['bat', 6, 12, 14]])
  },
  dark_forest_east: {
    name: '🌲🌑 Bosque Oscuro (Este)', description: 'Telarañas por todas partes; al fondo, la entrada a una cueva. Niveles 10-13.', type: 'forest', biome: 'dark_forest',
    pos: [5, 6], adjacent: { west: 'dark_forest_center', north: 'garajonay_forest' },
    portals: [portal(50, 30, 'forest_cave', 30, 34, '🕳️ Cueva de las Arañas')],
    enemies: enemies('forest', [['wolf', 6, 10, 13], ['spider', 8, 10, 13], ['monoloco', 4, 11, 13]])
  },
  forest_cave: {
    name: '🕳️ Cueva de las Arañas', description: 'Cueva húmeda llena de arañas gigantes. Niveles 11-14.', type: 'dungeon', kind: 'cave',
    pos: [6, 6], adjacent: {}, spawn: { x: 30, y: 34 },
    rooms: [{ x: 30, y: 33, w: 7, h: 6 }, { x: 14, y: 26, w: 9, h: 8 }, { x: 12, y: 9, w: 8, h: 7 }, { x: 30, y: 14, w: 10, h: 8 }, { x: 48, y: 9, w: 8, h: 7 }, { x: 47, y: 27, w: 10, h: 8 }],
    links: [[0, 3]],
    portals: [portal(30, 36, 'dark_forest_east', 50, 31, '🌲 Salida al bosque')],
    treasures: [chest(48, 8, [{ type: 'gold', quantity: 200 }, { type: 'consumable', id: 'health_potion', quantity: 3 }])],
    enemies: enemies('dungeon', [['spider', 10, 11, 14], ['bat', 8, 11, 13], ['cave_troll', 2, 13, 14]])
  },
  dark_forest_north: {
    name: '🌲🌑 Bosque Oscuro (Norte)', description: 'El bosque se abre hacia las montañas. Niveles 12-15.', type: 'forest', biome: 'dark_forest',
    pos: [4, 5], adjacent: { south: 'dark_forest_center', north: 'roque_nublo' },
    enemies: enemies('forest', [['wolf', 6, 12, 15], ['bear', 5, 12, 15], ['spider', 5, 12, 14]])
  },
  mountain_pass_lower: {
    name: '⛰️ Paso de Montaña Inferior', description: 'Inicio del ascenso; al oeste, el Barranco de Masca baja hacia Piedra Alta. Niveles 15-18.', type: 'mountain', biome: 'mountain',
    pos: [4, 3], adjacent: { south: 'roque_nublo', north: 'mountain_pass_middle', west: 'masca_ravine' },
    npcs: [{ type: 'merchant', x: 22, y: 24, name: 'Mercader de Montaña' }],
    enemies: enemies('mountain', [['mountain_goat', 8, 15, 18], ['orc', 6, 15, 18], ['troll', 2, 17, 18]])
  },
  mountain_city: {
    name: '⛰️🏘️ Ciudad de Piedra Alta', description: 'Ciudad fortificada y refugio antes de la cumbre, con piedra de viaje.', type: 'city', safeZone: true, town: true,
    pos: [2, 3], adjacent: { east: 'masca_ravine' },
    spawn: { x: 30, y: 25 }, hub: { x: 30, y: 19 },
    npcs: [
      { type: 'merchant', x: 15, y: 20, name: 'Mercader de Piedra', dialogue: { greeting: 'Provisiones para la subida, ¡a buen precio!' } },
      { type: 'blacksmith', x: 10, y: 15, name: 'Herrero de Montaña', dialogue: { greeting: 'El acero de la montaña no se rompe.' } },
      { type: 'banker', x: 34, y: 20, name: 'Banquero Brann', dialogue: { greeting: 'Bóvedas de piedra maciza. Lo que guardes aquí lo recoges en cualquier ciudad.' } },
      { type: 'priest', x: 30, y: 20, name: 'Clérigo Alpino', dialogue: { greeting: 'Que la luz te guíe. ¿Buscas resucitar?' } },
      { type: 'guard', x: 57, y: 20, name: 'Guardia de Piedra Alta', dialogue: { greeting: 'Nadie causa problemas en Piedra Alta.' } },
      { type: 'guide', x: 45, y: 15, name: 'Guía de Montaña', dialogue: { greeting: 'La cumbre está al norte del paso. La mazmorra, en el paso alto.' } }
    ],
    portals: [
      portal(27, 26, 'newbie_city', 26, 26, `${WAY}: Ullathorpe`),
      portal(33, 26, 'dark_forest_center', 28, 24, `${WAY}: Claro del Ermitaño`)
    ],
    enemies: { enabled: false }
  },
  desert_city: {
    name: '🏜️🏘️ Ciudad de Arenaria', description: 'Ciudad amurallada junto a un oasis, al oeste de las ruinas. Cimitarras, bronce y el bazar de los mineros.', type: 'city', safeZone: true, town: true, style: 'desert',
    pos: [2, 13], adjacent: { east: 'maspalomas_dunes', north: 'fields_arenaria' },
    spawn: { x: 30, y: 25 }, hub: { x: 30, y: 19 },
    npcs: [
      { type: 'armorer_arenaria', x: 10, y: 12, name: 'Armero Zahir', dialogue: { greeting: 'El acero curvo de Arenaria corta hasta el viento.' } },
      { type: 'merchant_arenaria', x: 24, y: 12, name: 'Bazar de Yasmina', dialogue: { greeting: '¡Pasa, pasa! Picos, carbón y mineral para los mineros del desierto.' } },
      { type: 'banker', x: 38, y: 22, name: 'Banquero Harun', dialogue: { greeting: 'Tu oro y tus mercancías, a salvo de la arena. El banco es el mismo en todas las ciudades.' } },
      { type: 'priest', x: 34, y: 22, name: 'Sacerdote del Oasis', dialogue: { greeting: 'El agua del oasis y la luz devuelven la vida. ¿Necesitas resucitar?' } },
      { type: 'guard', x: 57, y: 22, name: 'Guardia de Arenaria', dialogue: { greeting: 'Arenaria es tierra de paz. Guarda tu arma.' } },
      { type: 'guide', x: 45, y: 13, name: 'Guía del Desierto', dialogue: { greeting: 'Las ruinas están al este. Zahir y Yasmina venden lo que no hallarás en otras ciudades.' } }
    ],
    portals: [portal(27, 26, 'newbie_city', 26, 26, `${WAY}: Ullathorpe`)],
    enemies: { enabled: false }
  },
  elf_village: {
    name: '🌳🏘️ Aldea Élfica de Sylvaran', description: 'Aldea élfica oculta al norte del Bosque Oscuro. Arcos largos, capas élficas y madera noble.', type: 'city', safeZone: true, town: true, style: 'elven',
    pos: [5, 4], adjacent: { south: 'garajonay_forest', east: 'fairy_glade' },
    spawn: { x: 30, y: 25 }, hub: { x: 30, y: 19 },
    houses: [[5, 4, 8, 5], [20, 4, 8, 4], [40, 4, 10, 5], [6, 29, 8, 5], [40, 29, 9, 5]],
    npcs: [
      { type: 'bowyer_sylvaran', x: 9, y: 12, name: 'Arquera Lúthien', dialogue: { greeting: 'Bienvenido a Sylvaran. Nuestros arcos no fallan.' } },
      { type: 'druid_sylvaran', x: 24, y: 11, name: 'Druida Elarion', dialogue: { greeting: 'Las hojas susurraban que vendrías.' } },
      { type: 'banker', x: 38, y: 22, name: 'Banquera Nimloth', dialogue: { greeting: 'Guardamos tus bienes entre raíces. Recógelos en cualquier ciudad.' } },
      { type: 'priest', x: 34, y: 22, name: 'Sanadora Élfica', dialogue: { greeting: 'El bosque cura a quien lo respeta. ¿Necesitas resucitar?' } },
      { type: 'guard', x: 33, y: 36, name: 'Centinela Élfico', dialogue: { greeting: 'Los humanos son bienvenidos mientras respeten el bosque.' } },
      { type: 'guide', x: 44, y: 13, name: 'Guía Élfico', dialogue: { greeting: 'Lúthien y Elarion venden objetos que solo los elfos saben hacer.' } }
    ],
    portals: [portal(33, 25, 'fairy_glade', 30, 35, '🧚 Piedra de viaje: Claro de las Hadas'), portal(27, 26, 'dark_forest_center', 28, 24, `${WAY}: Claro del Ermitaño`)],
    enemies: { enabled: false }
  },
  mountain_pass_middle: {
    name: '⛰️ Paso de Montaña Medio', description: 'Desfiladeros entre crestas de roca. Niveles 17-20.', type: 'mountain', biome: 'mountain',
    pos: [4, 2], adjacent: { south: 'mountain_pass_lower', north: 'mountain_pass_upper', west: 'volcano_crater' },
    enemies: enemies('mountain', [['mountain_goat', 6, 17, 20], ['orc', 6, 17, 20], ['troll', 3, 18, 20]])
  },
  mountain_pass_upper: {
    name: '⛰️ Paso de Montaña Alto', description: 'Nieve, gigantes y la entrada a la mazmorra. Niveles 19-22.', type: 'mountain', biome: 'mountain',
    pos: [4, 1], adjacent: { south: 'mountain_pass_middle', north: 'mountain_peak' },
    portals: [portal(48, 12, 'mountain_dungeon', 8, 33, '🏰 Mazmorra de la Montaña')],
    enemies: enemies('mountain', [['orc', 6, 19, 22], ['troll', 4, 19, 22], ['mountain_giant', 1, 21, 22]])
  },
  mountain_dungeon: {
    name: '🏰 Mazmorra de la Montaña', description: 'Fortaleza excavada en la roca. Niveles 21-25.', type: 'dungeon', kind: 'dungeon',
    pos: [5, 1], adjacent: {}, spawn: { x: 8, y: 33 },
    rooms: [{ x: 8, y: 32, w: 7, h: 7 }, { x: 22, y: 30, w: 11, h: 9 }, { x: 20, y: 12, w: 13, h: 9 }, { x: 38, y: 8, w: 9, h: 7 }, { x: 40, y: 24, w: 9, h: 9 }, { x: 52, y: 32, w: 9, h: 7 }],
    links: [[1, 4]],
    portals: [
      portal(8, 35, 'mountain_pass_upper', 48, 13, '⛰️ Salida al paso'),
      portal(53, 32, 'mountain_dungeon_deep', 52, 8, '⬇️ Escaleras a las profundidades')
    ],
    enemies: enemies('dungeon', [['mountain_troll', 6, 21, 24], ['cave_golem', 4, 22, 25]])
  },
  mountain_dungeon_deep: {
    name: '🔥 Profundidades de la Montaña', description: 'El nivel más profundo, guardado por el Guardián Ancestral. Niveles 24-28.', type: 'dungeon', kind: 'dungeon',
    pos: [5, 2], adjacent: {}, spawn: { x: 52, y: 8 },
    rooms: [{ x: 52, y: 7, w: 9, h: 7 }, { x: 34, y: 10, w: 9, h: 7 }, { x: 14, y: 10, w: 11, h: 9 }, { x: 14, y: 30, w: 9, h: 7 }, { x: 36, y: 29, w: 15, h: 11 }],
    links: [[1, 4]],
    portals: [
      portal(52, 5, 'mountain_dungeon', 53, 33, '⬆️ Subir a la mazmorra'),
      portal(40, 31, 'mountain_peak', 30, 30, '✨ Portal a la Cumbre')
    ],
    treasures: [chest(36, 31, [{ type: 'gold', quantity: 600 }, { type: 'weapon', id: 'steel_sword', quantity: 1 }])],
    enemies: enemies('dungeon', [['cave_golem', 5, 24, 27], ['mountain_troll', 4, 24, 27], ['ancient_guardian', 1, 28, 28]])
  },
  sunny_coast: {
    name: '🏖️ Playa de las Caracolas', description: 'Arena, palmeras y arrecifes de coral al sur del bosque. Niveles 3-6.', type: 'beach', generator: 'coast',
    pos: [5, 13], adjacent: { north: 'fields_coast_road', west: 'desert_ruins' }, sea: { south: 'dragon_isle' },
    treasures: [chest(52, 24, [{ type: 'gold', quantity: 90 }, { type: 'consumable', id: 'health_potion', quantity: 2 }])],
    enemies: enemies('beach', [['slime', 6, 3, 5], ['goblin', 4, 4, 6]])
  },
  desert_ruins: {
    name: '🏜️ Ruinas del Desierto', description: 'Dunas, cactus y los muros caídos de una ciudad antigua. Niveles 5-8.', type: 'desert', biome: 'desert', generator: 'desert',
    pos: [4, 13], adjacent: { east: 'sunny_coast', west: 'maspalomas_dunes', north: 'fields_ruins_road' },
    ruins: [[20, 4, 14, 9], [38, 22, 12, 9], [6, 6, 9, 7]],
    treasures: [chest(44, 26, [{ type: 'gold', quantity: 200 }, { type: 'consumable', id: 'health_potion', quantity: 3 }])],
    enemies: enemies('desert', [['goblin', 6, 5, 8], ['spider', 5, 5, 8]])
  },
  volcano_crater: {
    name: '🌋 Cráter Ardiente', description: 'Ríos de lava, géiseres y obsidiana junto al paso de montaña. Niveles 19-22.', type: 'volcanic', biome: 'volcanic', generator: 'volcanic',
    pos: [3, 2], adjacent: { east: 'mountain_pass_middle' }, cone: [16, 8],
    portals: [portal(46, 9, 'lava_tube', 8, 33, '🕳️ Tubo Volcánico de Echeyde')],
    treasures: [chest(50, 30, [{ type: 'gold', quantity: 500 }, { type: 'consumable', id: 'health_potion', quantity: 4 }])],
    enemies: enemies('volcanic', [['orc', 6, 19, 22], ['troll', 4, 19, 22], ['mountain_giant', 1, 21, 22]])
  },
  lava_tube: {
    name: '🕳️ Tubo Volcánico de Echeyde', description: 'Galería de lava bajo el cráter. En su fondo aguardan el Tibicena y Guayota, el demonio del volcán. Niveles 22-28.', type: 'dungeon', kind: 'cave', tube: true,
    pos: [3, 1], adjacent: {}, spawn: { x: 8, y: 33 },
    rooms: [{ x: 8, y: 32, w: 6, h: 6 }, { x: 18, y: 24, w: 8, h: 6 }, { x: 30, y: 28, w: 9, h: 7 }, { x: 30, y: 14, w: 10, h: 8 }, { x: 46, y: 22, w: 8, h: 7 }, { x: 49, y: 9, w: 12, h: 9 }],
    links: [[2, 4]],
    portals: [portal(8, 35, 'volcano_crater', 46, 10, '🌋 Salida al cráter')],
    treasures: [chest(54, 7, [{ type: 'gold', quantity: 1500 }, { type: 'item', id: 'LEGEND_SCEPTER', quantity: 1 }, { type: 'consumable', id: 'health_potion', quantity: 5 }])],
    enemies: enemies('volcanic', [['demon', 4, 22, 25], ['troll', 3, 22, 25], ['giant_lizard', 3, 22, 24], ['tibicena', 1, 24, 24], ['guayota', 1, 28, 28]])
  },
  dragon_isle: {
    name: '🐉 Isla del Dragón', description: 'Isla salvaje al sur del mar: solo se llega en barca. Leones fieros y un dragón enorme. Niveles 30-40.', type: 'island', generator: 'island',
    pos: [5, 14], adjacent: {}, sea: { north: 'sunny_coast' },
    spawn: { x: 29, y: 12 },
    treasures: [chest(30, 31, [{ type: 'gold', quantity: 3000 }, { type: 'consumable', id: 'health_potion', quantity: 6 }])],
    enemies: enemies('island', [['lion', 6, 30, 34], ['great_dragon', 1, 40, 40]])
  },
  // ---- Intermediate maps inspired by the Canary Islands ----
  tamadaba_pines: {
    name: '🌲 Pinar de Tamadaba', description: 'Pinar canario sobre los acantilados del oeste, camino del Bosque Oscuro. Niveles 5-8.', type: 'forest', biome: 'pine', generator: 'pines',
    pos: [4, 8], adjacent: { south: 'forest_outskirts_1', north: 'dark_forest_south' },
    npcs: [{ type: 'guide', x: 34, y: 16, name: 'Guarda Forestal', dialogue: { greeting: 'Cuidado con los acantilados del oeste. Al norte empieza el Bosque Oscuro.' } }],
    treasures: [chest(46, 30, [{ type: 'gold', quantity: 110 }, { type: 'consumable', id: 'health_potion', quantity: 2 }])],
    enemies: enemies('forest', [['wolf', 6, 5, 8], ['spider', 5, 5, 8], ['goblin', 4, 6, 8]])
  },
  garajonay_forest: {
    name: '🌿 Laurisilva de Garajonay', description: 'Bosque de laureles envuelto en niebla, entre el Bosque Oscuro y Sylvaran. Niveles 11-14.', type: 'forest', biome: 'laurel', generator: 'laurel',
    pos: [5, 5], adjacent: { south: 'dark_forest_east', north: 'elf_village' },
    treasures: [chest(47, 30, [{ type: 'gold', quantity: 220 }, { type: 'consumable', id: 'mana_potion', quantity: 2 }])],
    enemies: enemies('forest', [['spider', 6, 11, 14], ['monoloco', 4, 12, 14], ['bear', 3, 12, 14]])
  },
  roque_nublo: {
    name: '🗿 Cumbres del Roque Nublo', description: 'Meseta de pinos y roca bajo el gran monolito, antes de los pasos de montaña. Niveles 13-16.', type: 'mountain', biome: 'summit', generator: 'summit',
    pos: [4, 4], adjacent: { south: 'dark_forest_north', north: 'mountain_pass_lower' },
    treasures: [chest(42, 15, [{ type: 'gold', quantity: 280 }, { type: 'consumable', id: 'health_potion', quantity: 3 }])],
    enemies: enemies('mountain', [['bear', 5, 13, 16], ['mountain_goat', 6, 14, 16], ['orc', 4, 14, 16]])
  },
  masca_ravine: {
    name: '🏞️ Barranco de Masca', description: 'Barranco profundo con un caserío, un arroyo y palmeras; une Piedra Alta con el paso. Niveles 15-18.', type: 'mountain', generator: 'ravine',
    pos: [3, 3], adjacent: { west: 'mountain_city', east: 'mountain_pass_lower' },
    houses: [[20, 14, 6, 4], [34, 14, 7, 4]],
    npcs: [{ type: 'merchant', x: 30, y: 16, name: 'Cabrero de Masca', dialogue: { greeting: 'Queso de cabra y provisiones para el barranco.' } }],
    treasures: [chest(52, 22, [{ type: 'gold', quantity: 300 }, { type: 'consumable', id: 'health_potion', quantity: 3 }])],
    enemies: enemies('mountain', [['mountain_goat', 7, 15, 18], ['orc', 5, 15, 18], ['troll', 2, 17, 18]])
  },
  maspalomas_dunes: {
    name: '🏝️ Dunas de Maspalomas', description: 'Mar de dunas junto al océano, con la charca de las palmeras y el faro. Niveles 6-9.', type: 'desert', generator: 'dunes',
    pos: [3, 13], adjacent: { west: 'desert_city', east: 'desert_ruins', north: 'fields_tuneras' },
    treasures: [chest(50, 27, [{ type: 'gold', quantity: 160 }, { type: 'consumable', id: 'health_potion', quantity: 2 }])],
    enemies: enemies('desert', [['goblin', 6, 6, 9], ['spider', 5, 6, 9], ['slime', 3, 5, 7]])
  },
  mountain_peak: {
    name: '🏔️ Cima de la Montaña', description: 'El final del viaje: la guarida del dragón. Niveles 26-30.', type: 'mountain', biome: 'peak',
    pos: [4, 0], adjacent: { south: 'mountain_pass_upper' },
    spawn: { x: 30, y: 30 },
    portals: [portal(34, 33, 'newbie_city', 26, 26, `${WAY}: Ullathorpe`)],
    treasures: [chest(29, 6, [{ type: 'gold', quantity: 1000 }, { type: 'armor', id: 'steel_armor', quantity: 1 }])],
    enemies: enemies('mountain', [['mountain_giant', 3, 26, 29], ['ancient_guardian', 2, 27, 29], ['dragon', 1, 30, 30]])
  }
};

/**
 * Fields around Ullathorpe (newbie_city, world cell [3, 10]): two rings of farmland to the
 * west, north and south; the southern rows lead down to the desert and the coast.
 * [id, x, y, name, flavour, variety?] (variety: woods / coast / stream, see farmland()). Every pair of neighbouring cells is joined by an edge exit.
 */
const ULLA = { x: 3, y: 10 };
const ULLA_FIELDS = [
  ['fields_west', 2, 10, '🌾 Prados de Poniente', 'Prados abiertos a las puertas oeste de Ullathorpe'],
  ['fields_far_west', 1, 10, '🏖️ Calas de Poniente', 'Prados que bajan a una cala de arena en la costa oeste', { coast: 'west' }],
  ['fields_northwest', 2, 9, '🌾 Huertas del Noroeste', 'Huertas y setos entre Ullathorpe y las colinas'],
  ['fields_wheat', 1, 9, '🌾 Campos de Trigo', 'Trigales dorados que se pierden en el horizonte'],
  ['fields_heath', 2, 8, '🌳 Sotos del Brezo', 'Lomas de brezo con sotos de árboles al norte', { woods: 'north' }],
  ['fields_mill', 1, 8, '🌊 Acantilados del Molino', 'Lomas del viejo molino que terminan en acantilados sobre el mar', { coast: 'west', cliffs: true }],
  ['fields_north', 3, 9, '🌾 Prados del Norte', 'Prados al norte de Ullathorpe que se adentran en el bosque del Sendero del Norte', { woods: 'east' }],
  ['fields_high_pasture', 3, 8, '🌲 Linde del Pinar', 'Claros de pasto entre los pinos, bajo el Pinar de Tamadaba', { woods: 'full' }],
  ['fields_vineyard', 1, 11, '🍇 Viñedos del Suroeste', 'Viñas y bancales al suroeste de la ciudad'],
  ['fields_farms', 2, 11, '🌾 Granjas del Sur', 'Granjas con corrales y campos de labranza'],
  ['fields_south', 3, 11, '🌾 Campos del Sur', 'Campos de cultivo a las puertas sur de Ullathorpe'],
  ['fields_brook', 4, 11, '🌾 Praderas del Arroyo', 'Praderas cruzadas por un arroyo, al sur de los Campos de Entrenamiento', { stream: true }],
  ['fields_east_pasture', 5, 11, '🌳 Robledal del Este', 'Bosquete de robles entre la Linde del Bosque y la costa', { woods: 'full' }],
  ['fields_dryland', 1, 12, '🌾 Tierras de Secano', 'Secanos de cereal donde la tierra empieza a volverse arena'],
  ['fields_arenaria', 2, 12, '🌾 Llanos de Arenaria', 'Llanos de labor que bajan hacia la Ciudad de Arenaria'],
  ['fields_tuneras', 3, 12, '🌵 Campos de Tuneras', 'Campos de tuneras y millo antes de las Dunas de Maspalomas'],
  ['fields_ruins_road', 4, 12, '🌾 Eras del Camino Viejo', 'Eras de trilla junto al camino a las Ruinas del Desierto'],
  ['fields_coast_road', 5, 12, '🏖️ Prados de la Costa', 'Prados salados que asoman a una bahía, sobre la Playa de las Caracolas', { coast: 'east' }]
];
// Existing maps bordering the fields ([x, y] -> id); links to them are added both ways above
const ULLA_NEIGHBOURS = {
  '3,10': 'newbie_city', '4,9': 'forest_outskirts_1', '4,10': 'training_fields', '5,10': 'forest_outskirts_2',
  '2,13': 'desert_city', '3,13': 'maspalomas_dunes', '4,13': 'desert_ruins', '5,13': 'sunny_coast'
};
const ULLA_FIELDS_LINKS = { west: 'fields_west', north: 'fields_north', south: 'fields_south' };

function addUllaFields() {
  const at = new Map(ULLA_FIELDS.map(([id, x, y]) => [`${x},${y}`, id]));
  const STEP = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  for (const [id, x, y, name, flavour, variety = {}] of ULLA_FIELDS) {
    const ring = Math.max(Math.abs(x - ULLA.x), Math.abs(y - ULLA.y));
    const nearDesert = y === 12;
    const [lo, hi] = ring === 1 ? [1, 3] : nearDesert ? [3, 6] : [2, 5];
    const adjacent = {};
    for (const [dir, [dx, dy]] of Object.entries(STEP)) {
      const k = `${x + dx},${y + dy}`;
      const to = at.get(k) || ULLA_NEIGHBOURS[k];
      if (to) adjacent[dir] = to;
    }
    const types = ring === 1 ? [['slime', 6, 1, 3], ['goblin', 2, 2, 3]]
      : variety.woods ? [['wolf', 4, 2, 5], ['spider', 3, 3, 5], ['slime', 3, 2, 4]]
        : nearDesert ? [['goblin', 4, 3, 6], ['spider', 3, 4, 6], ['slime', 3, 3, 5]]
        : [['slime', 5, 2, 4], ['goblin', 3, 2, 5], ['wolf', 2, 3, 5]];
    WORLD[id] = {
      name, description: `${flavour}. Niveles ${lo}-${hi}.`, type: 'field', biome: 'field', generator: 'farmland',
      pos: [x, y], adjacent, ponds: (x + y) % 3 === 0 || variety.woods === 'full' ? 0 : 1, ...variety,
      enemies: enemies('field', types)
    };
  }
}
addUllaFields();

/** Hand-made starting city: keep its layout, fix its links. */
function patchNewbieCity() {
  const file = path.join(MAPS_DIR, 'newbie_city.json');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const base = d.layers.base;
  for (const y of EXIT.east.ys) { base[y][W - 1] = T.PATH; }
  // Gates to the fields around the city: join the existing avenues (x=25, y=20) to the edge exits
  for (const x of EXIT.north.xs) { base[0][x] = T.PATH; base[H - 1][x] = T.PATH; }
  for (let x = 25; x <= 31; x++) { base[1][x] = T.PATH; base[H - 2][x] = T.PATH; }
  for (const y of EXIT.west.ys) { base[y][0] = T.PATH; base[y][1] = T.PATH; }
  d.name = '🏘️ Ciudad de Ullathorpe';
  d.description = 'Ciudad inicial. Al este, los Campos de Entrenamiento; en la plaza, las piedras de viaje.';
  d.worldPosition = { x: 3, y: 10 };
  d.adjacentMaps = { east: 'training_fields', ...ULLA_FIELDS_LINKS };
  d.playerSpawn = { x: 18, y: 15 };
  d.portals = [
    portal(26, 25, 'dark_forest_center', 28, 24, `${WAY}: Claro del Ermitaño`),
    portal(34, 25, 'mountain_city', 28, 25, `${WAY}: Piedra Alta`)
  ];
  d.npcs = (d.npcs || []).filter(n => !String(n.type).startsWith('priest'));
  d.npcs.push({ type: 'priest', x: 30, y: 20, name: 'Sacerdotisa Elena', dialogue: { greeting: 'Bienvenido al templo de Ullathorpe. ¿Necesitas resucitar?' } });
  d.enemies = { enabled: false };
  return d;
}

/**
 * Dune ridges: wavy transverse crests, thick in the middle and tapering at the ends, instead
 * of scattered dune tiles. Only sand (and shells) become dune; roads, water, plazas, walls
 * and rocks keep a one-tile margin. Each ridge: [x0, x1, yCenter, amplitude, period, phase, thickness].
 */
const DUNE_RIDGES = {
  maspalomas_dunes: [[2, 14, 3, 1.0, 22, 0, 3], [18, 32, 4, 1.2, 24, 1, 4], [38, 54, 3, 1.0, 20, 2, 3],
    [3, 13, 9, 1.0, 18, 0.5, 4], [23, 37, 10, 1.4, 24, 1.5, 4], [41, 57, 8, 1.2, 22, 3, 4],
    [1, 10, 14, 0.8, 16, 2, 3], [21, 34, 15, 0.8, 20, 0.3, 3], [42, 56, 14, 1.0, 18, 1, 3],
    [3, 17, 26, 1.2, 22, 0.7, 4], [18, 31, 28, 1.0, 20, 2.2, 3], [4, 13, 30, 0.6, 16, 1, 2], [47, 57, 24, 0.8, 16, 0, 3],
    [37, 45, 30, 0.6, 16, 1, 2]],
  desert_ruins: [[3, 16, 2, 0.8, 20, 0, 2], [38, 56, 2, 0.8, 22, 1, 3], [2, 17, 15, 1.0, 20, 0.5, 3], [24, 40, 14, 1.0, 22, 2, 3],
    [44, 57, 15, 0.8, 18, 1, 3], [18, 34, 33, 1.2, 22, 0.3, 4], [40, 56, 34, 1.0, 20, 2, 3], [2, 10, 36, 0.6, 16, 1, 2],
    [22, 33, 24, 1.0, 20, 1, 3]]
};

function duneRidges(g, ridges) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === T.DUNE) g[y][x] = T.SAND;
  const keepClear = new Set([T.PATH, T.WATER, T.FLOOR, T.COLUMN, T.RUINS_WALL, T.ROCK]);
  const near = (x, y) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const row = g[y + dy];
      if (row && row[x + dx] !== undefined && keepClear.has(row[x + dx])) return true;
    }
    return false;
  };
  for (const [x0, x1, yc, amp, period, phase, th] of ridges) {
    for (let x = x0; x <= x1; x++) {
      const taper = Math.sin(Math.PI * (x - x0) / (x1 - x0));
      const thick = Math.max(1, Math.round(th * (0.35 + 0.65 * taper ** 0.6)));
      const top = Math.round(yc + amp * Math.sin(2 * Math.PI * x / period + phase) - thick / 2 + 0.3);
      for (let y = top; y < top + thick; y++) {
        if (y > 0 && y < H - 1 && (g[y][x] === T.SAND || g[y][x] === T.SEASHELL) && !near(x, y)) g[y][x] = T.DUNE;
      }
    }
  }
  return g;
}

function buildMap(id, def) {
  const CUSTOM = { coast, desert, volcanic, island, pines, laurel, summit, ravine, dunes, farmland };
  let base = def.town ? town(id, def) : def.kind ? underground(id, def) : def.generator ? CUSTOM[def.generator](id, def) : outdoor(id, def);
  if (DUNE_RIDGES[id]) base = duneRidges(base, DUNE_RIDGES[id]);
  const empty = () => grid(0);
  return {
    name: def.name,
    description: def.description,
    type: def.type,
    safeZone: !!def.safeZone,
    worldPosition: { x: def.pos[0], y: def.pos[1] },
    layers: { base, props: [], roofs: empty(), doors: empty(), windows: empty() },
    portals: def.portals || [],
    npcs: def.npcs || [],
    // `sea` exits are only reachable by boat (no road is carved towards them)
    adjacentMaps: { ...def.adjacent, ...(def.sea || {}) },
    enemies: def.enemies || { enabled: false },
    playerSpawn: def.spawn || { x: 29, y: 20 },
    ...(def.treasures ? { treasures: def.treasures } : {})
  };
}

/**
 * Open borders: between two neighbouring maps of this set the whole shared edge is a way
 * across, not only the 4-tile gate. An edge tile opens where the tile just inside is walkable
 * and reachable from the spawn on BOTH maps (no water, no woods, no closed pockets), so the
 * border opens along meadows and roads and stays shut behind trees, ponds and cliffs.
 */
const OPEN_EDGES = new Set([
  ...ULLA_FIELDS.map(([id]) => id),
  'training_fields', 'forest_outskirts_1', 'forest_outskirts_2', 'maspalomas_dunes', 'desert_ruins'
]);

function reachableFrom(base, start) {
  const seen = new Set([`${start.x},${start.y}`]);
  const q = [start];
  while (q.length) {
    const { x, y } = q.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
      if (inside(nx, ny) && !seen.has(k) && WALKABLE.has(base[ny][nx])) { seen.add(k); q.push({ x: nx, y: ny }); }
    }
  }
  return seen;
}

function openSharedEdges(out) {
  const area = {};
  const reach = (id) => (area[id] ||= reachableFrom(out[id].layers.base, out[id].playerSpawn));
  // [edge tile, inner tile] at position i along the border
  const cells = {
    north: (i) => [[i, 0], [i, 1]], south: (i) => [[i, H - 1], [i, H - 2]],
    west: (i) => [[0, i], [1, i]], east: (i) => [[W - 1, i], [W - 2, i]]
  };
  const open = [];
  for (const id of OPEN_EDGES) {
    for (const dir of ['east', 'south']) {
      const other = out[id]?.adjacentMaps[dir];
      if (!other || !OPEN_EDGES.has(other) || out[other].adjacentMaps[OPPOSITE[dir]] !== id) continue;
      const len = dir === 'south' ? W : H;
      for (let i = 1; i < len - 1; i++) {
        const sides = [[id, cells[dir](i)], [other, cells[OPPOSITE[dir]](i)]];
        const ok = sides.every(([m, [, [ix, iy]]]) => {
          const t = out[m].layers.base[iy][ix];
          return t !== T.BRIDGE && WALKABLE.has(t) && reach(m).has(`${ix},${iy}`);
        });
        if (ok) open.push(...sides);
      }
    }
  }
  for (const [m, [[ex, ey], [ix, iy]]] of open) {
    const b = out[m].layers.base;
    if (!WALKABLE.has(b[ey][ex])) b[ey][ex] = b[iy][ix];
  }
}

/**
 * Hogueras (data/bonfires.js): NPC `bonfire` en la casilla libre más cercana a `near`, alcanzable desde
 * la llegada al mapa y lejos de bordes, portales y otros NPCs. No cambia el terreno.
 */
function placeBonfires(out) {
  for (const b of BONFIRES) {
    const map = out[b.map];
    if (!map) throw new Error(`Hoguera ${b.id}: no existe el mapa ${b.map}`);
    const reach = reachableFrom(map.layers.base, map.playerSpawn);
    const taken = [...map.portals, ...map.npcs, map.playerSpawn];
    const free = (x, y) => x >= 3 && y >= 3 && x <= W - 4 && y <= H - 4 && reach.has(`${x},${y}`)
      && taken.every(p => Math.abs(p.x - x) + Math.abs(p.y - y) > 2);
    let best = null;
    for (let r = 0; r < Math.max(W, H) && !best; r++) {
      for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r && !best; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(b.near[0] + dx, b.near[1] + dy)) best = { x: b.near[0] + dx, y: b.near[1] + dy };
      }
    }
    if (!best) throw new Error(`Hoguera ${b.id}: no hay sitio en ${b.map}`);
    map.npcs = [...map.npcs.filter(n => n.type !== 'bonfire'), { type: 'bonfire', id: b.id, x: best.x, y: best.y, name: b.name }];
  }
}

/**
 * Dadores de misiones secundarias (data/sideQuests.js): NPC `quest_giver` colocado igual que las
 * hogueras, con la lista de misiones que ofrece.
 */
function placeQuestGivers(out) {
  for (const g of QUEST_GIVERS) {
    const map = out[g.map];
    if (!map) throw new Error(`Dador ${g.id}: no existe el mapa ${g.map}`);
    const reach = reachableFrom(map.layers.base, map.playerSpawn);
    const others = map.npcs.filter(n => n.id !== g.id);
    const taken = [...map.portals, ...others, map.playerSpawn];
    const free = (x, y) => x >= 3 && y >= 3 && x <= W - 4 && y <= H - 4 && reach.has(`${x},${y}`)
      && taken.every(p => Math.abs(p.x - x) + Math.abs(p.y - y) > 2);
    let best = null;
    for (let r = 0; r < Math.max(W, H) && !best; r++) {
      for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r && !best; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(g.near[0] + dx, g.near[1] + dy)) best = { x: g.near[0] + dx, y: g.near[1] + dy };
      }
    }
    if (!best) throw new Error(`Dador ${g.id}: no hay sitio en ${g.map}`);
    const quests = SIDE_QUESTS.filter(q => q.giverId === g.id).map(q => q.id);
    map.npcs = [...others, { type: 'quest_giver', id: g.id, x: best.x, y: best.y, name: g.name, quests }];
  }
}

function serialize(map) {
  // Compact rows so each grid line stays readable in diffs
  const json = JSON.stringify(map, (k, v) => (Array.isArray(v) && v.length === W && typeof v[0] === 'number' ? `@@${v.join(',')}@@` : v), 2);
  return json.replace(/"@@([0-9,]*)@@"/g, '[$1]') + '\n';
}

function main() {
  const out = { newbie_city: patchNewbieCity() };
  for (const [id, def] of Object.entries(WORLD)) out[id] = buildMap(id, def);
  openSharedEdges(out);
  placeBonfires(out);
  placeQuestGivers(out);
  for (const [id, map] of Object.entries(out)) applyCanaryFlora(id, map.layers.base);
  const dirs = [MAPS_DIR, ...process.argv.slice(2).map(p => path.resolve(p))];
  for (const dir of dirs) {
    for (const [id, map] of Object.entries(out)) fs.writeFileSync(path.join(dir, `${id}.json`), serialize(map));
    console.log(`🗺️  ${Object.keys(out).length} mapas escritos en ${dir}`);
  }
}

export { WORLD, WALKABLE, W, H, serialize };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
