/**
 * Misiones secundarias (idea de Zelda: Breath of the Wild): NPCs repartidos por el mundo que te
 * hacen un encargo opcional. Hablas con ellos, aceptas, lo cumples y vuelves a cobrar.
 *
 * buildWorld.js coloca cada dador como NPC de mapa `type: 'quest_giver'` (con `id` = giverId y la
 * lista `quests`) en la casilla libre más cercana a `near`, igual que las hogueras. Así llegan a
 * web, Godot y servidor con los JSON de mapas. Ver systems/SideQuests.js para la lógica.
 *
 * objective.event 'kill': derrotar `count` monstruos cuyo npcTypeId esté en `npcTypeIds`
 * (vacío = cualquiera). Ver data/onlineSpawns.js para los ids (1 goblin, 3 lobo, 14 babosa...).
 * objective.event 'collect': reunir `count` unidades de `itemId` en el inventario. El progreso sale
 * del inventario (no se guarda) y al canjear la misión se consumen esas unidades.
 * reward: { gold, experience, skillPoints, items: [{ itemId, quantity }] } (itemId = ITEM_TYPES de la web).
 * skillPoints: puntos de habilidad sin gastar (los mismos que da subir de nivel).
 * repeatable: si es true, tras cobrarla vuelve a estar disponible.
 */
export const QUEST_GIVERS = [
  { id: 'quest_giver_candelaria', map: 'newbie_city', near: [26, 16], name: 'Abuela Candelaria' },
  { id: 'quest_giver_benito', map: 'fields_brook', near: [22, 14], name: 'Pastor Benito' },
  { id: 'quest_giver_guayre', map: 'forest_outskirts_1', near: [26, 22], name: 'Leñador Guayre' }
];

export const SIDE_QUESTS = [
  {
    id: 'sq_goblin_ears',
    giverId: 'quest_giver_candelaria',
    name: 'Ladrones de gofio',
    intro: 'Ay, mi niño... Los goblins de los campos del arroyo me han robado los sacos de gofio. ¿Les darías un escarmiento a tres de ellos?',
    description: 'Derrota a 3 goblins en los campos al este de la ciudad.',
    readyText: '¡Ya no se atreverán a volver! Toma, te lo has ganado.',
    activeText: '¿Ya les diste su merecido? Los goblins rondan por el arroyo, saliendo de la ciudad.',
    doneText: 'Gracias a ti vuelvo a tener gofio para el potaje. ¡Que Dios te lo pague!',
    objective: { event: 'kill', npcTypeIds: [1, 4], count: 3, label: 'Goblins derrotados' },
    reward: { gold: 90, experience: 60, items: [{ itemId: 'POTION_RED', quantity: 3 }] }
  },
  {
    id: 'sq_brook_slimes',
    giverId: 'quest_giver_benito',
    name: 'Babosas en el abrevadero',
    intro: 'Las babosas se han metido en el arroyo y mis cabras no quieren beber. Si acabas con cinco, te pago bien.',
    description: 'Derrota a 5 babosas en los campos del arroyo.',
    readyText: '¡Mira cómo beben ahora las cabras! Aquí tienes lo prometido.',
    activeText: 'Todavía veo babosas en el agua... Ánimo, que tú puedes.',
    doneText: 'El arroyo está limpio. Las cabras y yo te lo agradecemos.',
    objective: { event: 'kill', npcTypeIds: [14], count: 5, label: 'Babosas derrotadas' },
    reward: { gold: 60, experience: 40, items: [{ itemId: 'POTION_BLUE', quantity: 2 }] }
  },
  {
    id: 'sq_outskirts_wolves',
    giverId: 'quest_giver_guayre',
    name: 'Aullidos en el sendero',
    intro: 'Una manada de lobos no me deja trabajar en el bosque. Espanta a cuatro de ellos y te recompensaré.',
    description: 'Derrota a 4 lobos en las afueras del bosque.',
    readyText: '¡Por fin silencio! Toma esto, aventurero.',
    activeText: 'Aún se oyen aullidos entre los pinos. Ten cuidado, muerden fuerte.',
    doneText: 'Ya puedo talar tranquilo. Si vuelven, sabré a quién llamar.',
    objective: { event: 'kill', npcTypeIds: [3, 5], count: 4, label: 'Lobos derrotados' },
    reward: { gold: 150, experience: 100, items: [{ itemId: 'POTION_RED', quantity: 2 }] }
  },
  {
    id: 'sq_wolf_pelts',
    giverId: 'quest_giver_guayre',
    name: 'Pieles para el invierno',
    intro: 'El invierno en la cumbre es duro y mi choza está llena de rendijas. Si me traes cinco pieles de lobo, te enseñaré los trucos que aprendí en el monte.',
    description: 'Reúne 5 pieles (las sueltan los lobos de las afueras del bosque) y llévaselas a Guayre.',
    readyText: '¡Cinco pieles buenas! Dámelas y te cuento lo que sé del monte.',
    activeText: 'Los lobos de entre los pinos dejan buenas pieles. Tráeme cinco.',
    doneText: 'Ya tengo la choza bien abrigada. Que te aprovechen esos trucos.',
    objective: { event: 'collect', itemId: 'PELT', count: 5, label: 'Pieles reunidas' },
    reward: { gold: 20, skillPoints: 3 }
  }
];
