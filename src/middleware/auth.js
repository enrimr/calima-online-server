import { verifyAccessToken, bearerToken, AuthError } from '../systems/AuthToken.js';
import User from '../models/User.js';

// Middleware para proteger rutas
export const protect = async (req, res, next) => {
  try {
    const { user } = await verifyAccessToken(bearerToken(req), (id) => User.findById(id).select('-password'));
    req.user = { userId: user._id, username: user.username, role: user.role };
    next();
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Error en middleware de autenticación:', error);
    res.status(500).json({ success: false, message: 'Error en autenticación' });
  }
};

// Middleware para roles específicos
export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'No autorizado'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'No tienes permisos para realizar esta acción'
      });
    }

    next();
  };
};

// Middleware para verificar ownership de personaje
export const checkCharacterOwnership = async (req, res, next) => {
  try {
    const Character = (await import('../models/Character.js')).default;
    
    const character = await Character.findById(req.params.id);

    if (!character) {
      return res.status(404).json({
        success: false,
        message: 'Personaje no encontrado'
      });
    }

    // Verificar que el personaje pertenezca al usuario o que sea admin
    if (character.userId.toString() !== req.user.userId.toString() && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'No tienes permiso para acceder a este personaje'
      });
    }

    next();
  } catch (error) {
    console.error('Error al verificar ownership:', error);
    res.status(500).json({
      success: false,
      message: 'Error al verificar permisos'
    });
  }
};