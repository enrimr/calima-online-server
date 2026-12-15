import mongoose from 'mongoose';
import dotenv from 'dotenv';
import NPC from '../models/NPC.js';
import { BASE_MONSTER_TYPES, EXTRA_MONSTER_TYPES } from '../data/onlineSpawns.js';
import { applyMonsterBalance } from '../config/balance.js';

// Cargar variables de entorno
// Si se especifica DOTENV_CONFIG_PATH, usar ese archivo
// node src/scripts/seedNPCs.js --env=.env.local
const envPath = process.argv.includes('--env=.env.local') ? '.env.local' : '.env';
dotenv.config({ path: envPath });

console.log(`📁 Cargando variables de entorno desde: ${envPath}`);
console.log(`🔗 MongoDB URI: ${process.env.MONGODB_URI}`);

// Conectar a la base de datos
console.log(`📡 Conectando a MongoDB...`);
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/calima-online');

mongoose.connection.once('open', () => {
  console.log(`✅ Conectado a MongoDB: ${mongoose.connection.host}`);
  console.log(`📊 Base de datos: ${mongoose.connection.name}\n`);
});

// Goblin, Araña Gigante y Lobo Salvaje (1-3) están en data/onlineSpawns.js con el resto de enemigos
const sampleNPCs = [
  {
    npcTypeId: 100,
    name: 'Sacerdote',
    description: 'Un sacerdote que puede resucitar a los muertos',
    type: 'priest',
    appearance: {
      body: 200,
      head: 1,
      heading: 3
    },
    stats: {
      level: 10,
      hp: 200,
      maxHp: 200,
      minHit: 0,
      maxHit: 0,
      defense: 10,
      magicDefense: 10,
      evasion: 0
    },
    behavior: {
      hostile: false,
      attackable: false,
      movement: 'static',
      movementSpeed: 0,
      attackRange: 0,
      chaseRange: 0,
      canSwim: false,
      canWalkOnLand: true
    },
    rewards: {
      experience: 0,
      gold: 0,
      items: []
    },
    spawnConfig: {
      respawnTime: 0,
      maxInstances: 1,
      spawnMaps: [
        {
          mapId: 'newbie_city',
          spawnPoints: [
            { x: 50, y: 50 }
          ],
          maxInMap: 1
        }
      ]
    },
    abilities: {
      canPoison: false,
      poisonDamage: 0,
      canParalyze: false,
      spells: []
    },
    sounds: {
      idle: 0,
      attack: 0,
      death: 0
    },
    isActive: true
  }
];

async function seedNPCs() {
  try {
    // Esperar a que la conexión esté completamente establecida
    await mongoose.connection.asPromise();
    
    console.log('🌱 Iniciando seed de NPCs...');
    console.log(`📊 Colección: ${NPC.collection.name}`);
    
    // Contar NPCs existentes
    const existingCount = await NPC.countDocuments();
    console.log(`📋 NPCs existentes: ${existingCount}`);
    
    // Limpiar NPCs existentes
    const deleteResult = await NPC.deleteMany({});
    console.log(`🧹 ${deleteResult.deletedCount} NPCs existentes eliminados`);
    
    // Insertar nuevos NPCs
    console.log(`📥 Insertando ${sampleNPCs.length} NPCs...`);
    // Los puntos de aparición reales los fija NPCManager.syncOnlineSpawns() al arrancar (data/onlineSpawns.js)
    const result = await NPC.insertMany([...BASE_MONSTER_TYPES, ...sampleNPCs.map(applyMonsterBalance), ...EXTRA_MONSTER_TYPES]);
    console.log(`✅ ${result.length} NPCs creados exitosamente`);
    
    // Verificar que se guardaron
    const newCount = await NPC.countDocuments();
    console.log(`📊 Total NPCs en BD: ${newCount}`);
    
    // Mostrar resumen
    console.log(`\n📋 NPCs creados:`);
    for (const npc of result) {
      console.log(`  - ${npc.name} (ID: ${npc.npcTypeId}, Tipo: ${npc.type})`);
    }
    
    console.log('\n🎉 Seed completado exitosamente');
    console.log(`💾 Verifica en MongoDB: db.npcs.find()`);
    
    // Cerrar conexión y salir
    await mongoose.connection.close();
    console.log('🔌 Conexión a MongoDB cerrada');
    process.exit(0);
    
  } catch (error) {
    console.error('❌ Error al hacer seed de NPCs:', error);
    console.error('Stack trace:', error.stack);
    await mongoose.connection.close();
    process.exit(1);
  }
}

// Ejecutar seed
seedNPCs();
