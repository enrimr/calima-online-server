/**
 * canaryFlora.js
 * 🌵 Flora canaria en los mapas inspirados en Canarias: drago, pino canario, cardón y tabaiba.
 * Sustituye (de forma determinista por mapa y casilla) parte de los árboles y cactus que ya
 * genera buildWorld.js, así que la forma del mapa y lo que se puede pisar no cambian.
 * El Trampantojo puede imitarlos (los clientes copian el árbol más cercano del mapa).
 */
export const FLORA_TILES = { DRAGO: 39, CANARY_PINE: 40, CARDON: 41, TABAIBA: 42 };
const { DRAGO, CANARY_PINE, CARDON, TABAIBA } = FLORA_TILES;
const TREE = 3, PALM_TREE = 26, CACTUS = 27;

/** mapId -> { tile original: [[nuevo tile, probabilidad acumulada], ...] } */
export const CANARY_FLORA = {
  tamadaba_pines:   { [TREE]: [[CANARY_PINE, 0.8], [DRAGO, 0.84]] },
  roque_nublo:      { [TREE]: [[CANARY_PINE, 0.75], [TABAIBA, 0.85]] },
  garajonay_forest: { [TREE]: [[DRAGO, 0.04]] },
  masca_ravine:     { [TREE]: [[DRAGO, 0.15], [TABAIBA, 0.45], [CANARY_PINE, 0.6]], [PALM_TREE]: [[DRAGO, 0.2]], [CACTUS]: [[CARDON, 0.7], [TABAIBA, 1]] },
  maspalomas_dunes: { [CACTUS]: [[CARDON, 0.5], [TABAIBA, 0.85]], [PALM_TREE]: [[TABAIBA, 0.1]] },
  desert_city:      { [CACTUS]: [[CARDON, 0.4], [TABAIBA, 0.7]], [PALM_TREE]: [[DRAGO, 0.15]] },
  desert_ruins:     { [CACTUS]: [[CARDON, 0.4], [TABAIBA, 0.7]] },
  fields_dryland:   { [CACTUS]: [[CARDON, 0.5], [TABAIBA, 0.9]], [TREE]: [[TABAIBA, 0.2]] },
  fields_arenaria:  { [CACTUS]: [[CARDON, 0.5], [TABAIBA, 0.9]], [TREE]: [[TABAIBA, 0.2]] },
  fields_tuneras:   { [CACTUS]: [[CARDON, 0.5], [TABAIBA, 0.9]], [TREE]: [[TABAIBA, 0.2]] }
};

function hash01(mapId, x, y) {
  let h = 2166136261;
  const s = `${mapId}:${x}:${y}:flora`;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Aplica la flora canaria a la capa base de un mapa (in situ). Devuelve cuántas casillas cambió. */
export function applyCanaryFlora(mapId, base) {
  const rules = CANARY_FLORA[mapId];
  if (!rules || !Array.isArray(base)) return 0;
  let n = 0;
  for (let y = 0; y < base.length; y++) {
    for (let x = 0; x < base[y].length; x++) {
      const opts = rules[base[y][x]];
      if (!opts) continue;
      // Los bordes del mapa se quedan como están (cierran el mapa igual que antes)
      if (x === 0 || y === 0 || y === base.length - 1 || x === base[y].length - 1) continue;
      const r = hash01(mapId, x, y);
      const hit = opts.find(([, p]) => r < p);
      if (hit) { base[y][x] = hit[0]; n++; }
    }
  }
  return n;
}
