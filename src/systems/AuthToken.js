// Emisión y verificación de tokens de sesión (JWT), compartida por REST, Socket.io y WebSocket puro.
import jwt from 'jsonwebtoken';

const ALGORITHMS = ['HS256'];

export class AuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.status = status;
  }
}

export function signAccessToken(userId) {
  return jwt.sign({ userId: String(userId) }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
}

/**
 * Comprueba que una cuenta puede usar un token emitido en `issuedAtSec` (claim iat).
 * Devuelve null si es válida o un AuthError con el motivo.
 */
export function checkAccountForToken(user, issuedAtSec) {
  if (!user) return new AuthError('No autorizado - Usuario no encontrado');
  if (!user.isActive) return new AuthError('Cuenta desactivada', 403);
  if (typeof user.isBannedCheck === 'function' ? user.isBannedCheck() : user.isBanned) {
    return new AuthError('Cuenta baneada', 403);
  }
  // Tokens emitidos antes de cambiar la contraseña dejan de valer
  if (user.passwordChangedAt && Number.isFinite(issuedAtSec)) {
    const changedSec = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
    if (issuedAtSec < changedSec) return new AuthError('Sesión caducada - Vuelve a iniciar sesión');
  }
  return null;
}

/**
 * Verifica firma/expiración del token y el estado de la cuenta.
 * `loadUser(userId)` devuelve el usuario (inyectable para tests).
 */
export async function verifyAccessToken(token, loadUser) {
  if (!token || typeof token !== 'string') throw new AuthError('No autorizado - Token no proporcionado');
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ALGORITHMS });
  } catch {
    throw new AuthError('No autorizado - Token inválido');
  }
  if (!decoded?.userId) throw new AuthError('No autorizado - Token inválido');
  const user = await loadUser(decoded.userId);
  const problem = checkAccountForToken(user, decoded.iat);
  if (problem) throw problem;
  return { user, decoded };
}

export function bearerToken(req) {
  const h = req.headers?.authorization;
  if (typeof h === 'string' && h.startsWith('Bearer ')) return h.slice(7).trim();
  return null;
}
