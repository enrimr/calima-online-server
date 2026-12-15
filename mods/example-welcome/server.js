/**
 * Example rule mod. Runs only on the server. `api`:
 *   api.on(hook, fn)                 hooks: onPlayerDeath, onKill, onEnterMap
 *   api.registerChatCommand(cmd, fn) fn({ player, args, reply, socketId, io })
 *   api.content                      game content with all data mods applied (read-only)
 *   api.log(...)
 */
export default function register(api) {
  api.registerChatCommand('/roll', ({ player, args, reply }) => {
    const sides = Math.min(Math.max(parseInt(args[0], 10) || 6, 2), 1000);
    reply(`${player.username} rolls a d${sides}: ${1 + Math.floor(Math.random() * sides)}`);
  });

  api.on('onKill', ({ npcType, killerId }) => {
    if (killerId) api.log(`${npcType?.name ?? 'A monster'} was slain by ${killerId}`);
  });
}
