// ===== CHAT: global, local, grupo y privado =====
import { sanitizeChatMessage, CHAT_TYPES } from '../../systems/ChatSanitizer.js';
import { hooks } from '../../mods/hooks.js';
import { spellWordsMessage } from '../../systems/SpellRules.js';
import { isBotSocketId } from '../../systems/BotManager.js';

export default function registerChatHandlers(socket, ctx) {
  const { io, connectedPlayers, partySystem, tutorialEvent, botManager, botBrain } = ctx;
  // Los bots «oyen» el chat como un jugador más (systems/BotBrain.js)
  const toBots = (msg) => { try { botBrain?.onChat(msg); } catch (e) { console.error('BotBrain.onChat:', e.message); } };

  // Palabras mágicas al lanzar un hechizo: a los demás jugadores del mapa (las ven sobre el lanzador)
  socket.on('spell_words', (data) => {
    const player = connectedPlayers.get(socket.id);
    const msg = spellWordsMessage(player, socket.id, data);
    if (msg && player.map) socket.to(player.map).emit('spell_words', msg);
  });

  // Chat - Manejo completo de mensajes (Global, Local, Group, Private)
  socket.on('chat_message', (data) => {
    try {
      const player = connectedPlayers.get(socket.id);
      if (!player) {
        console.error('❌ Jugador no encontrado para enviar mensaje de chat');
        return;
      }

      const { type = 'global', targetSocketId } = data || {};
      const message = sanitizeChatMessage(data?.message);
      if (!message || !CHAT_TYPES.has(type)) return;

      console.log(`💬 [${player.username}] Mensaje tipo ${type}`);

      // Estructura base del mensaje
      const chatMessage = {
        socketId: socket.id,
        username: player.username,
        message,
        type,
        timestamp: Date.now()
      };

      if (typeof message === 'string' && message.trim()) tutorialEvent(socket.id, 'chat');

      // Comandos de chat de los mods de reglas (/comando ...): los ejecuta el mod, no se difunden
      if (hooks.chatCommands.has(message.trim().split(/\s+/)[0].toLowerCase())) {
        const reply = text => socket.emit('chat_message', {
          socketId: 'system', username: 'Sistema', message: String(text).slice(0, 500), type: 'system', timestamp: Date.now()
        });
        hooks.runChatCommand(message, { socketId: socket.id, player, reply, io });
        return;
      }

      switch (type) {
        case 'global':
          // Mensaje global: a TODOS los jugadores online en todos los mapas
          console.log(`📢 [Global] ${player.username}`);
          io.emit('chat_message', chatMessage);
          toBots(chatMessage);
          break;

        case 'local':
          // Mensaje local: solo a jugadores en el mismo mapa (cercanos)
          console.log(`📍 [Local/${player.map}] ${player.username}`);
          io.to(player.map).emit('chat_message', chatMessage);
          toBots(chatMessage);
          break;

        case 'group':
        {
          const party = partySystem.getParty(socket.id);
          if (!party) {
            socket.emit('chat_message', { socketId: 'system', username: 'Sistema', message: 'No estás en ningún grupo. Invita con /party nombre', type: 'system', timestamp: Date.now() });
            break;
          }
          for (const m of party.members) io.to(m).emit('chat_message', chatMessage);
          toBots(chatMessage);
          break;
        }

        case 'private':
          // Mensaje privado: a un jugador específico
          if (!targetSocketId) {
            console.error('❌ Mensaje privado sin destinatario');
            socket.emit('chat_message', {
              socketId: 'system',
              username: 'Sistema',
              message: 'Error: Debes especificar un destinatario para mensajes privados.',
              type: 'system',
              timestamp: Date.now()
            });
            return;
          }

          // Privado a un bot: lo lee su cerebro; al remitente, el eco de siempre
          if (isBotSocketId(targetSocketId) && botManager?.get(targetSocketId)?.active) {
            socket.emit('chat_message', { socketId: socket.id, username: botManager.get(targetSocketId).name, message, type: 'private', timestamp: Date.now() });
            toBots({ ...chatMessage, targetSocketId });
            break;
          }
          const targetPlayer = connectedPlayers.get(targetSocketId);
          if (!targetPlayer) {
            console.error(`❌ Jugador destinatario ${targetSocketId} no encontrado`);
            socket.emit('chat_message', {
              socketId: 'system',
              username: 'Sistema',
              message: 'Error: El jugador destinatario no está online.',
              type: 'system',
              timestamp: Date.now()
            });
            return;
          }

          console.log(`💌 [Privado] ${player.username} → ${targetPlayer.username}`);

          // Enviar mensaje al destinatario
          io.to(targetSocketId).emit('chat_message', {
            ...chatMessage,
            targetUsername: player.username // Para que sepa quién le envió el mensaje
          });

          // Confirmar al remitente (echo del mensaje enviado)
          socket.emit('chat_message', {
            socketId: socket.id,
            username: targetPlayer.username, // Mostrar a quién se lo envió
            message,
            type: 'private',
            timestamp: Date.now()
          });
          break;

        default:
          console.error(`❌ Tipo de mensaje desconocido: ${type}`);
          socket.emit('chat_message', {
            socketId: 'system',
            username: 'Sistema',
            message: 'Error: Tipo de mensaje no válido.',
            type: 'system',
            timestamp: Date.now()
          });
      }
    } catch (error) {
      console.error('Error en chat_message:', error);
      socket.emit('chat_message', {
        socketId: 'system',
        username: 'Sistema',
        message: 'Error al enviar mensaje de chat.',
        type: 'system',
        timestamp: Date.now()
      });
    }
  });
}
