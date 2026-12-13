/**
 * Misión de bienvenida «Primeros pasos»: una cadena de pasos que enseña a jugar
 * (moverse, usar el chat, combatir, curarse) y da oro y experiencia al completar cada paso.
 *
 * El servidor es quien lleva el progreso y da las recompensas (una sola vez por paso).
 * Casi todos los pasos los detecta el propio servidor (player_move, chat_message, recompensa de NPC);
 * los que solo ocurren en el cliente (usar una poción) llegan con el evento `tutorial_action`,
 * limitado a CLIENT_TUTORIAL_ACTIONS.
 *
 * Al cliente se le envía `quest_update` con tutorialSnapshot() (al entrar y en cada avance).
 */

export const TUTORIAL_QUEST = {
  id: 'tutorial',
  name: 'Primeros pasos',
  steps: [
    {
      event: 'move', count: 10,
      title: 'Da tus primeros pasos',
      description: 'Camina 10 casillas por la ciudad.',
      hint: 'Muévete con WASD o las flechas; en el móvil, con el joystick.',
      reward: { gold: 10, experience: 10 }
    },
    {
      event: 'chat', count: 1,
      title: 'Saluda a los demás',
      description: 'Escribe un mensaje en el chat.',
      hint: 'Pulsa Enter, escribe un saludo y vuelve a pulsar Enter; en el móvil, toca el botón de chat, escribe y pulsa Enviar.',
      reward: { gold: 10, experience: 10 }
    },
    {
      event: 'kill', count: 1,
      title: 'Tu primera caza',
      description: 'Derrota a una criatura fuera de la ciudad.',
      hint: 'Ponte al lado de una criatura, mírala y ataca con Espacio (en el móvil, el botón de ataque).',
      reward: { gold: 25, experience: 25 }
    },
    {
      event: 'use_potion', count: 1,
      title: 'Recupérate',
      description: 'Usa una poción de tu inventario.',
      hint: 'Abre el inventario y usa una poción roja para recuperar vida (o una azul para el maná).',
      reward: { gold: 15, experience: 10 }
    },
    {
      event: 'kill', count: 3,
      title: 'Cazador novato',
      description: 'Derrota a 3 criaturas más.',
      hint: 'Con el oro ganado podrás comprar mejor equipo a los mercaderes de la ciudad.',
      reward: { gold: 100, experience: 50 }
    }
  ]
};

/** Acciones que el cliente puede reportar (las demás las detecta el servidor). */
export const CLIENT_TUTORIAL_ACTIONS = ['use_potion'];

export function initialTutorialState() {
  return { step: 0, progress: 0, done: false };
}

/** Normaliza el estado guardado (personajes antiguos no lo tienen). */
export function normalizeTutorialState(saved) {
  const steps = TUTORIAL_QUEST.steps.length;
  if (!saved) return initialTutorialState();
  const step = Math.max(0, Math.min(steps, Number(saved.step) || 0));
  const done = Boolean(saved.done) || step >= steps;
  return { step: done ? steps : step, progress: done ? 0 : Math.max(0, Number(saved.progress) || 0), done };
}

/**
 * Aplica un evento al estado (no muta el original).
 * @returns {{ state, changed: boolean, completedStep: object|null, finished: boolean }}
 */
export function applyTutorialEvent(state, event, amount = 1) {
  const current = normalizeTutorialState(state);
  if (current.done) return { state: current, changed: false, completedStep: null, finished: false };
  const step = TUTORIAL_QUEST.steps[current.step];
  if (step.event !== event) return { state: current, changed: false, completedStep: null, finished: false };

  const progress = current.progress + Math.max(1, amount);
  if (progress < step.count) {
    return { state: { ...current, progress }, changed: true, completedStep: null, finished: false };
  }
  const next = current.step + 1;
  const finished = next >= TUTORIAL_QUEST.steps.length;
  return {
    state: { step: next, progress: 0, done: finished },
    changed: true,
    completedStep: step,
    finished
  };
}

/** Datos para el cliente (evento quest_update). */
export function tutorialSnapshot(state) {
  const s = normalizeTutorialState(state);
  const step = s.done ? null : TUTORIAL_QUEST.steps[s.step];
  return {
    id: TUTORIAL_QUEST.id,
    name: TUTORIAL_QUEST.name,
    done: s.done,
    stepIndex: s.step,
    totalSteps: TUTORIAL_QUEST.steps.length,
    progress: s.progress,
    current: step && {
      title: step.title, description: step.description, hint: step.hint,
      count: step.count, reward: step.reward
    }
  };
}

/**
 * Registra un evento del tutorial para un jugador conectado.
 * El progreso vive en memoria (player.tutorial, cargado en join_game) y solo se guarda en BD
 * al completar un paso, junto con la recompensa.
 *
 * @param {object} deps - { io, Character, player, socketId }
 */
export async function recordTutorialEvent({ io, Character, player, socketId }, event, amount = 1) {
  if (!player || !player.tutorial || player.tutorial.done) return null;
  const result = applyTutorialEvent(player.tutorial, event, amount);
  if (!result.changed) return null;
  // Actualizar en memoria antes de cualquier await: eventos seguidos no repiten la recompensa
  player.tutorial = result.state;

  if (!result.completedStep) {
    io.to(socketId).emit('quest_update', tutorialSnapshot(result.state));
    return result;
  }

  try {
    const character = await Character.findById(player.characterId);
    if (!character) return result;
    const { gold, experience } = result.completedStep.reward;
    character.tutorial = result.state;
    character.stats.gold = (character.stats.gold || 0) + gold;
    const exp = character.addExperience(experience);
    if (result.finished) {
      character.statistics = character.statistics || {};
      character.statistics.questsCompleted = (character.statistics.questsCompleted || 0) + 1;
    }
    await character.save();

    if (exp.levelUps.length > 0) {
      player.level = exp.currentLevel;
      player.maxHp = character.stats.maxHp;
      if (!player.isGhost && player.isAlive !== false) player.hp = character.stats.hp;
      io.to(socketId).emit('level_up', {
        skillPoints: character.skillPoints ?? 0,
        levelsGained: exp.levelUps.length,
        newLevel: exp.currentLevel,
        currentExp: exp.currentExp,
        expForNext: exp.expForNext,
        newMaxHp: character.stats.maxHp,
        newMaxMana: character.stats.maxMana,
        newMaxStamina: character.stats.maxStamina,
        currentHp: character.stats.hp,
        currentMana: character.stats.mana,
        currentStamina: character.stats.stamina,
        newStats: exp.levelUps[exp.levelUps.length - 1].newStats,
        levelUpDetails: exp.levelUps
      });
    }
    io.to(socketId).emit('stats_update', {
      experience: exp.currentExp,
      expForNext: exp.expForNext,
      gold: character.stats.gold,
      level: exp.currentLevel
    });
    io.to(socketId).emit('quest_update', {
      ...tutorialSnapshot(result.state),
      completed: { title: result.completedStep.title, reward: result.completedStep.reward },
      finished: result.finished
    });
  } catch (error) {
    console.error('❌ Error al guardar el progreso del tutorial:', error);
  }
  return result;
}
