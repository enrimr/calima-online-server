/**
 * Hook bus for rule mods (mods/<id>/server.js). Server systems call `emit` at well-known
 * points; mods subscribe with `on`. A failing mod handler is logged and never breaks the game.
 *
 * Hooks (payloads are plain objects; treat them as read-only unless documented):
 *   onPlayerDeath  { socketId, player }              a player just died (became a ghost)
 *   onKill         { npcType, instanceId, killerId, rewards }  a monster was killed
 *   onEnterMap     { socketId, player, map, previousMap }      a player changed map
 * Chat commands: registerChatCommand('/name', ({ player, args, reply, socketId }) => …)
 */
export const HOOK_NAMES = ['onPlayerDeath', 'onKill', 'onEnterMap'];

export class HookBus {
  constructor(logger = console) {
    this.logger = logger;
    this.handlers = new Map(HOOK_NAMES.map(n => [n, []]));
    this.chatCommands = new Map();
  }

  on(name, fn, owner = 'server') {
    if (!this.handlers.has(name)) throw new Error(`Unknown hook "${name}" (valid: ${HOOK_NAMES.join(', ')})`);
    if (typeof fn !== 'function') throw new Error(`Hook "${name}" needs a function`);
    this.handlers.get(name).push({ fn, owner });
  }

  async emit(name, payload) {
    for (const { fn, owner } of this.handlers.get(name) || []) {
      try { await fn(payload); } catch (err) {
        this.logger.error(`[mod ${owner}] ${name} failed: ${err.message}`);
      }
    }
  }

  registerChatCommand(command, fn, owner = 'server') {
    const key = String(command).toLowerCase().replace(/^\/?/, '/');
    if (!/^\/[a-z0-9_-]{1,24}$/.test(key)) throw new Error(`Invalid chat command "${command}"`);
    if (this.chatCommands.has(key)) throw new Error(`Chat command ${key} already registered by ${this.chatCommands.get(key).owner}`);
    this.chatCommands.set(key, { fn, owner });
  }

  /** Runs a registered chat command. Returns true if the message was a mod command. */
  async runChatCommand(message, ctx) {
    if (typeof message !== 'string' || !message.startsWith('/')) return false;
    const [cmd, ...args] = message.trim().split(/\s+/);
    const entry = this.chatCommands.get(cmd.toLowerCase());
    if (!entry) return false;
    try { await entry.fn({ ...ctx, args }); } catch (err) {
      this.logger.error(`[mod ${entry.owner}] ${cmd} failed: ${err.message}`);
    }
    return true;
  }

  clear() {
    for (const list of this.handlers.values()) list.length = 0;
    this.chatCommands.clear();
  }
}

/** Shared instance used by the running server */
export const hooks = new HookBus();
