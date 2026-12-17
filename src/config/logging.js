/**
 * Nivel de logs del servidor.
 * En producción (NODE_ENV=production) se silencian console.log/console.debug,
 * que son trazas de depuración (pueden incluir nombres, mensajes de chat, etc.).
 * console.info/warn/error se mantienen. Para depurar en producción: LOG_LEVEL=debug.
 * Debe importarse antes que cualquier otro módulo (primer import de server.js).
 */
const level = (process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')).toLowerCase();

export const DEBUG_LOGS = level === 'debug';

if (!DEBUG_LOGS) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
}
