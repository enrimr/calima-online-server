// Validación de entrada de login/registro/cambio de contraseña.
// Exige strings (evita inyección NoSQL con objetos como {"$gt": ""}) y limita tamaños.

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX_BYTES = 72; // bcrypt ignora lo que pase de 72 bytes

export function validateNewPassword(password) {
  if (typeof password !== 'string' || !password) return 'La contraseña es obligatoria';
  if (password.length < PASSWORD_MIN) return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`;
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) return 'La contraseña es demasiado larga (máximo 72 caracteres)';
  return null;
}

export function validateRegistration(body) {
  const { username, email, password } = body || {};
  if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    return { error: 'Usuario, email y contraseña son obligatorios' };
  }
  const u = username.trim().toLowerCase();
  const e = email.trim().toLowerCase();
  if (!USERNAME_RE.test(u)) {
    return { error: 'El nombre de usuario debe tener 3-20 caracteres: letras, números y guiones bajos' };
  }
  if (e.length > 254 || !EMAIL_RE.test(e)) return { error: 'Por favor ingresa un email válido' };
  const pwError = validateNewPassword(password);
  if (pwError) return { error: pwError };
  return { value: { username: u, email: e, password } };
}

export function validateLogin(body) {
  const { username, password } = body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return { error: 'Por favor ingresa usuario y contraseña' };
  }
  if (username.length > 64 || password.length > 256) return { error: 'Credenciales inválidas' };
  return { value: { username: username.trim().toLowerCase(), password } };
}
