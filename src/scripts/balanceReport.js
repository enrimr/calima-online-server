/**
 * Informe de equilibrio en consola: node src/scripts/balanceReport.js [--json]
 * (el mismo que muestra el panel de admin en «Balanceo»).
 */
import { buildBalanceReport } from '../systems/BalanceReport.js';

const r = buildBalanceReport();
if (process.argv.includes('--json')) { console.log(JSON.stringify(r)); process.exit(0); }

const LABEL = { ok: 'ok', easy: 'FÁCIL', hard: 'DIFÍCIL', slow: 'LENTO' };
console.log(`== Cada monstruo a su nivel: guerrero con Espada | mago con Flecha mágica (${r.fightsPerCell} combates) ==`);
console.log('monstruo'.padEnd(24), 'niv', 'golpes', 'seg', 'vida-', 'veredicto', '| golpes', 'vida-');
for (const m of r.atDesign) {
  console.log(m.name.padEnd(24), String(m.designLevel).padEnd(3), String(m.sword.hits).padEnd(6), String(m.sword.seconds).padEnd(4),
    `${m.sword.loss}%`.padEnd(6), LABEL[m.sword.verdict].padEnd(9), '|', String(m.magicArrow.hits).padEnd(6), `${m.magicArrow.loss}%`);
}
console.log('\n== Golpes para matar a nivel 1 ==');
console.log('monstruo'.padEnd(24), r.loadouts.map(l => l.name.slice(0, 10).padEnd(10)).join(' '));
for (const m of r.monsters.filter(m => m.designLevel <= 5)) {
  console.log(m.name.padEnd(24), r.loadouts.map(l => String(r.matrix[m.id][l.id][0].hits).padEnd(10)).join(' '));
}
console.log('\n== Clases ==');
console.log('clase'.padEnd(11), 'min->5', 'min->10', 'horas->28', 'muertes');
for (const c of r.classes) console.log(c.cls.padEnd(11), String(c.minutesTo5).padEnd(6), String(c.minutesTo10).padEnd(7), String(c.hoursToTarget).padEnd(9), c.deaths);
console.log(`\nVeredictos: ${JSON.stringify(r.summary.verdicts)} · nivel 1-5: ${r.summary.earlyAvgHits} golpes, ${r.summary.earlyAvgLoss}% vida · ${r.ms} ms`);
