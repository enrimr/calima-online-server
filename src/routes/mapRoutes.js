import express from 'express';
import { getMapManifest, getMapBundle, getMapById } from '../controllers/mapController.js';

const router = express.Router();

// Rutas públicas: los mapas no son secretos y se necesitan antes de entrar al juego
router.get('/manifest', getMapManifest);
router.get('/bundle', getMapBundle);
router.get('/:mapId', getMapById);

export default router;
