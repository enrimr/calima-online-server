// ===== POBLADO DE LAS HADAS: población (según las hadas liberadas) y hada asignada del jugador =====
// role = tipo del hada que acompañaba al jugador: su hada del poblado tiene ese mismo color.
import Character from '../../models/Character.js';
import { villageFor, createFreedCounter, freedQuery } from '../../systems/FairyVillage.js';

export const freedFairies = createFreedCounter(() => Character.countDocuments(freedQuery()));

export default function registerFairyVillageHandlers(socket, { connectedPlayers }) {
  socket.on('fairy_village_get', async () => {
    const player = connectedPlayers.get(socket.id);
    if (!player?.characterId) return;
    try {
      const character = await Character.findById(player.characterId).select('villageFairy userId fairyRole').lean();
      if (!character) return;
      const out = villageFor(character.villageFairy, String(player.userId || character.userId), await freedFairies.get());
      if (out.changed) await Character.updateOne({ _id: player.characterId }, { $set: { villageFairy: out.assigned } });
      socket.emit('fairy_village', { population: out.population, assigned: out.assigned, freed: out.freed, role: character.fairyRole || null });
    } catch (err) {
      console.error('Error en fairy_village_get:', err.message);
    }
  });
}
