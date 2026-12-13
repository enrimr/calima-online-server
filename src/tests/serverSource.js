// Código de los mensajes del juego (server.js + socket/), para los tests que revisan el código fuente
import fs from 'fs';

export function readServerSource() {
  const dir = new URL('../socket/handlers/', import.meta.url);
  const files = [new URL('../server.js', import.meta.url), new URL('../socket/characterAction.js', import.meta.url),
    ...fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort().map(f => new URL(f, dir))];
  return files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
}
