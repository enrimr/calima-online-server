/**
 * Evento «todos contra todos»: las ciudades (mapas safeZone) son zona segura para todos los
 * jugadores salvo que un admin/moderador active este evento. Mientras dure, se puede pelear
 * entre jugadores en las ciudades del evento sin ganar criminalidad.
 *
 * Estado en memoria: { active, maps: null (todas las ciudades) | [mapId], startedBy, startedAt, endsAt }
 */
export const PVP_EVENT_MAX_MINUTES = 240;

export class PvpEvent {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.state = null;
  }

  /** Arranca (o sustituye) el evento. minutes ∈ [1, 240]; maps vacío = todas las ciudades */
  start({ by, minutes = 30, maps = null } = {}) {
    const m = Math.floor(Number(minutes));
    if (!Number.isFinite(m) || m < 1 || m > PVP_EVENT_MAX_MINUTES) {
      return { error: `La duración debe estar entre 1 y ${PVP_EVENT_MAX_MINUTES} minutos` };
    }
    const list = Array.isArray(maps) ? [...new Set(maps.map(String).filter(Boolean))] : [];
    const startedAt = this.now();
    this.state = {
      active: true,
      maps: list.length ? list : null,
      startedBy: String(by || 'admin'),
      startedAt,
      endsAt: startedAt + m * 60000
    };
    return { event: this.status() };
  }

  stop() {
    const was = this.isActive();
    this.state = null;
    return { stopped: was };
  }

  isActive() {
    if (this.state && this.now() >= this.state.endsAt) this.state = null;
    return !!this.state;
  }

  /** ¿El evento cubre este mapa? */
  coversMap(mapId) {
    if (!this.isActive()) return false;
    return !this.state.maps || this.state.maps.includes(mapId);
  }

  status() {
    if (!this.isActive()) return { active: false };
    return { ...this.state, maps: this.state.maps ? [...this.state.maps] : null };
  }
}

/**
 * ¿Se puede pegar a otro jugador en este mapa?
 * Fuera de las ciudades siempre; en una ciudad solo con un evento activo que la cubra.
 */
export function pvpAllowed({ mapId, isSafeZone, event }) {
  if (!isSafeZone) return { allowed: true, inEvent: false };
  if (event && event.coversMap(mapId)) return { allowed: true, inEvent: true };
  return { allowed: false, inEvent: false, reason: 'Estás en una ciudad: aquí no se puede atacar a otros jugadores' };
}
