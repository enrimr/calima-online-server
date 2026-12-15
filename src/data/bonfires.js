/**
 * Hogueras (inspiradas en Dark Souls): puntos de descanso repartidos por las zonas salvajes.
 *
 * buildWorld.js las coloca como NPC `type: 'bonfire'` en la casilla libre y alcanzable más cercana
 * a `near` (sin tocar el terreno). Así llegan a los tres juegos con los JSON de mapas.
 * Ver systems/Bonfire.js para lo que hacen.
 */
export const BONFIRES = [
  { id: 'bonfire_fields_brook', map: 'fields_brook', near: [26, 18], name: 'Hoguera del Arroyo' },
  { id: 'bonfire_high_pasture', map: 'fields_high_pasture', near: [30, 22], name: 'Hoguera del Pinar' },
  { id: 'bonfire_far_west', map: 'fields_far_west', near: [30, 20], name: 'Hoguera de las Calas' },
  { id: 'bonfire_outskirts_1', map: 'forest_outskirts_1', near: [30, 20], name: 'Hoguera del Sendero' },
  { id: 'bonfire_outskirts_3', map: 'forest_outskirts_3', near: [28, 20], name: 'Hoguera de los Bandidos' },
  { id: 'bonfire_tamadaba', map: 'tamadaba_pines', near: [30, 20], name: 'Hoguera de Tamadaba' },
  { id: 'bonfire_dark_center', map: 'dark_forest_center', near: [24, 20], name: 'Hoguera del Ermitaño' },
  { id: 'bonfire_garajonay', map: 'garajonay_forest', near: [30, 20], name: 'Hoguera de la Laurisilva' },
  { id: 'bonfire_roque_nublo', map: 'roque_nublo', near: [30, 20], name: 'Hoguera del Roque' },
  { id: 'bonfire_pass_middle', map: 'mountain_pass_middle', near: [30, 20], name: 'Hoguera del Paso' },
  { id: 'bonfire_pass_upper', map: 'mountain_pass_upper', near: [30, 20], name: 'Hoguera de las Nieves' },
  { id: 'bonfire_sunny_coast', map: 'sunny_coast', near: [30, 16], name: 'Hoguera de las Caracolas' },
  { id: 'bonfire_desert_ruins', map: 'desert_ruins', near: [30, 20], name: 'Hoguera de las Ruinas' },
  { id: 'bonfire_volcano', map: 'volcano_crater', near: [30, 20], name: 'Hoguera del Cráter' }
];
