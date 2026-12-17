import { monitorEventLoopDelay } from 'node:perf_hooks';

/**
 * Vigila cuánto se bloquea el bucle de eventos (los «tirones» que notan los jugadores).
 * Cada `windowMs` avisa en el log si el peor bloqueo pasa de `warnMs`, y deja las cifras en `last`
 * para consultarlas (p. ej. desde /health).
 */
export function startLoopLagMonitor({ windowMs = 60000, warnMs = 150, log = console.warn } = {}) {
  const h = monitorEventLoopDelay({ resolution: 20 });
  h.enable();
  const state = { last: null };
  const timer = setInterval(() => {
    const ms = v => Math.round(v / 1e6);
    state.last = { p50: ms(h.percentile(50)), p99: ms(h.percentile(99)), max: ms(h.max), at: new Date().toISOString() };
    if (state.last.max >= warnMs) {
      log(`⏱️ Bucle de eventos bloqueado hasta ${state.last.max} ms (p99 ${state.last.p99} ms) en el último minuto`);
    }
    h.reset();
  }, windowMs);
  timer.unref?.();
  state.stop = () => { clearInterval(timer); h.disable(); };
  return state;
}
