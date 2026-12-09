/**
 * Informe del simulador de equilibrio: node src/scripts/simulateBalance.js [nivelObjetivo]
 */
import { MONSTER_BALANCE } from '../config/balance.js';
import { fightStats, simulateRun } from '../systems/BalanceSim.js';

const NAMES = { 1: 'Goblin', 2: 'Araña Gigante', 3: 'Lobo Salvaje', 4: 'Goblin Bandido', 5: 'Lobo Sombrío',
  6: 'Araña de Cueva', 7: 'Orco Guerrero', 8: 'Huargo de Montaña', 9: 'Tejedora Abisal', 10: 'Señor de la Guerra' };

console.log('== Combate a nivel de diseño (vida perdida por combate) ==');
console.log('monstruo'.padEnd(20), 'nivel', 'sin arma', 'espada', 'esp.hierro+armadura');
for (const [id, m] of Object.entries(MONSTER_BALANCE).sort((a, b) => a[1].designLevel - b[1].designLevel)) {
  const L = m.designLevel;
  const fmt = r => `${r.hpLossPct.toFixed(0)}%${r.winRate < 1 ? ` (gana ${(r.winRate * 100).toFixed(0)}%)` : ''}`;
  const bare = fightStats({ level: L, typeId: Number(id) });
  const sword = fightStats({ level: L, typeId: Number(id), weapon: 'SWORD' });
  const full = fightStats({ level: L, typeId: Number(id), weapon: 'SWORD_IRON', equipment: { shield: 'SHIELD', helmet: 'HELMET_LEATHER', armor: 'ARMOR_LEATHER' } });
  console.log(NAMES[id].padEnd(20), String(L).padEnd(5), fmt(bare).padEnd(8), fmt(sword).padEnd(6), fmt(full));
}

const target = Number(process.argv[2]) || 28;
const run = simulateRun({ targetLevel: target });
console.log(`\n== Partida simulada de guerrero hasta nivel ${target} ==`);
console.log('nivel combates minutos total(h) oro  equipo');
for (const l of run.levels) {
  console.log(String(l.level).padEnd(5), String(l.kills).padEnd(8), l.minutes.toFixed(1).padEnd(7), (l.totalMinutes / 60).toFixed(1).padEnd(8), String(l.gold).padEnd(4), l.gear);
}
const s = run.stats;
console.log(`\nCombates: ${s.kills}, muertes: ${s.deaths}, pociones: ${s.potions} (${s.potionGold} de ${s.earned} oro ganado = ${(s.potionGold / s.earned * 100).toFixed(0)}%), visitas al sacerdote: ${s.priestVisits}`);
