/**
 * Cambia el rol de una cuenta (player | moderator | admin). Pensado para instalaciones propias:
 * registra tu cuenta desde el juego y luego hazte admin desde la consola del servidor.
 *
 *   npm run set-role -- <usuario|email> admin
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from '../models/User.js';

dotenv.config();

export const ROLES = ['player', 'moderator', 'admin'];

export function parseArgs(argv) {
  const [who, role = 'admin'] = argv;
  if (!who) throw new Error('Uso: npm run set-role -- <usuario|email> [player|moderator|admin]');
  if (!ROLES.includes(role)) throw new Error(`Rol no válido: ${role}. Usa uno de: ${ROLES.join(', ')}`);
  return { who: who.trim(), role };
}

async function main() {
  const { who, role } = parseArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI || process.env.MONGO_URL || process.env.DATABASE_URL;
  if (!uri) throw new Error('Configura MONGODB_URI (o MONGO_URL) en .env');
  await mongoose.connect(uri);
  try {
    const user = await User.findOneAndUpdate(
      { $or: [{ username: who }, { email: who.toLowerCase() }] },
      { role },
      { new: true }
    );
    if (!user) throw new Error(`No existe ninguna cuenta con usuario o email "${who}"`);
    console.log(`✅ ${user.username} ahora es ${user.role}`);
  } finally {
    await mongoose.disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => { console.error(`❌ ${err.message}`); process.exit(1); });
}
