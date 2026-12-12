import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WATER_TILE = 1; // TILES.WATER: navegable solo con barca
// Puertas de la capa "doors" (TileTypes.js del cliente)
const DOOR_OPEN_TILES = [9, 17];    // DOOR_OPEN_LEFT, DOOR_OPEN_RIGHT
const DOOR_CLOSED_TILES = [16, 18]; // DOOR_CLOSED_LEFT, DOOR_CLOSED_RIGHT

/**
 * MapManager - Sistema de gestión de mapas del servidor
 * 
 * Responsabilidades:
 * - Cargar todos los mapas en memoria al iniciar
 * - Validar movimientos de jugadores (colisiones)
 * - Proporcionar información sobre tiles específicos
 * - Gestionar portales y transiciones
 */
class MapManager {
    constructor() {
        this.maps = new Map();
        // Metadatos para sincronizar mapas con los clientes (el servidor es el maestro)
        this.mapMeta = new Map(); // mapId -> { id, name, hash, size, updatedAt }
        this.mapsVersion = null;
        // Estado de las puertas que han tocado los jugadores: mapId -> Map("x,y" -> abierta)
        this.doorStates = new Map();
        this.mapsDirectory = path.join(__dirname, '../data/maps');
        
        // Tiles que bloquean el movimiento (basado en el cliente)
        // El cliente considera caminables: GRASS (0), FLOOR (6), PATH (8), FLOOR_INTERIOR (11)
        // Por lo tanto, todos los demás están bloqueados
        this.BLOCKED_TILES = {
            base: [2,3, 4, 5, 15, 24, 26, 27, 22, 23, 34, 36, 37], // 4 = montaña/bordes, 5 = paredes, 14-15 = puertas cerradas
            props: [2, 3, 22, 23, 26, 27, 29, 24, 36, 37] // 2 y 3 = árboles/obstáculos
        };
        
        // Tiles explícitamente caminables
        this.WALKABLE_TILES = {
            // Mismo criterio que isTileWalkable() del cliente (TileTypes.js):
            // 14 = DOOR_SHADOW (entrada de edificios), 19 = WINDOW_WALKABLE, 28 = SEASHELL, 38 = BRIDGE
            base: [0, 6, 8, 9, 11, 14, 17, 19, 20, 21, 28, 31, 32, 38]
        };
    }

    /**
     * Carga todos los mapas desde el directorio de datos
     */
    async loadAllMaps() {
        try {
            console.log('[MapManager] Cargando mapas desde:', this.mapsDirectory);
            
            const files = fs.readdirSync(this.mapsDirectory);
            const jsonFiles = files.filter(f => f.endsWith('.json'));
            
            this.maps.clear();
            this.doorStates.clear();
            this.mapMeta.clear();

            for (const file of jsonFiles.sort()) {
                const mapId = file.replace('.json', '');
                const filePath = path.join(this.mapsDirectory, file);
                const raw = fs.readFileSync(filePath, 'utf8');
                const mapData = JSON.parse(raw);
                
                this.maps.set(mapId, mapData);
                this.mapMeta.set(mapId, {
                    id: mapId,
                    name: mapData.name || mapId,
                    // Hash del contenido normalizado: cambia solo si cambian los datos del mapa
                    hash: crypto.createHash('sha256').update(JSON.stringify(mapData)).digest('hex').slice(0, 16),
                    size: Buffer.byteLength(raw, 'utf8'),
                    updatedAt: fs.statSync(filePath).mtime.toISOString()
                });
                console.log(`[MapManager] ✓ Mapa cargado: ${mapId} (${mapData.name})`);
            }
            
            this.mapsVersion = crypto.createHash('sha256')
                .update([...this.mapMeta.values()].map(m => `${m.id}:${m.hash}`).join('|'))
                .digest('hex').slice(0, 16);

            console.log(`[MapManager] Total de mapas cargados: ${this.maps.size} (versión ${this.mapsVersion})`);
            return true;
        } catch (error) {
            console.error('[MapManager] Error cargando mapas:', error);
            throw error;
        }
    }

    /**
     * Obtiene un mapa por su ID
     */
    getMap(mapId) {
        return this.maps.get(mapId);
    }

    /**
     * Manifiesto de mapas para que los clientes comprueben qué deben descargar
     * @returns {{ version: string, maps: Array<{id,name,hash,size,updatedAt}> }}
     */
    getManifest() {
        return {
            version: this.mapsVersion,
            maps: [...this.mapMeta.values()]
        };
    }

    /**
     * Hash del contenido de un mapa (o null si no existe)
     */
    getMapHash(mapId) {
        return this.mapMeta.get(mapId)?.hash || null;
    }

    /**
     * Obtiene todos los IDs de mapas disponibles
     */
    getAllMapIds() {
        return Array.from(this.maps.keys());
    }

    /**
     * Verifica si una posición es caminable en un mapa
     * @param {string} mapId - ID del mapa
     * @param {number} x - Coordenada X
     * @param {number} y - Coordenada Y
     * @returns {boolean} true si es caminable, false si está bloqueado
     */
    isWalkable(mapId, x, y) {
        const map = this.maps.get(mapId);
        if (!map) {
            console.warn(`[MapManager] Mapa no encontrado: ${mapId}`);
            return false;
        }

        const layers = map.layers;
        if (!layers) {
            console.warn(`[MapManager] Mapa sin capas: ${mapId}`);
            return false;
        }

        // Verificar límites del mapa
        if (!layers.base || !layers.base[y] || layers.base[y][x] === undefined) {
            return false; // Fuera de límites
        }

        // Verificar capa base (terrain)
        const baseTile = layers.base[y][x];
        
        // Usar lista de tiles explícitamente caminables (más confiable que lista de bloqueados)
        if (!this.WALKABLE_TILES.base.includes(baseTile)) {
            return false; // Tile no está en la lista de caminables
        }

        // Verificar capa de props (árboles, rocas, etc.)
        if (layers.props && layers.props[y] && layers.props[y][x]) {
            const propTile = layers.props[y][x];
            if (this.BLOCKED_TILES.props.includes(propTile)) {
                return false; // Prop bloqueado
            }
        }

        // Puertas: el servidor lleva su estado (abierta/cerrada) y es igual para todos;
        // solo bloquean las cerradas
        if (this.isDoorTile(mapId, x, y) && !this.isDoorOpen(mapId, x, y)) {
            return false;
        }

        return true; // La posición es caminable
    }

    /**
     * ¿Hay una puerta (abierta o cerrada) en la capa de puertas?
     */
    isDoorTile(mapId, x, y) {
        const tile = this.maps.get(mapId)?.layers?.doors?.[y]?.[x];
        return DOOR_OPEN_TILES.includes(tile) || DOOR_CLOSED_TILES.includes(tile);
    }

    /**
     * Estado actual de una puerta: el cambiado por los jugadores o, si nadie la ha tocado, el del mapa
     */
    isDoorOpen(mapId, x, y) {
        const override = this.doorStates.get(mapId)?.get(`${x},${y}`);
        if (override !== undefined) return override;
        return DOOR_OPEN_TILES.includes(this.maps.get(mapId)?.layers?.doors?.[y]?.[x]);
    }

    /**
     * Todas las puertas de un mapa con su estado actual (para enviarlas al entrar al mapa)
     * @returns {Array<{x:number,y:number,open:boolean}>}
     */
    getDoorStates(mapId) {
        const doors = this.maps.get(mapId)?.layers?.doors;
        const result = [];
        if (!Array.isArray(doors)) return result;
        doors.forEach((row, y) => (row || []).forEach((_, x) => {
            if (this.isDoorTile(mapId, x, y)) result.push({ x, y, open: this.isDoorOpen(mapId, x, y) });
        }));
        return result;
    }

    /**
     * Un jugador abre/cierra una puerta. Tiene que estar al lado (o encima) y,
     * para cerrarla, no puede haber nadie en el umbral. Las puertas dobles (hojas
     * contiguas en la misma fila) se abren y cierran juntas.
     * @param {object} opts - { fromX, fromY, open?: boolean (estado pedido; si falta, alterna),
     *                          occupied(x, y) => boolean }
     * @returns {{ok:true, open:boolean, doors:Array<{x,y}>} | {ok:false, reason:string}}
     */
    toggleDoor(mapId, x, y, { fromX, fromY, open, occupied } = {}) {
        if (!Number.isInteger(x) || !Number.isInteger(y) || !this.isDoorTile(mapId, x, y)) {
            return { ok: false, reason: 'No hay ninguna puerta ahí' };
        }
        if (!Number.isFinite(fromX) || !Number.isFinite(fromY) ||
            Math.abs(fromX - x) + Math.abs(fromY - y) > 1) {
            return { ok: false, reason: 'La puerta no está a tu alcance' };
        }
        const target = typeof open === 'boolean' ? open : !this.isDoorOpen(mapId, x, y);
        // Hoja pulsada + hojas contiguas de la misma puerta
        const leaves = [{ x, y }];
        for (const dir of [-1, 1]) {
            for (let nx = x + dir; this.isDoorTile(mapId, nx, y); nx += dir) leaves.push({ x: nx, y });
        }
        if (!target && typeof occupied === 'function' && leaves.some(d => occupied(d.x, d.y))) {
            return { ok: false, reason: 'No puedes cerrar la puerta: hay alguien en el umbral' };
        }
        if (!this.doorStates.has(mapId)) this.doorStates.set(mapId, new Map());
        const states = this.doorStates.get(mapId);
        const doors = leaves.filter(d => this.isDoorOpen(mapId, d.x, d.y) !== target);
        for (const d of doors) states.set(`${d.x},${d.y}`, target);
        return { ok: true, open: target, doors };
    }

    /** true si la casilla es agua (navegable con barca) */
    isWater(mapId, x, y) {
        const base = this.maps.get(mapId)?.layers?.base;
        return !!base && base[y]?.[x] === WATER_TILE;
    }

    /**
     * Valida un movimiento de un jugador
     * @param {string} mapId - ID del mapa actual
     * @param {number} fromX - Posición X actual
     * @param {number} fromY - Posición Y actual
     * @param {number} toX - Posición X destino
     * @param {number} toY - Posición Y destino
     * @returns {Object} { valid: boolean, reason?: string, portal?: Object }
     */
    validateMovement(mapId, fromX, fromY, toX, toY, { hasBoat = false } = {}) {
        // Verificar que el movimiento sea adyacente (una casilla)
        const dx = Math.abs(toX - fromX);
        const dy = Math.abs(toY - fromY);
        
        if (dx > 1 || dy > 1 || (dx === 0 && dy === 0)) {
            return {
                valid: false,
                reason: 'Movimiento inválido: debe ser a una casilla adyacente'
            };
        }

        // Verificar que la casilla destino sea caminable
        if (!this.isWalkable(mapId, toX, toY) && !(hasBoat && this.isWater(mapId, toX, toY))) {
            return {
                valid: false,
                reason: 'Posición bloqueada'
            };
        }

        // Verificar si hay un portal en la posición destino
        const portal = this.getPortalAt(mapId, toX, toY);
        
        return {
            valid: true,
            portal: portal || null
        };
    }

    /**
     * Valida un cambio de mapa pedido por el cliente: solo se permite cruzando un borde
     * conectado (adjacentMaps) o pisando un portal del mapa actual que lleve a ese mapa.
     * Holguras: el último paso antes del cambio puede no haberse sincronizado (EDGE_SLACK),
     * el web recoloca los portales en la casilla caminable más cercana (radio < 10) y web y
     * Godot recolocan la llegada si cae en un muro (LANDING_SLACK).
     * @returns {{ valid: boolean, reason?: string, via?: 'edge'|'portal' }}
     */
    validateMapChange(fromMap, fromX, fromY, toMap, toX, toY) {
        const EDGE_SLACK = 2;
        const PORTAL_SLACK = 10;
        const LANDING_SLACK = 10;
        const isInt = (n) => Number.isInteger(n);
        if (![fromX, fromY, toX, toY].every(isInt)) {
            return { valid: false, reason: 'Coordenadas inválidas' };
        }
        const from = this.maps.get(fromMap);
        if (!from) return { valid: false, reason: 'Mapa de origen desconocido' };
        if (!this.maps.has(toMap)) return { valid: false, reason: 'Mapa de destino desconocido' };

        const dest = this.getMapDimensions(toMap);
        if (toX < 0 || toY < 0 || toX >= dest.width || toY >= dest.height) {
            return { valid: false, reason: 'Posición de llegada fuera del mapa' };
        }

        const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

        // Portales del mapa actual hacia el destino
        for (const portal of from.portals || []) {
            if (portal.targetMap !== toMap) continue;
            if (dist(fromX, fromY, portal.x, portal.y) > PORTAL_SLACK) continue;
            const tx = Number.isInteger(portal.targetX) ? portal.targetX : toX;
            const ty = Number.isInteger(portal.targetY) ? portal.targetY : toY;
            if (dist(toX, toY, tx, ty) <= LANDING_SLACK) return { valid: true, via: 'portal' };
        }

        // Bordes conectados: se sale por un lado y se aparece por el opuesto
        const src = this.getMapDimensions(fromMap);
        const adjacent = from.adjacentMaps || {};
        const edges = {
            north: { near: fromY <= EDGE_SLACK, ex: fromX, ey: dest.height - 2 },
            south: { near: fromY >= src.height - 1 - EDGE_SLACK, ex: fromX, ey: 1 },
            east: { near: fromX >= src.width - 1 - EDGE_SLACK, ex: 1, ey: fromY },
            west: { near: fromX <= EDGE_SLACK, ex: dest.width - 2, ey: fromY }
        };
        for (const [dir, edge] of Object.entries(edges)) {
            if (adjacent[dir] !== toMap || !edge.near) continue;
            if (dist(toX, toY, edge.ex, edge.ey) <= LANDING_SLACK) return { valid: true, via: 'edge' };
        }

        return { valid: false, reason: `Cambio de mapa no permitido: ${fromMap} -> ${toMap}` };
    }

    /**
     * Obtiene un portal en una posición específica
     * @param {string} mapId - ID del mapa
     * @param {number} x - Coordenada X
     * @param {number} y - Coordenada Y
     * @returns {Object|null} Portal si existe, null si no
     */
    getPortalAt(mapId, x, y) {
        const map = this.maps.get(mapId);
        if (!map || !map.portals) {
            return null;
        }

        return map.portals.find(portal => portal.x === x && portal.y === y) || null;
    }

    /**
     * Obtiene la posición de spawn inicial de un mapa
     * @param {string} mapId - ID del mapa
     * @returns {Object|null} { x, y } o null si no existe
     */
    getSpawnPosition(mapId) {
        const map = this.maps.get(mapId);
        if (!map || !map.playerSpawn) {
            return null;
        }

        return {
            x: map.playerSpawn.x,
            y: map.playerSpawn.y
        };
    }

    /**
     * Obtiene información sobre NPCs en un mapa
     * @param {string} mapId - ID del mapa
     * @returns {Array} Lista de NPCs del mapa
     */
    getMapNPCs(mapId) {
        const map = this.maps.get(mapId);
        return map?.npcs || [];
    }

    /**
     * Obtiene información sobre enemigos en un mapa
     * @param {string} mapId - ID del mapa
     * @returns {Object|null} Configuración de enemigos o null
     */
    getMapEnemies(mapId) {
        const map = this.maps.get(mapId);
        return map?.enemies || null;
    }

    /**
     * Verifica si un mapa es zona segura (no PvP)
     * @param {string} mapId - ID del mapa
     * @returns {boolean}
     */
    isSafeZone(mapId) {
        const map = this.maps.get(mapId);
        return map?.safeZone || false;
    }

    /**
     * Obtiene las dimensiones de un mapa
     * @param {string} mapId - ID del mapa
     * @returns {Object} { width, height }
     */
    getMapDimensions(mapId) {
        const map = this.maps.get(mapId);
        if (!map || !map.layers || !map.layers.base) {
            return { width: 0, height: 0 };
        }

        const height = map.layers.base.length;
        const width = height > 0 ? map.layers.base[0].length : 0;

        return { width, height };
    }

    /**
     * Encuentra una posición caminable aleatoria en un mapa
     * @param {string} mapId - ID del mapa
     * @param {number} maxAttempts - Número máximo de intentos
     * @returns {Object|null} { x, y } o null si no encuentra
     */
    findRandomWalkablePosition(mapId, maxAttempts = 100) {
        const { width, height } = this.getMapDimensions(mapId);
        
        if (width === 0 || height === 0) {
            return null;
        }

        for (let i = 0; i < maxAttempts; i++) {
            const x = Math.floor(Math.random() * width);
            const y = Math.floor(Math.random() * height);
            
            if (this.isWalkable(mapId, x, y)) {
                return { x, y };
            }
        }

        return null; // No se encontró posición caminable
    }

    /**
     * Obtiene estadísticas de los mapas cargados
     */
    getStats() {
        const stats = {
            totalMaps: this.maps.size,
            maps: []
        };

        for (const [mapId, map] of this.maps) {
            const dimensions = this.getMapDimensions(mapId);
            stats.maps.push({
                id: mapId,
                name: map.name,
                type: map.type,
                safeZone: map.safeZone,
                dimensions: dimensions,
                hasPortals: (map.portals || []).length > 0,
                hasNPCs: (map.npcs || []).length > 0,
                hasEnemies: !!map.enemies
            });
        }

        return stats;
    }
}

// Singleton instance
let instance = null;

export function getInstance() {
    if (!instance) {
        instance = new MapManager();
    }
    return instance;
}

export { MapManager };
