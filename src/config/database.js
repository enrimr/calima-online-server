import mongoose from 'mongoose';

const RETRY_MS = 10000;
let listenersAttached = false;

// Railway's MongoDB plugin exposes MONGO_URL; support both names.
export const getMongoUri = () =>
  process.env.MONGODB_URI || process.env.MONGO_URL || process.env.DATABASE_URL;

export const isDBConnected = () => mongoose.connection.readyState === 1;

/**
 * Connect to MongoDB. On failure, it does NOT kill the process (that made
 * Railway restart-loop and answer 502): the HTTP server stays up, /health
 * reports the DB state and the connection is retried periodically.
 */
const connectDB = async () => {
  const uri = getMongoUri();
  if (!uri) {
    console.error('❌ MONGODB_URI (o MONGO_URL) no está configurada. El servidor arranca sin base de datos.');
    return;
  }

  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on('error', (err) => {
      console.error('❌ Error de conexión MongoDB:', err.message);
    });
    mongoose.connection.on('disconnected', () => {
      console.log('⚠️  MongoDB desconectado');
    });
    mongoose.connection.on('reconnected', () => {
      console.log('✅ MongoDB reconectado');
    });
    process.on('SIGINT', async () => {
      await mongoose.connection.close();
      console.log('MongoDB desconectado por terminación de aplicación');
      process.exit(0);
    });
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    console.log(`✅ MongoDB conectado: ${conn.connection.host}`);
  } catch (error) {
    console.error(`❌ Error al conectar a MongoDB: ${error.message}. Reintentando en ${RETRY_MS / 1000}s`);
    setTimeout(connectDB, RETRY_MS).unref();
  }
};

export default connectDB;
