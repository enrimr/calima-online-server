import User from '../models/User.js';
import { signAccessToken, verifyAccessToken, bearerToken } from '../systems/AuthToken.js';
import { validateRegistration, validateLogin, validateNewPassword } from '../systems/AuthValidation.js';

const generateToken = (userId) => signAccessToken(userId);

// @desc    Registrar nuevo usuario
// @route   POST /api/auth/register
// @access  Public
export const register = async (req, res) => {
  try {
    const check = validateRegistration(req.body);
    if (check.error) {
      return res.status(400).json({ success: false, message: check.error });
    }
    const { username, email, password } = check.value;

    // Verificar si el usuario ya existe
    const userExists = await User.findOne({
      $or: [{ username }, { email }]
    });

    if (userExists) {
      return res.status(400).json({
        success: false,
        message: userExists.username === username
          ? 'El nombre de usuario ya está en uso'
          : 'El email ya está registrado'
      });
    }

    // Crear nuevo usuario
    const user = await User.create({
      username,
      email,
      password
    });

    // Generar token
    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      message: 'Usuario registrado exitosamente',
      data: {
        userId: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        token
      }
    });
  } catch (error) {
    console.error('Error en registro:', error);
    
    // Manejo de errores de validación de Mongoose
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        success: false,
        message: messages[0] || 'Error de validación'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Error al registrar usuario'
    });
  }
};

// @desc    Iniciar sesión
// @route   POST /api/auth/login
// @access  Public
export const login = async (req, res) => {
  try {
    const check = validateLogin(req.body);
    if (check.error) {
      return res.status(400).json({ success: false, message: check.error });
    }
    const { username, password } = check.value;

    // Buscar usuario (incluir password para comparar)
    const user = await User.findOne({ username }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    // Verificar contraseña
    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Credenciales inválidas'
      });
    }

    // Verificar si está baneado
    if (user.isBannedCheck()) {
      return res.status(403).json({
        success: false,
        message: user.bannedUntil
          ? `Cuenta baneada hasta ${user.bannedUntil.toLocaleString()}. Razón: ${user.banReason}`
          : `Cuenta baneada permanentemente. Razón: ${user.banReason}`
      });
    }

    // Verificar si está activo
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Cuenta desactivada. Contacta al administrador'
      });
    }

    // Actualizar último login
    await user.updateLastLogin();

    // Generar token
    const token = generateToken(user._id);

    res.json({
      success: true,
      message: 'Inicio de sesión exitoso',
      data: {
        userId: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        lastLogin: user.lastLogin,
        token
      }
    });
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({
      success: false,
      message: 'Error al iniciar sesión'
    });
  }
};

// @desc    Obtener perfil del usuario actual
// @route   GET /api/auth/me
// @access  Private
export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    res.json({
      success: true,
      data: {
        userId: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        isBanned: user.isBanned,
        lastLogin: user.lastLogin,
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    console.error('Error al obtener perfil:', error);
    res.status(500).json({
      success: false,
      message: 'Error al obtener perfil'
    });
  }
};

// @desc    Cambiar contraseña
// @route   PUT /api/auth/change-password
// @access  Private
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Por favor proporciona la contraseña actual y la nueva'
      });
    }

    const pwError = validateNewPassword(newPassword);
    if (pwError) {
      return res.status(400).json({ success: false, message: pwError });
    }

    // Buscar usuario con contraseña
    const user = await User.findById(req.user.userId).select('+password');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Usuario no encontrado'
      });
    }

    // Verificar contraseña actual
    const isPasswordValid = await user.comparePassword(currentPassword);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Contraseña actual incorrecta'
      });
    }

    // Actualizar contraseña
    // passwordChangedAt invalida los tokens anteriores (se resta 1 s para que el nuevo token valga)
    user.password = newPassword;
    user.passwordChangedAt = new Date(Date.now() - 1000);
    await user.save();

    res.json({
      success: true,
      message: 'Contraseña actualizada exitosamente',
      data: { token: generateToken(user._id) }
    });
  } catch (error) {
    console.error('Error al cambiar contraseña:', error);
    res.status(500).json({
      success: false,
      message: 'Error al cambiar contraseña'
    });
  }
};

// @desc    Verificar token
// @route   GET /api/auth/verify-token
// @access  Public
export const verifyToken = async (req, res) => {
  try {
    const { user } = await verifyAccessToken(bearerToken(req), (id) => User.findById(id));
    res.json({
      success: true,
      data: {
        userId: user._id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    res.status(401).json({
      success: false,
      message: 'Token inválido o expirado'
    });
  }
};
