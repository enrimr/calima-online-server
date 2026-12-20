#!/usr/bin/env node
/**
 * Aplica la flora canaria (src/data/canaryFlora.js) a los mapas ya generados, sin regenerar el mundo.
 *   node src/scripts/applyCanaryFlora.js [dirs extra de clientes...]
 * Idempotente: solo cambia árboles/cactus originales.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { applyCanaryFlora, CANARY_FLORA } from '../data/canaryFlora.js';
import { serialize } from './buildWorld.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dirs = [path.join(__dirname, '../data/maps'), ...process.argv.slice(2).map(p => path.resolve(p))];
for (const dir of dirs) {
  for (const id of Object.keys(CANARY_FLORA)) {
    const file = path.join(dir, `${id}.json`);
    if (!fs.existsSync(file)) continue;
    const map = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = applyCanaryFlora(id, map.layers.base);
    fs.writeFileSync(file, serialize(map));
    console.log(`🌵 ${id}: ${n} casillas en ${dir}`);
  }
}
