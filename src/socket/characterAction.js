/**
 * Patrón común de los mensajes del juego que cambian el personaje guardado:
 * jugador conectado → leer el personaje de la BD → cambiarlo → guardarlo → contestar.
 *
 *   socket.on('evento', characterAction('evento', async ({ player, character, data }) => {
 *     ...cambios en character...
 *     return () => socket.emit('hecho', ...); // se guarda y DESPUÉS se contesta
 *   }));
 *
 * Lo que devuelve `run` decide si se guarda:
 *   - una función         → se guarda el personaje y luego se llama (contestar solo si el guardado fue bien).
 *   - cualquier otra cosa → no se guarda (rechazos: `return socket.emit('..._failed', ...)`; ojo, en
 *     socket.io `emit` devuelve true, por eso solo cuenta una función).
 *
 * Opciones:
 *   - before(player, data): comprobaciones sin BD; si devuelve false no se lee el personaje.
 *     Lo que devuelva llega a `run` como `pre` (p. ej. el NPC ya validado).
 *   - onError(error, player): respuesta al cliente si algo lanza (siempre se registra en consola).
 *   - queue (true por defecto): pasa por la cola del socket, en orden con update_stats, para que dos
 *     mensajes no lean el mismo personaje a la vez y el último guardado pise al otro.
 */
export function createCharacterAction({ socket, players, Character, serial }) {
  return function characterAction(name, run, { before, onError, queue = true } = {}) {
    const handler = async (data) => {
      const player = players.get(socket.id);
      if (!player) return;
      try {
        const pre = before ? before(player, data ?? {}) : undefined;
        if (pre === false) return;
        const character = await Character.findById(player.characterId);
        if (!character) return;
        const result = await run({ player, character, data: data ?? {}, pre });
        if (typeof result === 'function') {
          // Sesión expulsada por otra del mismo personaje (recarga): no pisa lo de la nueva
          if (player.evicted) return;
          await character.save();
          await result();
        }
      } catch (error) {
        console.error(`Error en ${name}:`, error);
        if (onError) onError(error, player);
      }
    };
    return queue ? serial(handler) : handler;
  };
}

/**
 * Cola por socket: cada mensaje espera a que termine el anterior (aunque falle).
 * `serial(fn)` devuelve un handler que encola fn(data).
 */
export function createSocketQueue() {
  let tail = Promise.resolve();
  return fn => (data) => { tail = tail.then(() => fn(data)).catch(() => {}); return tail; };
}
