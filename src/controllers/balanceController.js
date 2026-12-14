/**
 * Informe de equilibrio (simulación de combates) para el panel de admin.
 * GET /api/admin/balance[?refresh=1] → { success, report } (systems/BalanceReport.js)
 */
import { getBalanceReport } from '../systems/BalanceReport.js';

export function getBalance(req, res) {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'moderator')) {
    return res.status(403).json({ success: false, message: 'Solo admin o moderador' });
  }
  try {
    const report = getBalanceReport({ refresh: req.query?.refresh === '1' });
    res.json({ success: true, report });
  } catch (e) {
    console.error('❌ Informe de equilibrio:', e);
    res.status(500).json({ success: false, message: 'No se pudo generar el informe' });
  }
}
