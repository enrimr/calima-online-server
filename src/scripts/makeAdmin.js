// Promote (or demote) an account so a fresh self-hosted server can have its first admin.
//   npm run make-admin -- <username> [admin|moderator|player]
// Uses MONGODB_URI / MONGO_URL from the environment (or .env).
import { fileURLToPath } from 'url';

export const ROLES = ['player', 'moderator', 'admin'];

/** Pure logic, testable with a fake model: returns { username, previous, role }. */
export async function setUserRole(UserModel, username, role = 'admin') {
  const name = String(username || '').trim().toLowerCase();
  if (!name) throw new Error('Usage: npm run make-admin -- <username> [admin|moderator|player]');
  if (!ROLES.includes(role)) throw new Error(`Invalid role "${role}". Use one of: ${ROLES.join(', ')}`);
  const user = await UserModel.findOne({ username: name });
  if (!user) throw new Error(`User "${name}" not found. Register the account first.`);
  const previous = user.role;
  user.role = role;
  await user.save();
  return { username: name, previous, role };
}

async function main() {
  const [, , username, role = 'admin'] = process.argv;
  if (!username) throw new Error('Usage: npm run make-admin -- <username> [admin|moderator|player]');
  if (!ROLES.includes(role)) throw new Error(`Invalid role "${role}". Use one of: ${ROLES.join(', ')}`);
  const { default: dotenv } = await import('dotenv');
  dotenv.config();
  const { default: mongoose } = await import('mongoose');
  const { getMongoUri } = await import('../config/database.js');
  const { default: User } = await import('../models/User.js');
  const uri = getMongoUri();
  if (!uri) throw new Error('MONGODB_URI (or MONGO_URL) is not set.');
  await mongoose.connect(uri);
  try {
    const r = await setUserRole(User, username, role);
    console.log(`✅ ${r.username}: ${r.previous} → ${r.role}`);
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  });
}
