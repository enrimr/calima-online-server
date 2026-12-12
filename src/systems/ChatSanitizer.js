// Mensajes de chat de jugadores: solo texto, sin caracteres de control y con longitud máxima.
export const CHAT_MAX_LENGTH = 200;
export const CHAT_TYPES = new Set(['global', 'local', 'group', 'private']);

export function sanitizeChatMessage(message) {
  if (typeof message !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return message.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX_LENGTH);
}
