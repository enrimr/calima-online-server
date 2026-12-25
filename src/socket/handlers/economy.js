// ===== ECONOMÍA: embarcaciones, herrería, tiendas, fabricación, recolección y lingotes en el suelo =====
// Todo lo hace el servidor con SU inventario, oro, posición y equipo; el cliente solo pide la acción
// y copia el inventario que le devuelve.
import { shopBuy, shopSell, shopsNear, craftItem, gatherAttempt, GatherNodes, tradingExp } from '../../systems/Economy.js';
import { smithCraft, gainSmithingExp, dropSmelted, pickupSmelted } from '../../systems/Smithing.js';
import { publicDrop, isThrownBy } from '../../systems/GroundItems.js';
import { dropGold, pickupGold, isGoldDrop, GOLD_ITEM } from '../../systems/GoldDrops.js';
import { collectPickupUpdate } from '../../systems/SideQuests.js';
import { hasFairy, FAIRY_PICKUP_RANGE } from '../../systems/FairySystem.js';
import { positionFrom } from '../../systems/NeighborView.js';
import { consumeWood, checkVesselRequirements, addBoatItem, hasAnyVessel, isVessel, VESSELS, BOAT_ITEM } from '../../systems/Boat.js';

export default function registerEconomyHandlers(socket, ctx) {
  const {
    connectedPlayers, mapManager, merchantStock, resourceNodes, stockOf,
    trainSkill, acceptReportedInventory, lockInventory, characterAction, groundItems, io
  } = ctx;

  // Construir una embarcación con madera (VESSELS): permite navegar por el agua.
  // Va en la cola del socket: un update_stats anterior (con la madera aún en el inventario) no
  // puede guardarse DESPUÉS de construir la barca y devolver la madera gastada.
  socket.on('build_boat', characterAction('build_boat', ({ player, character, data }) => {
    // Embarcación pedida: Barca (por defecto), Carabela, Nao o Barco pirata
    const vessel = isVessel(data.vessel) ? data.vessel : BOAT_ITEM;
    const v = VESSELS[vessel];
    const owned = (character.inventory || []).some(it => it && it.itemId === vessel);
    // Barca construida antes de que fuera un objeto (solo el flag hasBoat): se le da el objeto
    const legacyBoat = vessel === BOAT_ITEM && character.hasBoat && !hasAnyVessel(character.inventory);
    if (owned || legacyBoat) {
      player.hasBoat = true;
      const fix = addBoatItem(character.inventory, vessel);
      const reply = () => socket.emit('boat_built', { hasBoat: true, alreadyHad: true, vessel, inventory: fix.inventory });
      if (!fix.added) return reply();
      character.inventory = fix.inventory;
      character.markModified('inventory');
      return reply;
    }
    // El inventario lo reporta el cliente (igual que en update_stats); si llega, se usa el más reciente
    acceptReportedInventory(socket, player, character, data.inventory);
    // Serrucho, Carpintería mínima y (Barco pirata) clase Pirata; el cliente reporta su nivel, como el inventario
    const carpentry = Math.max(Number(character.skills?.carpentry) || 0, Math.min(100, Number(data.carpentry) || 0));
    const req = checkVesselRequirements(vessel, character.inventory, carpentry, character.class);
    if (!req.ok) return socket.emit('boat_build_failed', { ...req, vessel });
    if (character.skills) character.skills.carpentry = carpentry;
    const result = consumeWood(character.inventory, v.wood);
    if (!result.ok) return socket.emit('boat_build_failed', { reason: 'not_enough_wood', have: result.have, need: v.wood, vessel });
    // La madera se gasta y la embarcación entra en el inventario como objeto (se ve en el admin)
    const withBoat = addBoatItem(result.inventory, vessel);
    character.inventory = withBoat.inventory;
    character.hasBoat = true;
    character.markModified('inventory');
    return () => {
      player.hasBoat = true;
      console.log(`⛵ ${player.username} ha construido: ${v.name}`);
      socket.emit('boat_built', { hasBoat: true, vessel, inventory: withBoat.inventory });
    };
  }));

  // Herrería (fundir y forjar): la valida el servidor con SU posición del jugador y los NPCs de su mapa
  // (herrero a 4 casillas), el nivel de Herrería y los materiales. Así no se salta manipulando el navegador.
  socket.on('smith_craft', characterAction('smith_craft', ({ player, character, data }) => {
    const recipe = String(data.recipe || '');
    // Inventario más reciente del cliente, pero sin lingotes inventados (solo salen de aquí)
    acceptReportedInventory(socket, player, character, data.inventory);
    // Nivel: el guardado en el servidor (lo que reporte el cliente se ignora)
    const skill = Math.max(1, Math.min(100, Number(character.skills?.blacksmithing) || 0));
    const r = smithCraft({
      result: recipe, qty: data.qty, inventory: character.inventory, skill,
      pos: player.position, npcs: mapManager.getMapNPCs(player.map)
    });
    if (!r.ok) {
      const { inventory, ...fail } = r;
      return socket.emit('smith_craft_failed', { recipe, ...fail, inventory });
    }
    character.inventory = r.inventory;
    // La Herrería sube aquí, por cada unidad hecha (misma exp y fórmula que el web)
    const g = gainSmithingExp({ level: skill, exp: character.smithingExp, recipe, made: r.made });
    if (!character.skills) character.skills = {};
    character.skills.blacksmithing = g.level;
    character.smithingExp = g.exp;
    character.markModified('inventory');
    character.markModified('skills');
    return () => {
      // Que un update_stats que ya iba de camino (con los materiales sin gastar) no pise el resultado
      lockInventory(player);
      socket.emit('smith_crafted', { recipe, made: r.made, inventory: r.inventory, skill: g.level, skillExp: g.exp, levelsGained: g.levelsGained });
    };
  }, {
    before: (player, data) => !player.isGhost || (socket.emit('smith_craft_failed', { recipe: String(data.recipe || ''), reason: 'ghost' }), false)
  }));

  // Compras, fabricación y recolección (Economy.js). `run` devuelve
  // { ok, r, event, done } y aquí se aplica el inventario, se guarda y se contesta.
  const economyAction = (name, run) => characterAction(name, async ({ player, character, data }) => {
    // Inventario más reciente del cliente (solo bajadas y créditos del servidor)
    acceptReportedInventory(socket, player, character, data.inventory);
    const reply = await run({ player, character, data });
    if (!reply.ok) {
      return socket.emit(`${name}_failed`, { ...reply.event, reason: reply.r.reason, have: reply.r.have, need: reply.r.need, gold: character.stats.gold, inventory: character.inventory });
    }
    character.inventory = reply.r.inventory;
    character.markModified('inventory');
    return () => {
      // Que un update_stats que ya iba de camino no pise el resultado
      lockInventory(player);
      socket.emit(reply.done, { ...reply.event, gold: character.stats.gold, inventory: reply.r.inventory });
    };
  }, {
    before: (player, data) => !player.isGhost || (socket.emit(`${name}_failed`, { ...data, inventory: undefined, reason: 'ghost' }), false)
  });

  socket.on('shop_buy', economyAction('shop_buy', async ({ player, character, data }) => {
    const r = shopBuy({
      itemId: data.itemId, qty: data.qty, inventory: character.inventory, gold: character.stats.gold,
      pos: player.position, npcs: mapManager.getMapNPCs(player.map), stock: merchantStock, map: player.map
    });
    const event = { itemId: String(data.itemId || ''), qty: r.qty ?? data.qty, cost: r.cost };
    if (!r.ok) return { ok: false, r: { ...r, need: data.qty }, event };
    character.stats.gold = r.gold;
    character.markModified('stats');
    // Comercio lo sube el servidor (más oro, más exp; tradingExp del web)
    event.training = trainSkill(character, 'TRADING', tradingExp(r.cost));
    event.stock = stockOf(player.map, r.npc);
    return { ok: true, r, event, done: 'shop_bought' };
  }));

  // Ventas: el servidor quita los objetos y paga el oro a su precio (la web ya no manda el oro)
  socket.on('shop_sell', economyAction('shop_sell', async ({ player, character, data }) => {
    const r = shopSell({
      itemId: data.itemId, qty: data.qty, inventory: character.inventory, gold: character.stats.gold,
      pos: player.position, npcs: mapManager.getMapNPCs(player.map), stock: merchantStock, map: player.map
    });
    const event = { itemId: String(data.itemId || ''), qty: r.qty ?? data.qty, earned: r.earned };
    if (!r.ok) return { ok: false, r, event };
    character.stats.gold = r.gold;
    character.markModified('stats');
    event.training = trainSkill(character, 'TRADING', tradingExp(r.earned));
    event.stock = stockOf(player.map, r.npc);
    return { ok: true, r, event, done: 'shop_sold' };
  }));

  // Existencias del mercader más cercano a (x, y) entre los que el jugador tiene al lado
  socket.on('shop_stock', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    const near = shopsNear(mapManager.getMapNPCs(player.map), player.position);
    const at = { x: Number(data?.x), y: Number(data?.y) };
    const npc = Number.isFinite(at.x) && Number.isFinite(at.y)
      ? [...near].sort((a, b) => Math.max(Math.abs(a.x - at.x), Math.abs(a.y - at.y)) - Math.max(Math.abs(b.x - at.x), Math.abs(b.y - at.y)))[0]
      : near[0];
    socket.emit('shop_stock', { x: data?.x, y: data?.y, stock: stockOf(player.map, npc) });
  });

  // Árboles y vetas del mapa: los decide el servidor (ResourceNodes.js)
  socket.on('get_resource_nodes', (data) => {
    const player = connectedPlayers.get(socket.id);
    if (!player) return;
    const map = String(data?.map || player.map || '');
    if (!mapManager.getMap(map)) return socket.emit('resource_nodes', { map, nodes: [] });
    socket.emit('resource_nodes', { map, nodes: resourceNodes.nodes(map).map(({ type, x, y }) => ({ type, x, y })) });
  });

  socket.on('craft_item', economyAction('craft_item', async ({ character, data }) => {
    const r = craftItem({ profession: data.profession, result: data.recipe, qty: data.qty, inventory: character.inventory, skills: character.skills });
    const event = { profession: String(data.profession || ''), recipe: String(data.recipe || ''), made: r.made, produced: r.produced, result: r.recipe?.result };
    // La profesión la sube el servidor: exp de la receta por unidad hecha (como el web)
    if (r.ok) event.training = trainSkill(character, r.recipe.skill, r.recipe.exp, r.made);
    return r.ok ? { ok: true, r, event, done: 'item_crafted' } : { ok: false, r, event };
  }));

  socket.on('gather_attempt', economyAction('gather_attempt', async ({ player, character, data }) => {
    const state = (player.gatherState ||= { lastAt: 0, nodes: new GatherNodes() });
    const r = gatherAttempt({
      resourceType: data.resourceType, x: data.x, y: data.y, map: player.map, pos: player.position,
      weapon: [data.weapon, character.equipment?.weapon].find(w => w && character.inventory.some(it => it.itemId === w)), skills: character.skills, inventory: character.inventory, state,
      isWater: (m, x, y) => mapManager.isWater(m, x, y),
      hasNode: (m, type, x, y) => resourceNodes.has(m, type, x, y)
    });
    const event = { resourceType: String(data.resourceType || ''), x: data.x, y: data.y, succeeded: r.succeeded, items: r.items, remaining: r.remaining, total: r.total, depleted: r.depleted };
    // 10 de exp si sale, 5 si no (gainSkillExperience del web)
    if (r.ok) event.training = trainSkill(character, r.skill, r.succeeded ? 10 : 5);
    return r.ok ? { ok: true, r, event, done: 'gathered' } : { ok: false, r, event };
  }));

  // Objetos tirados al suelo: el servidor guarda cada montón (GroundItems) y lo comparte con todo el
  // mapa. Lo recoge el primero que esté al lado, sea quien sea.
  socket.on('ground_drop', characterAction('ground_drop', ({ player, character, data }) => {
    const itemId = String(data.itemId || '');
    // Inventario más reciente del cliente (sin objetos inventados), como en smith_craft
    acceptReportedInventory(socket, player, character, data.inventory);
    const owner = String(player.characterId);
    if (!groundItems.canDrop(owner)) {
      return socket.emit('ground_drop_failed', { itemId, reason: 'too_many', inventory: character.inventory });
    }
    // Oro: sale del oro guardado en el servidor (entero, > 0 y no más del que tiene)
    if (itemId === GOLD_ITEM) {
      if (player.isGhost) return socket.emit('ground_drop_failed', { itemId, reason: 'ghost', gold: character.stats.gold, inventory: character.inventory });
      const g = dropGold({ gold: character.stats.gold, amount: data.qty, pos: player.position, map: player.map });
      if (!g.ok) return socket.emit('ground_drop_failed', { itemId, reason: g.reason, gold: g.gold, inventory: character.inventory });
      character.stats.gold = g.gold;
      character.markModified('stats');
      return () => {
        const { drop, evicted } = groundItems.add(g.drop, owner);
      drop.thrownBy = owner; // el hada de quien lo tira no lo recoge
        lockInventory(player); // que un update_stats con el oro de antes no lo devuelva
        const pub = publicDrop(drop);
        socket.emit('ground_dropped', { ...pub, mine: true, gold: g.gold, inventory: character.inventory });
        socket.to(drop.map).emit('ground_item_added', pub);
        for (const old of evicted) io.to(old.map).emit('ground_item_removed', { dropId: old.dropId, map: old.map });
        console.log(`💰 ${player.username} tiró ${g.drop.qty} de oro en ${drop.map} (${drop.x},${drop.y})`);
      };
    }
    const r = dropSmelted({ inventory: character.inventory, itemId, qty: data.qty, pos: player.position, map: player.map });
    if (!r.ok) return socket.emit('ground_drop_failed', { itemId, reason: r.reason, inventory: r.inventory });
    character.inventory = r.inventory;
    character.markModified('inventory');
    return () => {
      const { drop, evicted } = groundItems.add(r.drop, owner);
      drop.thrownBy = owner;
      lockInventory(player);
      const pub = publicDrop(drop);
      socket.emit('ground_dropped', { ...pub, mine: true, inventory: r.inventory });
      socket.to(drop.map).emit('ground_item_added', pub);
      for (const old of evicted) io.to(old.map).emit('ground_item_removed', { dropId: old.dropId, map: old.map });
    };
  }));

  let claimed = null; // montón quitado del suelo mientras se guarda (si falla, vuelve)
  socket.on('ground_pickup', characterAction('ground_pickup', ({ player, character, data }) => {
    const dropId = String(data.dropId || '');
    if (player.isGhost) return socket.emit('ground_pickup_failed', { dropId, reason: 'ghost', inventory: character.inventory });
    const drop = groundItems.get(dropId);
    // Mundo continuo: un montón de un mapa contiguo se mide desde el mapa del jugador (mismo alcance)
    const at = drop && drop.map !== player.map ? positionFrom(player.map, drop, drop.map, (id) => mapManager.getMap(id)) : null;
    const reach = at ? { ...drop, x: at.x, y: at.y, map: player.map } : drop;
    // Que desaparezca para todos: los de su mapa y, si se recoge desde el otro lado, los del mapa del jugador
    const announceRemoved = () => {
      socket.to(drop.map).emit('ground_item_removed', { dropId, map: drop.map, by: socket.id });
      if (at) socket.to(player.map).emit('ground_item_removed', { dropId, map: drop.map, by: socket.id });
    };
    // Inventario más reciente del cliente (sin objetos inventados), como en smith_craft
    acceptReportedInventory(socket, player, character, data.inventory);
    // El hada de los novatos (nivel ≤ 7) trae lo que está a unas casillas
    const range = data.fairy && hasFairy(player) ? FAIRY_PICKUP_RANGE : undefined;
    // ...pero no lo que ha tirado el propio jugador (aunque esté al otro lado del borde); a mano sí
    if (data.fairy && isThrownBy(drop, player.characterId)) {
      return socket.emit('ground_pickup_failed', { dropId, reason: 'own_drop', gold: character.stats.gold, inventory: character.inventory });
    }
    // Oro: se suma al oro del servidor (no ocupa hueco en el inventario)
    if (isGoldDrop(drop)) {
      const g = pickupGold({ gold: character.stats.gold, drop: reach, pos: player.position, map: player.map, range });
      if (!g.ok) return socket.emit('ground_pickup_failed', { dropId, reason: g.reason, gold: g.gold, inventory: character.inventory });
      claimed = groundItems.take(dropId);
      character.stats.gold = g.gold;
      character.markModified('stats');
      return () => {
        claimed = null;
        lockInventory(player);
        socket.emit('ground_picked', { dropId, itemId: drop.itemId, qty: drop.qty, gold: g.gold, inventory: character.inventory });
        announceRemoved();
      };
    }
    const r = pickupSmelted({ inventory: character.inventory, drop: reach, pos: player.position, map: player.map, range });
    if (!r.ok) return socket.emit('ground_pickup_failed', { dropId, reason: r.reason, inventory: r.inventory });
    // Se quita ya: otro jugador que lo pida mientras se guarda recibe 'unknown'
    claimed = groundItems.take(dropId);
    character.inventory = r.inventory;
    character.markModified('inventory');
    return () => {
      claimed = null;
      lockInventory(player);
      socket.emit('ground_picked', { dropId, itemId: drop.itemId, qty: drop.qty, inventory: r.inventory });
      announceRemoved();
      // Misiones de coleccionar (p. ej. pieles del Leñador): cuenta lo recogido del suelo
      const quests = player.sideQuests ? collectPickupUpdate(player.sideQuests, drop.itemId, r.inventory) : null;
      if (quests) socket.emit('side_quests_update', quests);
    };
  }, {
    onError: () => { if (claimed) groundItems.restore(claimed); claimed = null; }
  }));
}
