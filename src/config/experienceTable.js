/**
 * Tabla de Experiencia de Calima Online
 * Tabla de experiencia con una escala más moderna y accesible
 * 
 * Cada valor es la EXP necesaria para pasar del nivel anterior a ese nivel (no es acumulada).
 * Ajustada con el simulador (npm run sim:balance): en la zona de su nivel hacen falta
 * ~5 combates para subir a nivel 2, ~17 a nivel 10, ~30 a nivel 20 y ~40 a nivel 28.
 *
 * Características:
 * - Niveles iniciales más rápidos (mejor retención de jugadores)
 * - Curva exponencial suave en niveles bajos
 * - Progresión más lineal en niveles altos
 * - Máximo nivel: 50
 */

export const EXPERIENCE_TABLE = {
  1: 0,
  2: 160,
  3: 300,
  4: 460,
  5: 620,
  6: 880,
  7: 1150,
  8: 1400,
  9: 1700,
  10: 2150,
  11: 2600,
  12: 3050,
  13: 3700,
  14: 4200,
  15: 4950,
  16: 6000,
  17: 7000,
  18: 7950,
  19: 9050,
  20: 10500,
  21: 12000,
  22: 13500,
  23: 15500,
  24: 17500,
  25: 19500,
  26: 22500,
  27: 25000,
  28: 27500,
  29: 30500,
  30: 34000,
  31: 36500,
  32: 40000,
  33: 44000,
  34: 48000,
  35: 51500,
  36: 57000,
  37: 62000,
  38: 67000,
  39: 72000,
  40: 79500,
  41: 85500,
  42: 92500,
  43: 100000,
  44: 110000,
  45: 120000,
  46: 130000,
  47: 140000,
  48: 150000,
  49: 160000,
  50: 175000
};

/**
 * Obtiene la experiencia necesaria para el siguiente nivel
 * @param {number} currentLevel - Nivel actual del personaje
 * @returns {number} Experiencia necesaria para el siguiente nivel
 */
export function getExpForNextLevel(currentLevel) {
  if (currentLevel >= 50) {
    return EXPERIENCE_TABLE[50]; // Máximo nivel alcanzado
  }
  
  const nextLevel = currentLevel + 1;
  return EXPERIENCE_TABLE[nextLevel] || 0;
}

/**
 * Obtiene la experiencia total acumulada hasta un nivel
 * @param {number} level - Nivel objetivo
 * @returns {number} Experiencia total acumulada
 */
export function getTotalExpForLevel(level) {
  let totalExp = 0;
  for (let i = 2; i <= level && i <= 50; i++) {
    totalExp += EXPERIENCE_TABLE[i];
  }
  return totalExp;
}

/**
 * Calcula el progreso porcentual hacia el siguiente nivel
 * @param {number} currentLevel - Nivel actual
 * @param {number} currentExp - Experiencia actual
 * @returns {number} Porcentaje de progreso (0-100)
 */
export function getExpProgress(currentLevel, currentExp) {
  if (currentLevel >= 50) {
    return 100; // Nivel máximo alcanzado
  }
  
  const expNeeded = getExpForNextLevel(currentLevel);
  return Math.min(100, (currentExp / expNeeded) * 100);
}

/**
 * Calcula cuántos niveles se pueden subir con la experiencia actual
 * @param {number} currentLevel - Nivel actual
 * @param {number} currentExp - Experiencia actual
 * @returns {object} { levels: number, remainingExp: number }
 */
export function calculateLevelUps(currentLevel, currentExp) {
  let level = currentLevel;
  let exp = currentExp;
  let levelsGained = 0;
  
  while (level < 50 && exp >= getExpForNextLevel(level)) {
    exp -= getExpForNextLevel(level);
    level++;
    levelsGained++;
  }
  
  return {
    levels: levelsGained,
    remainingExp: exp,
    newLevel: level
  };
}

/**
 * Modificadores de experiencia por clase
 * Algunas clases reciben más o menos exp por sus roles
 */
export const CLASS_EXP_MODIFIERS = {
  guerrero: 1.0,    // Estándar
  mago: 0.95,       // Ganan menos por ser más poderosos
  arquero: 1.0,     // Estándar
  clerigo: 0.95,    // Ganan menos por sus habilidades de soporte
  asesino: 1.05,    // Ganan más por ser de alto riesgo
  paladin: 0.95,    // Ganan menos por ser más resistentes
  bardo: 1.0,       // Estándar
  ladron: 1.05,     // Ganan más por ser de alto riesgo
  bandido: 1.0,     // Estándar
  cazador: 1.0,     // Estándar
  druida: 0.95,     // Ganan menos por sus habilidades
  trabajador: 1.1,  // Ganan más por ser de soporte
  pirata: 1.0,      // Estándar
  trampantojo: 1.0, // Estándar (ya pagan su ventaja con poca vida)
  pastor: 1.0       // Estándar
};

/**
 * Aplica el modificador de clase a la experiencia ganada
 * @param {number} exp - Experiencia base
 * @param {string} characterClass - Clase del personaje
 * @returns {number} Experiencia modificada
 */
export function applyClassModifier(exp, characterClass) {
  const modifier = CLASS_EXP_MODIFIERS[characterClass] || 1.0;
  return Math.floor(exp * modifier);
}

export default EXPERIENCE_TABLE;