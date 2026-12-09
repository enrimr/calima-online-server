/**
 * Informe del simulador de equilibrio: node src/scripts/simulateBalance.js [nivelObjetivo] [clase]
 */
import { MONSTER_BALANCE } from '../config/balance.js';
import { fightStats, simulateRun, SIM_CLASSES, CLASS_PLAYSTYLE } from '../systems/BalanceSim.js';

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
const cls = process.argv[3] || 'guerrero';
const run = simulateRun({ targetLevel: target, cls });
console.log(`\n== Partida simulada de ${cls} hasta nivel ${target} ==`);
console.log('nivel combates minutos total(h) oro  equipo');
for (const l of run.levels) {
  console.log(String(l.level).padEnd(5), String(l.kills).padEnd(8), l.minutes.toFixed(1).padEnd(7), (l.totalMinutes / 60).toFixed(1).padEnd(8), String(l.gold).padEnd(4), l.gear);
}
const s = run.stats;
console.log(`\nCombates: ${s.kills}, muertes: ${s.deaths}, pociones: ${s.potions} (${s.potionGold} de ${s.earned} oro ganado = ${(s.potionGold / s.earned * 100).toFixed(0)}%), visitas al sacerdote: ${s.priestVisits}`);

console.log(`\n== Todas las clases hasta nivel ${target} ==`);
console.log('clase'.padEnd(11), 'estilo'.padEnd(7), 'horas', 'muertes', 'pociones%', 'flechas%', 'meditando%', 'vida perdida/combate (niv 1/6/12/20/24)');
for (const c of SIM_CLASSES) {
  const r = simulateRun({ targetLevel: target, cls: c });
  const st = r.stats, last = r.levels[r.levels.length - 1];
  const loss = [[1, 1], [6, 4], [12, 6], [20, 8], [24, 9]]
    .map(([L, id]) => fightStats({ level: L, typeId: id, cls: c, weapon: 'SWORD', spells: ['MAGIC_ARROW', 'FIREBALL'] }).hpLossPct.toFixed(0) + '%').join(' ');
  const pct = v => `${(v * 100).toFixed(0)}%`;
  console.log(c.padEnd(11), CLASS_PLAYSTYLE[c].style.padEnd(7), (last.totalMinutes / 60).toFixed(1).padEnd(5), String(st.deaths).padEnd(7),
    pct(st.potionGold / st.earned).padEnd(9), pct(st.arrowGold / st.earned).padEnd(8), pct(st.restSeconds / st.seconds).padEnd(10), loss);
}

console.log('\n== Objetos de inicio (config/startingKits.js): sin kit -> con kit ==');
console.log('clase'.padEnd(11), 'min a niv 5'.padEnd(14), 'min a niv 10'.padEnd(14), 'oro a niv 10'.padEnd(14), 'horas a niv', target);
const at = (r, L) => r.levels.find(l => l.level === L) || r.levels[r.levels.length - 1];
for (const c of SIM_CLASSES) {
  const [a, b] = [false, true].map(kit => simulateRun({ targetLevel: target, cls: c, kit }));
  const cmp = (f) => `${f(a)} -> ${f(b)}`.padEnd(14);
  console.log(c.padEnd(11), cmp(r => at(r, 5).totalMinutes.toFixed(0)), cmp(r => at(r, 10).totalMinutes.toFixed(0)),
    cmp(r => at(r, 10).gold), cmp(r => (at(r, target).totalMinutes / 60).toFixed(1)));
}
