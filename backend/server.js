const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const CryptoJS = require('crypto-js');
const { createHmac, randomBytes } = require('node:crypto');
require('dotenv').config();

const { query, pool } = require('./db');
const bookingWhatsApp = require('./booking-whatsapp');

const app = express();
const PORT = process.env.PORT || 3001;
if (process.env.NODE_ENV === 'production') {
  for (const name of ['JWT_SECRET', 'ENCRYPTION_KEY']) {
    if (!process.env[name] || process.env[name].length < 32) {
      throw new Error(name + ' must contain at least 32 characters in production');
    }
  }
}
if (process.env.TRUST_PROXY_HOPS) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
}
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'your-encryption-key-min-32-chars!!';

// Security Middleware
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

// CORS Configuration
const corsOptions = {
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};
app.use(cors(corsOptions));
app.use('/api/auth', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Body Parsing
const jsonParser = express.json({ limit: '10mb' });
app.use((req, res, next) => {
  if (req.method === 'POST' && ['/api/webhooks/stripe', '/api/webhooks/stripe-connect'].includes(req.path)) return next();
  return jsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate Limiting
const generalLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per 15 minutes
  message: { error: 'Too many authentication attempts, please try again later' },
  skipSuccessfulRequests: true,
});

const paymentLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 20, // 20 payment attempts per 5 minutes
  message: { error: 'Too many payment attempts, please try again later' },
});

app.use(generalLimiter);

// Encryption Helpers
const encrypt = (text) => {
  if (!text) return null;
  return CryptoJS.AES.encrypt(text, ENCRYPTION_KEY).toString();
};

const decrypt = (ciphertext) => {
  if (!ciphertext) return null;
  try {
    const bytes = CryptoJS.AES.decrypt(ciphertext, ENCRYPTION_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  } catch (e) {
    return null;
  }
};

// Authentication middleware
const authenticateToken = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  let user;
  try {
    user = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(403).json({ error: 'Invalid or expired token' });
  }

  try {
    const { rows: [account] } = await query(
      'SELECT role,session_version,temporary_password_expires_at FROM users WHERE id=$1 AND is_active', [user.id]
    );
    if (!account || account.session_version !== (user.sessionVersion ?? 0) ||
        account.role !== user.role || Boolean(account.temporary_password_expires_at) !== Boolean(user.temporary)) {
      return res.status(403).json({ error: 'Vuelve a iniciar sesión' });
    }
    if (user.temporary && !(req.method === 'PUT' && req.path === '/api/account/password')) {
      return res.status(403).json({ error: 'Cambia tu contraseña temporal para continuar' });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

// Role-based authorization
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
};

// ==================== STRIPE SETUP ====================
let stripe;
try {
  const stripeSecret = process.env.STRIPE_SECRET_KEY;
  if (stripeSecret && /^sk_(test|live)_/.test(stripeSecret)) {
    stripe = require('stripe')(stripeSecret);
  }
} catch (e) {
  console.log('Stripe not configured');
}

require('./owner-stripe')(app, authenticateToken, requireRole, stripe);

// ==================== PAYPAL SETUP ====================
const paypal = require('@paypal/checkout-server-sdk');
let paypalEnvironment;
let paypalClient;

const initPayPal = () => {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const mode = process.env.PAYPAL_MODE || 'sandbox';
  
  if (clientId && clientSecret) {
    paypalEnvironment = mode === 'live' 
      ? new paypal.core.LiveEnvironment(clientId, clientSecret)
      : new paypal.core.SandboxEnvironment(clientId, clientSecret);
    paypalClient = new paypal.core.PayPalHttpClient(paypalEnvironment);
    return true;
  }
  return false;
};

initPayPal();

// ==================== WEBPAY SETUP ====================
const { WebpayPlus } = require('transbank-sdk');
const { Options, IntegrationApiKeys, Environment, IntegrationCommerceCodes } = require('transbank-sdk');

let webpayConfigured = false;
let webpayCommerceCode = process.env.WEBPAY_COMMERCE_CODE || IntegrationCommerceCodes.WEBPAY_PLUS;
let webpayApiKey = process.env.WEBPAY_API_KEY || IntegrationApiKeys.WEBPAY;
let webpayEnvironment = process.env.WEBPAY_ENVIRONMENT || 'integration';

const initWebPay = () => {
  try {
    if (process.env.WEBPAY_ENABLED === 'true' && ['production', 'integration', 'test'].includes(webpayEnvironment)) {
      // Configurar WebPay según el entorno
      if (webpayEnvironment === 'production') {
        if (!process.env.WEBPAY_COMMERCE_CODE || !process.env.WEBPAY_API_KEY) return false;
        WebpayPlus.configureForProduction(webpayCommerceCode, webpayApiKey);
      } else if (webpayEnvironment === 'test') {
        WebpayPlus.configureForTesting();
      } else {
        // integration (desarrollo)
        WebpayPlus.configureForTesting();
      }
      webpayConfigured = true;
      console.log('✅ WebPay configured:', webpayEnvironment);
      return true;
    }
  } catch (e) {
    console.error('WebPay configuration error:', e);
  }
  return false;
};

initWebPay();

// ==================== AUTH ROUTES ====================

// Login
app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const result = await query(
      'SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL',
      [email.toLowerCase().trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }

    const user = result.rows[0];
    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }

    if (!user.is_active) {
      return res.status(403).json({ error: user.owner_approval_pending
        ? 'Tu cuenta de dueño está pendiente de aprobación'
        : 'Tu cuenta está desactivada. Contacta al administrador.' });
    }

    const temporary = !!user.temporary_password_expires_at;
    if (temporary && new Date(user.temporary_password_expires_at) <= new Date()) {
      return res.status(401).json({ error: 'La contraseña temporal venció. Contacta a tu encargado.' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, temporary, sessionVersion: user.session_version },
      JWT_SECRET,
      { expiresIn: temporary ? '15m' : '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        avatar: user.avatar,
        preferredCurrency: user.preferred_currency,
        mustChangePassword: temporary
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Register (only for clients)
app.post('/api/auth/register', authLimiter, async (req, res) => {
  try {
    const { firstName, lastName, email, password, phone } = req.body;

    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    // Check if email exists
    const existing = await query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create user (always client role for self-registration)
    const result = await query(
      `INSERT INTO users (first_name, last_name, email, password, phone, role)
       VALUES ($1, $2, $3, $4, $5, 'client')
       RETURNING *`,
      [firstName.trim(), lastName.trim(), email.toLowerCase().trim(), hashedPassword, phone?.trim()]
    );

    const user = result.rows[0];
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        avatar: user.avatar
      }
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== USER ROUTES ====================

// Create user (Admin only - for owners and cleaners)
app.post('/api/auth/owner-request', authLimiter, async (req, res, next) => {
  const { firstName, lastName, email, phone, password } = req.body;
  if (typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 ||
      typeof lastName !== 'string' || !lastName.trim() || lastName.length > 100 ||
      typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      (phone != null && (typeof phone !== 'string' || phone.length > 20)) ||
      typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ error: 'Revisa los datos y usa una contraseña de 12 caracteres o más, hasta 72 bytes' });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = await query(
      `INSERT INTO users (first_name, last_name, email, phone, password, role, is_active, owner_approval_pending)
       VALUES ($1,$2,$3,$4,$5,'owner',false,true) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [firstName.trim(), lastName.trim(), email.trim().toLowerCase(), phone?.trim(), hash]
    );
    if (!result.rowCount) return res.status(409).json({ error: 'Ya existe una cuenta o solicitud con este correo' });
    res.status(201).json({ pending: true });
  } catch (error) {
    next(error);
  }
});

app.post('/api/users', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const { firstName, lastName, email, password, phone, role } = req.body;

    if (!['owner', 'cleaner'].includes(role)) {
      return res.status(400).json({ error: 'Can only create owner or cleaner roles' });
    }

    if (typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 ||
        typeof lastName !== 'string' || !lastName.trim() || lastName.length > 100 ||
        typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        (phone != null && (typeof phone !== 'string' || phone.length > 20)) ||
        typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Revisa los datos de la cuenta y usa una contraseña de 12 caracteres o más' });
    }

    const existing = await query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await query(
      `INSERT INTO users (first_name, last_name, email, password, phone, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [firstName.trim(), lastName.trim(), email.toLowerCase().trim(), hashedPassword, phone?.trim(), role]
    );

    const user = result.rows[0];
    res.status(201).json({
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      avatar: user.avatar
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all users (Admin only)
app.get('/api/users', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query(
      `SELECT id, first_name, last_name, email, phone, role, is_active, owner_approval_pending, created_at
       FROM users WHERE deleted_at IS NULL ORDER BY owner_approval_pending DESC, created_at DESC`
    );
    res.json(result.rows.map(user => ({
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      isActive: user.is_active,
      approvalPending: user.owner_approval_pending,
      createdAt: user.created_at
    })));
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/users/:id/status', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  const id = Number(req.params.id);
  const { active } = req.body;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || typeof active !== 'boolean') {
    return res.status(400).json({ error: 'Estado de cuenta inválido' });
  }
  try {
    const { rows: [user] } = await query(
      `UPDATE users SET is_active=$2,owner_approval_pending=false,updated_at=now(),
        session_version=session_version + CASE WHEN is_active AND NOT $2 THEN 1 ELSE 0 END
       WHERE id=$1 AND role<>'admin' AND deleted_at IS NULL
       RETURNING id,is_active AS "isActive",owner_approval_pending AS "approvalPending"`,
      [id, active]
    );
    if (!user) return res.status(404).json({ error: 'Cuenta no disponible para este cambio' });
    res.json(user);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/users/:id', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    return res.status(400).json({ error: 'Cuenta inválida' });
  }
  try {
    const result = await query(
      `UPDATE users SET deleted_at=now(),is_active=false,owner_approval_pending=false,
        avatar=NULL,session_version=session_version+1,updated_at=now()
       WHERE id=$1 AND role<>'admin' AND deleted_at IS NULL RETURNING id`,
      [id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Cuenta no disponible para borrar' });
    res.json({ deleted: true });
  } catch (error) {
    next(error);
  }
});

require('./owner-whatsapp')(app, authenticateToken, requireRole, encrypt);

app.put('/api/account/profile', authenticateToken, async (req, res, next) => {
  const { firstName, lastName, phone, avatar, preferredCurrency } = req.body;
  if (preferredCurrency !== undefined && (req.user.role !== 'owner' || !['USD', 'CLP'].includes(preferredCurrency))) {
    return res.status(400).json({ error: 'Selecciona USD o CLP para la moneda predeterminada' });
  }
  if (typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 ||
      typeof lastName !== 'string' || !lastName.trim() || lastName.length > 100 ||
      typeof phone !== 'string' || phone.length > 20 ||
      (avatar !== undefined && avatar !== null && (typeof avatar !== 'string' || avatar.length > 350000 ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)))) {
    return res.status(400).json({ error: 'Revisa el nombre, teléfono y la foto de perfil' });
  }
  try {
    const result = await query(
      `UPDATE users SET first_name=$2,last_name=$3,phone=$4,avatar=CASE WHEN $6::boolean THEN $5 ELSE avatar END,
              preferred_currency=COALESCE($7, preferred_currency),updated_at=now()
       WHERE id=$1 AND is_active RETURNING first_name AS "firstName",last_name AS "lastName",phone,avatar,preferred_currency AS "preferredCurrency"`,
      [req.user.id, firstName.trim(), lastName.trim(), phone.trim(), avatar ?? null, avatar !== undefined, preferredCurrency ?? null]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Cuenta no disponible' });
    res.json(result.rows[0]);
  } catch (error) {
    next(error);
  }
});

app.put('/api/account/password', authenticateToken, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' ||
      newPassword.length < 12 || Buffer.byteLength(newPassword) > 72 || currentPassword === newPassword) {
    return res.status(400).json({ error: 'Usa una contraseña nueva de 12 caracteres o más, hasta 72 bytes' });
  }
  try {
    const { rows: [user] } = await query(
      'SELECT password FROM users WHERE id=$1 AND is_active AND ($2::boolean = false OR temporary_password_expires_at > now())',
      [req.user.id, req.user.temporary === true]
    );
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(403).json({ error: 'La contraseña actual es incorrecta o venció' });
    }

    const hash = await bcrypt.hash(newPassword, 12);
    const result = await query(
      'UPDATE users SET password=$2,temporary_password_expires_at=NULL,session_version=session_version+1,updated_at=now() WHERE id=$1 AND password=$3',
      [req.user.id, hash, user.password]
    );
    if (!result.rowCount) return res.status(409).json({ error: 'Vuelve a iniciar sesión' });
    res.json({ updated: true });
  } catch (error) {
    next(error);
  }
});

app.get('/api/team/cleaners', authenticateToken, requireRole(['owner']), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT u.id,u.first_name AS "firstName",u.last_name AS "lastName",u.email,
              ARRAY(SELECT a.property_id FROM cleaner_assignments a JOIN properties p ON p.id=a.property_id
                    WHERE a.cleaner_id=u.id AND p.owner_id=$1 AND p.archived_at IS NULL ORDER BY a.property_id) AS "propertyIds"
       FROM users u WHERE u.managing_owner_id=$1 AND u.role='cleaner' ORDER BY u.first_name,u.id`,
      [req.user.id]
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

function teamPropertyIds(input) {
  if (!Array.isArray(input) || input.length > 100 ||
      input.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) return null;
  return [...new Set(input)];
}

app.post('/api/team/cleaners', authenticateToken, requireRole(['owner']), async (req, res, next) => {
  const { firstName, lastName, email } = req.body;
  const propertyIds = teamPropertyIds(req.body.propertyIds);
  if (!propertyIds || typeof firstName !== 'string' || !firstName.trim() || firstName.length > 100 ||
      typeof lastName !== 'string' || !lastName.trim() || lastName.length > 100 ||
      typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ error: 'Revisa los datos del personal de limpieza' });
  }
  try {
    const temporaryPassword = randomBytes(18).toString('base64url');
    const hash = await bcrypt.hash(temporaryPassword, 12);
    const result = await query(
      `WITH owned AS (SELECT id FROM properties WHERE owner_id=$1 AND archived_at IS NULL AND id=ANY($5::int[]) FOR SHARE),
       account AS (
         INSERT INTO users (first_name,last_name,email,password,role,managing_owner_id,temporary_password_expires_at)
         SELECT $2,$3,$4,$6,'cleaner',$1,now()+interval '48 hours'
         WHERE (SELECT count(*) FROM owned)=cardinality($5::int[])
         RETURNING id,temporary_password_expires_at
       ), assigned AS (
         INSERT INTO cleaner_assignments (cleaner_id,property_id)
         SELECT account.id,owned.id FROM account CROSS JOIN owned
       ) SELECT id,temporary_password_expires_at AS "expiresAt" FROM account`,
      [req.user.id, firstName.trim(), lastName.trim(), email.trim().toLowerCase(), propertyIds, hash]
    );
    if (!result.rowCount) return res.status(403).json({ error: 'Solo puedes asignar tus propios activos' });
    res.set('Cache-Control', 'no-store').status(201).json({ ...result.rows[0], temporaryPassword });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'El correo ya está registrado' });
    next(error);
  }
});

app.put('/api/team/cleaners/:id/assignments', authenticateToken, requireRole(['owner']), async (req, res, next) => {
  const id = Number(req.params.id);
  const propertyIds = teamPropertyIds(req.body.propertyIds);
  if (!propertyIds || !Number.isInteger(id) || id < 1 || id > 2147483647) {
    return res.status(400).json({ error: 'Asignación inválida' });
  }
  let connection;
  try {
    connection = await pool.connect();
    await connection.query('BEGIN');
    const member = await connection.query(
      "SELECT id FROM users WHERE id=$1 AND managing_owner_id=$2 AND role='cleaner' FOR UPDATE", [id, req.user.id]);
    const owned = await connection.query(
      'SELECT id FROM properties WHERE owner_id=$1 AND archived_at IS NULL AND id=ANY($2::int[]) FOR SHARE', [req.user.id, propertyIds]);
    if (!member.rowCount || owned.rowCount !== propertyIds.length) {
      await connection.query('ROLLBACK');
      return res.status(403).json({ error: 'Solo puedes administrar tu equipo y tus activos' });
    }
    await connection.query('DELETE FROM cleaner_assignments WHERE cleaner_id=$1', [id]);
    await connection.query(
      'INSERT INTO cleaner_assignments (cleaner_id,property_id) SELECT $1,unnest($2::int[])', [id, propertyIds]);
    await connection.query('COMMIT');
    res.json({ updated: true });
  } catch (error) {
    if (connection) await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection?.release();
  }
});

app.put('/api/team/cleaners/:id/temporary-password', authenticateToken, requireRole(['owner']), authLimiter, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    return res.status(400).json({ error: 'Cuenta inválida' });
  }
  try {
    const temporaryPassword = randomBytes(18).toString('base64url');
    const hash = await bcrypt.hash(temporaryPassword, 12);
    const result = await query(
      `UPDATE users SET password=$3,temporary_password_expires_at=now()+interval '48 hours',session_version=session_version+1,updated_at=now()
       WHERE id=$1 AND managing_owner_id=$2 AND role='cleaner' AND is_active
       RETURNING temporary_password_expires_at AS "expiresAt"`, [id, req.user.id, hash]);
    if (!result.rowCount) return res.status(404).json({ error: 'Cuenta de limpieza no disponible' });
    res.set('Cache-Control', 'no-store').json({ ...result.rows[0], temporaryPassword });
  } catch (error) {
    next(error);
  }
});

const assignedCleaner = `EXISTS (
  SELECT 1 FROM cleaner_assignments a JOIN users u ON u.id=a.cleaner_id
  WHERE a.cleaner_id=$2 AND a.property_id=p.id
  AND (u.managing_owner_id IS NULL OR u.managing_owner_id=p.owner_id)
)`;

app.get('/api/account/properties', authenticateToken, requireRole(['admin', 'owner', 'cleaner']), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT p.id,p.title,p.description,p.location,p.address,p.category,p.images,p.guests,p.bedrooms,p.bathrooms,
              p.price_per_night AS "pricePerNight",p.rate_currency AS "rateCurrency",p.is_active AS "isActive",p.owner_id AS "ownerId",
              p.amenities,p.featured,p.rating,p.created_at AS "createdAt"
       FROM properties p WHERE p.archived_at IS NULL AND (
         $1='admin' OR ($1='owner' AND p.owner_id=$2) OR ($1='cleaner' AND ${assignedCleaner})
       )
       ORDER BY p.title`, [req.user.role, req.user.id]
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

// ==================== SETTINGS ROUTES (Admin Only) ====================

// Get all settings
app.get('/api/settings', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM settings ORDER BY category, key');
    res.json(result.rows.map(s => ({
      id: s.id,
      key: s.key,
      value: s.is_encrypted ? decrypt(s.value) : s.value,
      category: s.category,
      isEncrypted: s.is_encrypted,
      description: s.description,
      updatedAt: s.updated_at
    })));
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get settings by category
app.get('/api/settings/:category', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM settings WHERE category = $1', [req.params.category]);
    res.json(result.rows.map(s => ({
      id: s.id,
      key: s.key,
      value: s.is_encrypted ? decrypt(s.value) : s.value,
      category: s.category,
      isEncrypted: s.is_encrypted,
      description: s.description
    })));
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update setting
app.put('/api/settings/:key', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const { value, isEncrypted } = req.body;
    const finalValue = isEncrypted ? encrypt(value) : value;

    const result = await query(
      `UPDATE settings 
       SET value = $1, is_encrypted = $2, updated_at = CURRENT_TIMESTAMP, updated_by = $3
       WHERE key = $4
       RETURNING *`,
      [finalValue, isEncrypted, req.user.id, req.params.key]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Setting not found' });
    }

    const s = result.rows[0];
    res.json({
      id: s.id,
      key: s.key,
      value: isEncrypted ? decrypt(s.value) : s.value,
      category: s.category,
      isEncrypted: s.is_encrypted,
      description: s.description
    });
  } catch (error) {
    console.error('Update setting error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Report the credentials actually loaded by the checkout, without returning secrets.
app.get('/api/payment-gateways', authenticateToken, requireRole(['admin']), (_req, res) => {
  const stripeMode = process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') ? 'live' : 'test';
  const stripePublicKey = process.env.STRIPE_PUBLISHABLE_KEY || '';
  const webpayProduction = webpayEnvironment === 'production';
  const providers = [
    {
      id: 'stripe',
      mode: stripeMode,
      missing: [
        !stripe && 'STRIPE_SECRET_KEY',
        !stripePublicKey.startsWith(`pk_${stripeMode}_`) && 'STRIPE_PUBLISHABLE_KEY',
        !(process.env.STRIPE_WEBHOOK_SECRET || '').startsWith('whsec_') && 'STRIPE_WEBHOOK_SECRET',
      ].filter(Boolean),
    },
    {
      id: 'paypal',
      mode: process.env.PAYPAL_MODE === 'live' ? 'live' : 'test',
      missing: [
        !process.env.PAYPAL_CLIENT_ID && 'PAYPAL_CLIENT_ID',
        !process.env.PAYPAL_CLIENT_SECRET && 'PAYPAL_CLIENT_SECRET',
      ].filter(Boolean),
    },
    {
      id: 'webpay',
      mode: webpayProduction ? 'live' : 'test',
      missing: [
        process.env.WEBPAY_ENABLED !== 'true' && 'WEBPAY_ENABLED',
        webpayProduction && !process.env.WEBPAY_COMMERCE_CODE && 'WEBPAY_COMMERCE_CODE',
        webpayProduction && !process.env.WEBPAY_API_KEY && 'WEBPAY_API_KEY',
        !['production', 'integration', 'test'].includes(webpayEnvironment) && 'WEBPAY_ENVIRONMENT',
      ].filter(Boolean),
    },
  ];
  res.set('Cache-Control', 'no-store').json({
    paymentsEnabled: process.env.PAYMENTS_ENABLED === 'true',
    stripeGuestMode: guestStripe.enabled ? guestStripe.mode : null,
    providers,
  });
});

// Get public payment config (for frontend)
app.get('/api/config/payments', async (req, res) => {
  try {
    const result = await query(
      "SELECT key, value FROM settings WHERE key IN ('stripe_enabled', 'stripe_publishable_key', 'paypal_enabled', 'paypal_client_id', 'paypal_mode', 'webpay_enabled', 'payment_currency', 'payment_tax_rate')"
    );
    
    const propertyId = Number(req.query.propertyId);
    let whatsappBookingEnabled = bookingWhatsApp.configured();
    if (Number.isInteger(propertyId) && propertyId > 0 && propertyId <= 2147483647) {
      const { rows: [property] } = await query(
        `SELECT p.owner_id, w.owner_id IS NOT NULL AS configured FROM properties p
         LEFT JOIN owner_whatsapp_accounts w ON w.owner_id=p.owner_id
         WHERE p.id=$1 AND p.is_active AND p.archived_at IS NULL`, [propertyId]);
      whatsappBookingEnabled = Boolean(property && (property.owner_id == null
        ? bookingWhatsApp.configured() : process.env.WHATSAPP_GRAPH_VERSION && property.configured));
    }
    const config = { whatsapp_booking_enabled: whatsappBookingEnabled };
    result.rows.forEach(row => {
      if (['stripe_enabled', 'paypal_enabled', 'webpay_enabled'].includes(row.key)) {
        config[row.key] = row.value === 'true';
      } else if (row.key === 'payment_tax_rate') {
        config[row.key] = parseFloat(row.value) || 0;
      } else {
        config[row.key] = row.value;
      }
    });
    
    if (process.env.STRIPE_PUBLISHABLE_KEY) config.stripe_publishable_key = process.env.STRIPE_PUBLISHABLE_KEY;
    if (process.env.PAYPAL_CLIENT_ID) config.paypal_client_id = process.env.PAYPAL_CLIENT_ID;
    if (process.env.PAYPAL_MODE) config.paypal_mode = process.env.PAYPAL_MODE;

    if (process.env.PAYMENTS_ENABLED !== 'true') {
      Object.assign(config, { stripe_enabled: false, paypal_enabled: false, webpay_enabled: false });
    }

    res.json(config);
  } catch (error) {
    console.error('Get payment config error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== PROPERTY ROUTES ====================

// Get all properties (Public)
app.get('/api/properties', async (req, res) => {
  try {
    const result = await query(
      `SELECT p.*, u.first_name as owner_first_name, u.last_name as owner_last_name
       FROM properties p
       LEFT JOIN users u ON p.owner_id = u.id
       WHERE p.is_active = true
       ORDER BY p.featured DESC, p.created_at DESC`
    );
    res.json(result.rows.map(p => ({
      id: p.id,
      title: p.title,
      description: p.description,
      location: p.location,
      address: p.address,
      category: p.category,
      rating: p.rating,
      guests: p.guests,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      pricePerNight: p.price_per_night,
      rateCurrency: p.rate_currency,
      images: p.images || [],
      amenities: p.amenities || [],
      featured: p.featured,
      isActive: p.is_active,
      ownerId: p.owner_id,
      ownerName: p.owner_first_name ? `${p.owner_first_name} ${p.owner_last_name}` : null,
      createdAt: p.created_at
    })));
  } catch (error) {
    console.error('Get properties error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get property by ID (Public)
app.get('/api/properties/:id', async (req, res) => {
  try {
    const result = await query(
      `SELECT p.*, u.first_name as owner_first_name, u.last_name as owner_last_name
       FROM properties p
       LEFT JOIN users u ON p.owner_id = u.id
       WHERE p.id = $1 AND p.is_active`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Property not found' });
    }

    const p = result.rows[0];
    res.json({
      id: p.id,
      title: p.title,
      description: p.description,
      location: p.location,
      address: p.address,
      category: p.category,
      rating: p.rating,
      guests: p.guests,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      pricePerNight: p.price_per_night,
      rateCurrency: p.rate_currency,
      images: p.images || [],
      amenities: p.amenities || [],
      featured: p.featured,
      isActive: p.is_active,
      ownerId: p.owner_id,
      ownerName: p.owner_first_name ? `${p.owner_first_name} ${p.owner_last_name}` : null,
      createdAt: p.created_at
    });
  } catch (error) {
    console.error('Get property error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

function validPropertyImages(images) {
  if (images == null) return true;
  if (!Array.isArray(images) || images.some(image => typeof image !== 'string' || !image.trim())) return false;
  const uploads = images.filter(image => image.startsWith('data:'));
  return uploads.length <= 8 && uploads.every(image =>
    image.length <= 95000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image)
  );
}

function validRate(currency, price) {
  const amount = Number(price);
  return ['USD', 'CLP'].includes(currency) && Number.isFinite(amount)
    && amount > 0 && amount <= 99999999.99
    && (currency === 'CLP' ? Number.isInteger(amount) : Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001);
}

// Create property (Admin or owner)
app.post('/api/properties', authenticateToken, requireRole(['admin', 'owner']), async (req, res) => {
  try {
    const {
      title, description, location, address, category,
      guests, bedrooms, bathrooms, pricePerNight, rateCurrency,
      images, amenities, featured, ownerId, isActive
    } = req.body;

    if (!validPropertyImages(images)) {
      return res.status(400).json({ error: 'Una de las fotos no es válida o supera el tamaño permitido' });
    }

    if (rateCurrency != null && !validRate(rateCurrency, pricePerNight)) {
      return res.status(400).json({ error: 'Revisa la tarifa. Usa pesos chilenos enteros o dólares con hasta dos decimales.' });
    }
    const isOwner = req.user.role === 'owner';
    const active = isOwner ? isActive === true : isActive !== false;
    if (isOwner && active && (!Array.isArray(images) || !images.some(image => typeof image === 'string' && image.trim()))) {
      return res.status(400).json({ error: 'Agrega al menos una imagen antes de publicar' });
    }

    const result = await query(
      `INSERT INTO properties (title, description, location, address, category, guests, bedrooms, bathrooms, price_per_night, images, amenities, featured, owner_id, is_active, rate_currency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *`,
      [title, description, location, address, category, guests, bedrooms, bathrooms, pricePerNight, images, amenities, isOwner ? false : featured, isOwner ? req.user.id : ownerId, active, rateCurrency ?? null]
    );

    const p = result.rows[0];
    res.status(201).json({
      id: p.id,
      title: p.title,
      description: p.description,
      location: p.location,
      address: p.address,
      category: p.category,
      rating: p.rating,
      guests: p.guests,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      pricePerNight: p.price_per_night,
      rateCurrency: p.rate_currency,
      images: p.images || [],
      amenities: p.amenities || [],
      featured: p.featured,
      isActive: p.is_active,
      ownerId: p.owner_id,
      createdAt: p.created_at
    });
  } catch (error) {
    console.error('Create property error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Publish the saved listing without overwriting its other fields.
app.post('/api/properties/:id/publish', authenticateToken, requireRole(['owner']), async (req, res, next) => {
  try {
    const { rows: [property] } = await query(
      `UPDATE properties SET is_active = true, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL
         AND rate_currency IS NOT NULL AND price_per_night > 0
         AND (rate_currency <> 'CLP' OR price_per_night = trunc(price_per_night))
         AND EXISTS (SELECT 1 FROM unnest(images) image WHERE btrim(image) <> '')
       RETURNING id, is_active AS "isActive"`,
      [req.params.id, req.user.id]
    );
    if (!property) return res.status(409).json({ error: 'Para publicar, revisa que la propiedad te pertenezca y tenga una foto y una tarifa válida en USD o CLP.' });
    res.json(property);
  } catch (error) {
    next(error);
  }
});

// Update property (Admin or owner)
app.put('/api/properties/:id', authenticateToken, requireRole(['admin', 'owner']), async (req, res) => {
  try {
    const {
      title, description, location, address, category,
      guests, bedrooms, bathrooms, pricePerNight, rateCurrency,
      images, amenities, featured, isActive, ownerId
    } = req.body;

    if (!validPropertyImages(images)) {
      return res.status(400).json({ error: 'Una de las fotos no es válida o supera el tamaño permitido' });
    }

    const isOwner = req.user.role === 'owner';
    if (isOwner && typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'Selecciona el estado de la propiedad' });
    }
    if (isOwner && isActive && (!Array.isArray(images) || !images.some(image => typeof image === 'string' && image.trim()))) {
      return res.status(400).json({ error: 'Agrega al menos una imagen antes de publicar' });
    }

    if (rateCurrency != null && !validRate(rateCurrency, pricePerNight)) {
      return res.status(400).json({ error: 'Revisa la tarifa. Usa pesos chilenos enteros o dólares con hasta dos decimales.' });
    }

    const result = await query(
      `UPDATE properties 
       SET title = $1, description = $2, location = $3, address = $4, category = $5,
           guests = $6, bedrooms = $7, bathrooms = $8, price_per_night = $9,
           images = $10, amenities = $11, featured = CASE WHEN $16::boolean THEN featured ELSE $12 END,
           is_active = $13, owner_id = CASE WHEN $16::boolean THEN owner_id ELSE $14 END,
           rate_currency = COALESCE($18, rate_currency), updated_at = CURRENT_TIMESTAMP
       WHERE id = $15 AND archived_at IS NULL AND (NOT $16::boolean OR owner_id = $17)
       RETURNING *`,
      [title, description, location, address, category, guests, bedrooms, bathrooms, 
       pricePerNight, images, amenities, featured, isActive, ownerId, req.params.id, isOwner, req.user.id, rateCurrency ?? null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Property not found' });
    }

    const p = result.rows[0];
    res.json({
      id: p.id,
      title: p.title,
      description: p.description,
      location: p.location,
      address: p.address,
      category: p.category,
      rating: p.rating,
      guests: p.guests,
      bedrooms: p.bedrooms,
      bathrooms: p.bathrooms,
      pricePerNight: p.price_per_night,
      rateCurrency: p.rate_currency,
      images: p.images || [],
      amenities: p.amenities || [],
      featured: p.featured,
      isActive: p.is_active,
      ownerId: p.owner_id,
      createdAt: p.created_at
    });
  } catch (error) {
    console.error('Update property error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Remove a listing while preserving records that reference it.
app.delete('/api/properties/:id', authenticateToken, requireRole(['admin', 'owner']), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    return res.status(400).json({ error: 'Propiedad inválida' });
  }
  try {
    const result = await query(
      `UPDATE properties SET archived_at=now(),is_active=false,updated_at=now()
       WHERE id=$1 AND archived_at IS NULL AND ($2='admin' OR owner_id=$3) RETURNING id`,
      [id, req.user.role, req.user.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Propiedad no disponible' });
    res.json({ message: 'Propiedad eliminada' });
  } catch (error) {
    next(error);
  }
});

// ==================== BOOKING ROUTES ====================

const bookingPaymentStatus = `COALESCE((
  SELECT status FROM payments WHERE booking_id = b.id
  ORDER BY (status = 'completed') DESC NULLS LAST, id DESC LIMIT 1
), (SELECT CASE WHEN state='pending' AND session_id IS NOT NULL THEN 'pending'
                    WHEN state='expired' THEN 'cancelled' END
    FROM guest_stripe_checkouts WHERE booking_id=b.id AND mode='live'), 'unpaid')`;

const canSendBookingWhatsApp = `b.source = 'booking' AND b.payment_collector = 'lodging'
  AND b.charge_currency IS NOT NULL AND b.total_price > 0
  AND b.status IN ('pending', 'confirmed') AND b.check_out >= CURRENT_DATE`;

const bookingPaymentLinks = require('./booking-payment-links');
bookingPaymentLinks.routes(app, authenticateToken, requireRole);

// List bookings visible to the authenticated user.
app.get('/api/bookings', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      `SELECT b.*, p.title as property_title, p.location as property_location, ${bookingPaymentStatus} AS payment_status,
              stripe_test.state AS stripe_test_status, w.owner_id IS NOT NULL AS whatsapp_configured, message.status AS whatsapp_status, COALESCE(${canSendBookingWhatsApp}, false) AS whatsapp_eligible,
              CASE WHEN $1 = 'owner' THEN (
                SELECT json_agg(json_build_object('id', paid.id, 'amount', paid.amount, 'currency', paid.currency, 'paidAt', paid.paid_at)
                                ORDER BY paid.paid_at DESC NULLS LAST, paid.id DESC)
                FROM payments paid WHERE paid.booking_id=b.id AND paid.status='completed'
              ) END AS confirmed_payments,
              CASE WHEN $1='owner' THEN (
                SELECT json_agg(json_build_object('provider', l.provider, 'url', l.url) ORDER BY l.provider)
                FROM booking_payment_links l WHERE l.booking_id=b.id AND l.owner_id=p.owner_id
              ) END AS external_links
       FROM bookings b
       JOIN properties p ON b.property_id = p.id
       LEFT JOIN owner_whatsapp_accounts w ON w.owner_id=p.owner_id AND $1='owner'
       LEFT JOIN booking_whatsapp_messages message ON message.booking_id=b.id AND $1='owner'
       LEFT JOIN guest_stripe_checkouts stripe_test ON stripe_test.booking_id=b.id AND stripe_test.mode='test' AND $1='owner'
       WHERE $1 = 'admin'
          OR ($1 = 'client' AND b.client_id = $2)
          OR ($1 = 'owner' AND p.owner_id = $2)
          OR ($1 = 'cleaner' AND ${assignedCleaner})
       ORDER BY b.check_in DESC`,
      [req.user.role, req.user.id]
    );
    if (req.user.role === 'cleaner') {
      return res.json(result.rows.map(b => ({
        id: b.id, propertyId: b.property_id, checkIn: b.check_in, checkOut: b.check_out, status: b.status
      })));
    }
    res.json(result.rows.map(b => ({
      id: b.id,
      propertyId: b.property_id,
      propertyTitle: b.property_title,
      propertyLocation: b.property_location,
      clientId: b.client_id,
      checkIn: b.check_in,
      checkOut: b.check_out,
      guests: b.guests,
      totalPrice: b.total_price,
      status: b.status,
      paymentStatus: b.payment_status,
      ...(req.user.role === 'owner' ? {
        confirmedPayments: b.confirmed_payments ?? [],
        externalPaymentLinks: b.external_links ?? [],
        whatsappStatus: b.whatsapp_status,
        stripeTestStatus: b.stripe_test_status,
        canSendWhatsApp: b.whatsapp_eligible,
        whatsappConfigured: Boolean(process.env.WHATSAPP_GRAPH_VERSION && b.whatsapp_configured),
      } : {}),
      chargeCurrency: b.charge_currency,
      paymentCollector: b.payment_collector,
      source: b.source,
      externalId: b.external_id,
      guestName: b.guest_name,
      guestEmail: b.guest_email,
      guestPhone: b.guest_phone,
      specialRequests: b.special_requests,
      createdAt: b.created_at
    })));
  } catch (error) {
    console.error('Get bookings error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const guestLinkKey = createHmac('sha256', JWT_SECRET).update('guest-booking-link').digest();
const guestLinkAudience = 'guest-booking';

function createGuestToken(id) {
  return jwt.sign({}, guestLinkKey, {
    subject: String(id),
    audience: guestLinkAudience,
    expiresIn: '7d',
  });
}

const guestStripe = require('./guest-stripe')(stripe);
app.post('/api/webhooks/stripe-connect', express.raw({ type: 'application/json', limit: '256kb' }), guestStripe.webhook);

function authenticateGuestLink(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const authorization = req.get('authorization') || '';
  try {
    if (!authorization.startsWith('Bearer ')) throw new Error('Missing guest token');
    const token = jwt.verify(authorization.slice(7), guestLinkKey, {
      audience: guestLinkAudience,
      algorithms: ['HS256'],
    });
    if (!/^[1-9]\d{0,9}$/.test(token.sub) || Number(token.sub) > 2147483647) throw new Error('Invalid booking');
    req.guestBookingId = token.sub;
  } catch {
    return res.status(401).json({ error: 'El enlace no es válido o ha vencido' });
  }
  next();
}

app.post('/api/guest-booking/stripe', authenticateGuestLink, paymentLimiter, async (req, res, next) => {
  try {
    const result = await guestStripe.open(req.guestBookingId);
    if (result.error) return res.status(result.code).json({ error: result.error });
    return res.json({ url: result.url });
  } catch (error) {
    if (typeof error.type === 'string' && error.type.startsWith('Stripe')) {
      console.warn('Stripe guest checkout:', error.code || error.type);
      return res.status(502).json({ error: 'Stripe no pudo abrir el pago. Inténtalo de nuevo.' });
    }
    next(error);
  }
});

app.get('/api/guest-booking', authenticateGuestLink, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT b.guest_name AS "guestName",
              CASE WHEN length(b.guest_phone) > 4 THEN '•••• ' || right(b.guest_phone, 4) END AS "guestPhone",
              b.check_in::text AS "checkIn", b.check_out::text AS "checkOut",
              p.title AS "propertyName",
              CASE WHEN b.payment_collector='booking' THEN NULL ELSE b.total_price END AS "totalPrice",
              b.charge_currency AS "chargeCurrency", b.payment_collector AS "paymentCollector",
              ${bookingPaymentStatus} AS "paymentStatus"
       FROM bookings b JOIN properties p ON p.id = b.property_id
       WHERE b.id = $1 AND b.check_out >= CURRENT_DATE
         AND b.status IN ('pending','confirmed') AND p.archived_at IS NULL`,
      [req.guestBookingId]
    );
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Reserva no disponible' });
    }
    const [stripeAvailable, stripeTestStatus, externalPaymentLinks] = await Promise.all([
      guestStripe.available(req.guestBookingId),
      guestStripe.mode === 'test' ? guestStripe.status(req.guestBookingId) : null,
      bookingPaymentLinks.guestLinks(req.guestBookingId),
    ]);
    res.json({ ...result.rows[0], stripeAvailable, stripeMode: guestStripe.mode, stripeTestStatus, externalPaymentLinks });
  } catch (error) {
    next(error);
  }
});

// Create a public reservation request or record a reservation for an operator's property.
app.post('/api/bookings', authenticateToken, requireRole(['admin', 'client', 'owner']), async (req, res, next) => {
  const { checkIn, checkOut, guestName, guestEmail, guestPhone, specialRequests, whatsappOptIn } = req.body;
  const propertyId = Number(req.body.propertyId);
  const guests = Number(req.body.guests);
  const manual = req.user.role === 'owner' || (req.user.role === 'admin' && req.body.manual === true);
  const source = manual ? req.body.source || 'direct' : 'direct';
  const externalId = typeof req.body.externalId === 'string' ? req.body.externalId.trim() : '';
  let chargeCurrency = manual ? req.body.chargeCurrency ?? null : null;
  const paymentCollector = source === 'booking' ? req.body.paymentCollector ?? 'unknown' : null;
  if ((chargeCurrency !== null && !['USD', 'CLP'].includes(chargeCurrency)) ||
      (source === 'booking' && !['booking', 'lodging', 'unknown'].includes(paymentCollector)) ||
      (paymentCollector === 'lodging' && !chargeCurrency)) {
    return res.status(400).json({ error: 'Selecciona quién cobra y la moneda del pago' });
  }

  const validDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };

  if (!Number.isInteger(propertyId) || propertyId < 1 || propertyId > 2147483647 ||
      !Number.isInteger(guests) || guests < 1 || guests > 2147483647 || !validDate(checkIn) ||
      !validDate(checkOut) || checkOut <= checkIn || typeof guestName !== 'string' ||
      !guestName.trim() || guestName.length > 255 ||
      (guestEmail != null && (typeof guestEmail !== 'string' || guestEmail.length > 255)) ||
      (guestPhone != null && (typeof guestPhone !== 'string' || guestPhone.length > 20)) ||
      (specialRequests != null && typeof specialRequests !== 'string') ||
      !['direct', 'booking'].includes(source) || (source === 'booking' && (!externalId || externalId.length > 100))) {
    return res.status(400).json({ error: 'Revisa los datos, las fechas y el número de reserva' });
  }

  const wantsWhatsApp = whatsappOptIn === true && (!manual ||
    (source === 'booking' && paymentCollector === 'lodging' && Number(req.body.totalPrice) > 0));
  const whatsappRecipient = wantsWhatsApp ? bookingWhatsApp.recipient(guestPhone) : null;
  if (wantsWhatsApp && !whatsappRecipient) {
    return res.status(400).json({ error: 'Ingresa un teléfono con + y código de país para recibir WhatsApp' });
  }

  let connection;
  try {
    connection = await pool.connect();
    await connection.query('BEGIN');
    const { rows: [property] } = await connection.query(
      `SELECT title,location,guests,price_per_night,rate_currency,owner_id,(CURRENT_DATE)::text AS today,
              EXISTS (SELECT 1 FROM owner_whatsapp_accounts w WHERE w.owner_id=properties.owner_id) AS whatsapp_configured
       FROM properties WHERE id=$1 AND archived_at IS NULL
         AND ($2::boolean OR is_active) AND ($3 <> 'owner' OR owner_id=$4) FOR UPDATE`,
      [propertyId, manual, req.user.role, req.user.id]
    );
    let failure;
    const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000;
    if (!manual) chargeCurrency = property?.rate_currency ?? null;
    const totalPrice = manual ? Number(req.body.totalPrice) : Number(property?.price_per_night) * nights;
    if (!property) {
      failure = [404, 'Alojamiento no disponible'];
    } else if ((!manual && checkIn < property.today) || guests > property.guests ||
        !Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 99999999.99 ||
        (manual && (req.body.totalPrice == null || req.body.totalPrice === '')) ||
        (chargeCurrency === 'CLP' && !Number.isInteger(totalPrice)) ||
        (chargeCurrency === 'USD' && Math.abs(totalPrice * 100 - Math.round(totalPrice * 100)) > 0.00001)) {
      failure = [400, 'Revisa las fechas, la capacidad y el importe de la reserva'];
    } else {
      const { rows: [existing] } = await connection.query(
        `SELECT
          EXISTS (SELECT 1 FROM bookings WHERE property_id=$1 AND source='booking' AND external_id=$4) AS duplicate,
          EXISTS (SELECT 1 FROM bookings WHERE property_id=$1 AND status IN ('confirmed','pending')
            AND check_in < $3 AND check_out > $2) AS overlapping`,
        [propertyId, checkIn, checkOut, source === 'booking' ? externalId : null]
      );
      if (existing.duplicate) failure = [409, 'Este número de Booking.com ya está registrado para el alojamiento'];
      else if (existing.overlapping) failure = [409, 'El alojamiento ya tiene una reserva para esas fechas'];
    }
    if (failure) {
      await connection.query('ROLLBACK');
      return res.status(failure[0]).json({ error: failure[1] });
    }
    const { rows: [booking] } = await connection.query(
      `INSERT INTO bookings (property_id,client_id,check_in,check_out,guests,total_price,
        guest_name,guest_email,guest_phone,special_requests,source,status,external_id,charge_currency,payment_collector)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [propertyId, manual ? null : req.user.id, checkIn, checkOut, guests, totalPrice, guestName.trim(),
        guestEmail?.trim(), guestPhone?.trim(), specialRequests, source, manual ? 'confirmed' : 'pending',
        source === 'booking' ? externalId : null, chargeCurrency, paymentCollector]
    );
    const whatsappConfigured = property.owner_id == null ? bookingWhatsApp.configured(source)
      : Boolean(process.env.WHATSAPP_GRAPH_VERSION && property.whatsapp_configured);
    const whatsappQueued = Boolean(whatsappRecipient && whatsappConfigured && checkOut >= property.today);
    if (whatsappQueued) {
      await connection.query('INSERT INTO booking_whatsapp_messages (booking_id, recipient, sender_owner_id) VALUES ($1,$2,$3)',
        [booking.id, whatsappRecipient, property.owner_id]);
    }
    await connection.query('COMMIT');
    res.status(201).json({
      id: booking.id, propertyId, propertyTitle: property.title, propertyLocation: property.location,
      clientId: booking.client_id, checkIn, checkOut, guests, totalPrice: booking.total_price,
      status: booking.status, paymentStatus: 'unpaid', source, externalId: booking.external_id,
      chargeCurrency: booking.charge_currency, paymentCollector: booking.payment_collector,
      ...(req.user.role === 'owner' ? {
        canSendWhatsApp: source === 'booking' && paymentCollector === 'lodging' && totalPrice > 0 && checkOut >= property.today,
        whatsappConfigured,
        whatsappStatus: whatsappQueued ? 'pending' : null,
      } : {}),
      guestName: booking.guest_name, guestEmail: booking.guest_email, guestPhone: booking.guest_phone,
      specialRequests: booking.special_requests, createdAt: booking.created_at,
    });
  } catch (error) {
    if (connection) await connection.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    connection?.release();
  }
});

app.post('/api/bookings/:id/whatsapp', authenticateToken, requireRole(['owner']), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || req.body?.whatsappOptIn !== true) {
    return res.status(400).json({ error: 'Confirma que el huésped autorizó el envío por WhatsApp' });
  }
  try {
    const { rows: [booking] } = await query(
      `SELECT b.guest_phone, EXISTS (SELECT 1 FROM owner_whatsapp_accounts w WHERE w.owner_id=p.owner_id) AS configured, COALESCE(${canSendBookingWhatsApp}, false) AS eligible
       FROM bookings b JOIN properties p ON p.id=b.property_id WHERE b.id=$1 AND p.owner_id=$2`,
      [id, req.user.id]
    );
    if (!booking) return res.status(404).json({ error: 'Reserva no disponible' });
    if (!booking.eligible) return res.status(409).json({ error: 'Esta reserva no admite el envío del enlace por WhatsApp' });

    const recipient = bookingWhatsApp.recipient(booking.guest_phone);
    if (!recipient) return res.status(400).json({ error: 'La reserva necesita un teléfono con + y código de país' });
    if (!process.env.WHATSAPP_GRAPH_VERSION || !booking.configured) {
      return res.status(503).json({ error: 'El envío desde Rentasaas requiere configurar WhatsApp Business' });
    }

    const queued = await query(
      `INSERT INTO booking_whatsapp_messages (booking_id, recipient, sender_owner_id)
       SELECT b.id, $3, p.owner_id FROM bookings b JOIN properties p ON p.id=b.property_id
       WHERE b.id=$1 AND p.owner_id=$2 AND b.guest_phone=$4 AND (${canSendBookingWhatsApp})
       ON CONFLICT (booking_id) DO UPDATE
       SET recipient=EXCLUDED.recipient, sender_owner_id=EXCLUDED.sender_owner_id, status='pending', attempts=0, next_attempt_at=now(), provider_message_id=NULL
       WHERE booking_whatsapp_messages.status='failed'
       RETURNING status`,
      [id, req.user.id, recipient, booking.guest_phone]
    );
    if (!queued.rowCount) {
      return res.status(409).json({ error: 'Ya hay un envío registrado o cambió la reserva. Actualiza la ficha para ver su estado.' });
    }
    res.status(202).json({ status: 'pending' });
  } catch (error) {
    next(error);
  }
});

app.put('/api/bookings/:id/status', authenticateToken, requireRole(['admin', 'owner']), async (req, res, next) => {
  const id = Number(req.params.id);
  const { status } = req.body;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || !['confirmed', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Estado de reserva inválido' });
  }
  try {
    const result = await query(
      `UPDATE bookings b SET status=$2,updated_at=now()
       FROM properties p WHERE b.id=$1 AND p.id=b.property_id
         AND ($3='admin' OR p.owner_id=$4) AND b.status='pending'
         AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id=b.id AND status IN ('pending','completed'))
       RETURNING b.id`,
      [id, status, req.user.role, req.user.id]
    );
    if (!result.rowCount) return res.status(409).json({ error: 'La solicitud no está disponible para este cambio' });
    res.json({ status });
  } catch (error) {
    next(error);
  }
});

// Allow a staging deployment to exercise reservations without creating payments.
if (process.env.PAYMENTS_ENABLED !== 'true') {
  app.post([
    '/api/payments/stripe/create-intent',
    '/api/payments/paypal/create-order',
    '/api/payments/paypal/capture-order',
    '/api/payments/webpay/create',
    '/api/payments/webpay/confirm',
  ], (_req, res) => res.status(503).json({ error: 'Los cobros están deshabilitados' }));
}

// ==================== STRIPE PAYMENT ROUTES ====================

// Create Stripe Payment Intent
app.post('/api/payments/stripe/create-intent', authenticateToken, paymentLimiter, async (req, res) => {
  try {
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe is not configured' });
    }

    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: 'Booking ID is required' });

    // Verify booking exists and belongs to user
    const bookingResult = await query(
      "SELECT * FROM bookings WHERE id=$1 AND client_id=$2 AND status IN ('pending','confirmed') AND check_out>=CURRENT_DATE",
      [bookingId, req.user.id]
    );

    if (bookingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = bookingResult.rows[0];
    const amount = Number(booking.total_price);
    const currency = 'CAD';
    if (booking.charge_currency || !Number.isFinite(amount) || amount <= 0) {
      return res.status(409).json({ error: 'Usa el enlace privado para pagar esta reserva' });
    }

    // Create payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: currency.toLowerCase(),
      automatic_payment_methods: { enabled: true },
      metadata: {
        bookingId: bookingId.toString(),
        userId: req.user.id.toString(),
        propertyId: booking.property_id.toString()
      }
    });

    // Create payment record
    await query(
      `INSERT INTO payments (booking_id, amount, currency, provider, provider_transaction_id, status)
       VALUES ($1, $2, $3, 'stripe', $4, 'pending')`,
      [bookingId, amount, currency.toUpperCase(), paymentIntent.id]
    );

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id
    });
  } catch (error) {
    console.error('Stripe payment intent error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to create payment intent' });
  }
});

// Stripe Webhook
app.post('/api/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
  try {
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe not configured' });
    }

    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
    } catch (err) {
      return res.status(400).json({ error: 'Firma de Stripe inválida' });
    }

    const intent = event.data.object;
    if (event.type === 'payment_intent.succeeded') {
      await query(
        `WITH verified AS (
           UPDATE payments SET status='completed', paid_at=now()
           WHERE provider='stripe' AND provider_transaction_id=$1 AND status IN ('pending','failed')
             AND currency=$2 AND amount*100=$3 RETURNING booking_id
         )
         UPDATE bookings SET status='confirmed' FROM verified
         WHERE bookings.id=verified.booking_id AND bookings.status='pending'`,
        [intent.id, intent.currency.toUpperCase(), intent.amount_received]);
    } else if (event.type === 'payment_intent.payment_failed') {
      await query(
        "UPDATE payments SET status='failed' WHERE provider='stripe' AND provider_transaction_id=$1 AND status='pending'",
        [intent.id]);
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook error:', error.code || error.name);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ==================== PAYPAL PAYMENT ROUTES ====================

// Create PayPal Order
app.post('/api/payments/paypal/create-order', authenticateToken, paymentLimiter, async (req, res) => {
  try {
    if (!paypalClient) {
      return res.status(503).json({ error: 'PayPal is not configured' });
    }

    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: 'Booking ID is required' });

    // Verify booking exists
    const bookingResult = await query(
      "SELECT * FROM bookings WHERE id=$1 AND client_id=$2 AND status IN ('pending','confirmed') AND check_out>=CURRENT_DATE",
      [bookingId, req.user.id]
    );

    if (bookingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = bookingResult.rows[0];
    const amount = Number(booking.total_price);
    const currency = 'CAD';
    if (booking.charge_currency || !Number.isFinite(amount) || amount <= 0) {
      return res.status(409).json({ error: 'Usa el enlace privado para pagar esta reserva' });
    }

    const request = new paypal.orders.OrdersCreateRequest();
    request.requestBody({
      intent: 'CAPTURE',
      purchase_units: [{
        amount: {
          currency_code: currency.toUpperCase(),
          value: amount.toFixed(2)
        },
        custom_id: bookingId.toString(),
        description: `Booking #${bookingId}`
      }]
    });

    const order = await paypalClient.execute(request);

    // Create payment record
    await query(
      `INSERT INTO payments (booking_id, amount, currency, provider, provider_transaction_id, status)
       VALUES ($1, $2, $3, 'paypal', $4, 'pending')`,
      [bookingId, amount, currency.toUpperCase(), order.result.id]
    );

    res.json({
      orderId: order.result.id,
      status: order.result.status
    });
  } catch (error) {
    console.error('PayPal create order error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to create PayPal order' });
  }
});

async function findBookingPayment(transactionId, provider, user) {
  if (typeof transactionId !== 'string' || !transactionId || transactionId.length > 255) return null;
  const { rows: [payment] } = await query(
    `SELECT p.* FROM payments p JOIN bookings b ON b.id=p.booking_id
     JOIN properties listing ON listing.id=b.property_id
     WHERE p.provider=$1 AND p.provider_transaction_id=$2
       AND ($3='admin' OR ($3='client' AND b.client_id=$4) OR ($3='owner' AND listing.owner_id=$4))`,
    [provider, transactionId, user.role, user.id]);
  return payment;
}

// Capture PayPal Order
app.post('/api/payments/paypal/capture-order', authenticateToken, paymentLimiter, async (req, res) => {
  try {
    if (!paypalClient) {
      return res.status(503).json({ error: 'PayPal is not configured' });
    }

    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({ error: 'Order ID is required' });
    }

    const payment = await findBookingPayment(orderId, 'paypal', req.user);
    if (!payment) return res.status(404).json({ error: 'Pago no disponible' });
    if (payment.status === 'completed') return res.json({ status: 'completed' });

    const request = new paypal.orders.OrdersCaptureRequest(orderId);
    const capture = await paypalClient.execute(request);

    const captureResult = capture.result.purchase_units?.[0]?.payments?.captures?.[0];
    if (capture.result.status === 'COMPLETED' && captureResult?.status === 'COMPLETED' &&
        captureResult.amount?.currency_code === payment.currency &&
        Number(captureResult.amount.value) === Number(payment.amount)) {
      // Update payment record
      await query(
        `UPDATE payments SET status = 'completed', paid_at = CURRENT_TIMESTAMP, payment_details = $1
         WHERE provider_transaction_id = $2 AND provider='paypal' AND status='pending'`,
        [JSON.stringify({ captureId: captureResult.id, status: captureResult.status }), orderId]
      );

      // Update booking status
      const bookingId = payment.booking_id;
      if (bookingId) {
        await query(
          `UPDATE bookings SET status = 'confirmed' WHERE id = $1 AND status='pending'`,
          [bookingId]
        );
      }

      res.json({
        status: 'completed',
        captureId: capture.result.id
      });
    } else {
      await query(
        `UPDATE payments SET status = 'failed' WHERE provider_transaction_id = $1 AND provider='paypal' AND status='pending'`,
        [orderId]
      );
      res.status(400).json({ error: 'Payment capture failed' });
    }
  } catch (error) {
    console.error('PayPal capture error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to capture PayPal order' });
  }
});

// ==================== WEBPAY PAYMENT ROUTES (Chile) ====================

// Create WebPay Transaction
app.post('/api/payments/webpay/create', authenticateToken, paymentLimiter, async (req, res) => {
  try {
    if (!webpayConfigured || guestStripe.enabled) {
      return res.status(503).json({ error: 'WebPay is not configured' });
    }

    const { bookingId, returnUrl } = req.body;

    if (!bookingId || !returnUrl) {
      return res.status(400).json({ error: 'Booking ID and return URL are required' });
    }

    let callback;
    try {
      callback = new URL(returnUrl);
      if (callback.origin !== new URL(process.env.FRONTEND_URL).origin || callback.username || callback.password) throw new Error();
    } catch {
      return res.status(400).json({ error: 'URL de retorno inválida' });
    }

    // Verify booking exists
    const bookingResult = await query(
      "SELECT * FROM bookings WHERE id=$1 AND client_id=$2 AND status IN ('pending','confirmed') AND check_out>=CURRENT_DATE",
      [bookingId, req.user.id]
    );

    if (bookingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    const booking = bookingResult.rows[0];
    const amount = Number(booking.total_price);
    if (booking.charge_currency !== 'CLP' || !Number.isInteger(amount) || amount <= 0) {
      return res.status(409).json({ error: 'Esta reserva no tiene un importe válido en CLP' });
    }
    const buyOrder = `BOOKING-${bookingId}-${Date.now()}`;
    const sessionId = `SESSION-${req.user.id}-${Date.now()}`;

    // Create WebPay transaction
    const createResponse = await WebpayPlus.Transaction.create(
      buyOrder,
      sessionId,
      amount,
      callback.href
    );

    // Create payment record
    await query(
      `INSERT INTO payments (booking_id, amount, currency, provider, provider_transaction_id, status)
       VALUES ($1, $2, $3, 'webpay', $4, 'pending')`,
      [bookingId, amount, 'CLP', createResponse.token]
    );

    res.json({
      token: createResponse.token,
      url: createResponse.url,
      buyOrder: buyOrder
    });
  } catch (error) {
    console.error('WebPay create transaction error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to create WebPay transaction' });
  }
});

// Confirm WebPay Transaction
app.post('/api/payments/webpay/confirm', authenticateToken, async (req, res) => {
  try {
    if (!webpayConfigured) {
      return res.status(503).json({ error: 'WebPay is not configured' });
    }

    const { token } = req.body;

    if (!token) {
      return res.status(400).json({ error: 'Token is required' });
    }

    const payment = await findBookingPayment(token, 'webpay', req.user);
    if (!payment) return res.status(404).json({ error: 'Pago no disponible' });
    if (payment.status === 'completed') return res.json({ status: 'completed', amount: payment.amount });
    const confirmResponse = await WebpayPlus.Transaction.commit(token);

    // Update payment status based on response
    if (confirmResponse.status === 'AUTHORIZED' && confirmResponse.response_code === 0 && Number(confirmResponse.amount) === Number(payment.amount)) {
      await query(
        `UPDATE payments SET status = 'completed', paid_at = CURRENT_TIMESTAMP, payment_details = $1
         WHERE provider_transaction_id = $2 AND provider='webpay' AND status='pending'`,
        [JSON.stringify({ authorizationCode: confirmResponse.authorization_code, responseCode: confirmResponse.response_code }), token]
      );

      // Update booking status
      await query(
        `UPDATE bookings SET status = 'confirmed' WHERE id = $1 AND status='pending'`,
        [payment.booking_id]
      );

      res.json({
        status: 'completed',
        amount: confirmResponse.amount,
        authorizationCode: confirmResponse.authorization_code,
        paymentType: confirmResponse.payment_type_code,
        transactionDate: confirmResponse.transaction_date
      });
    } else {
      await query(
        `UPDATE payments SET status = 'failed', payment_details = $1
         WHERE provider_transaction_id = $2 AND provider='webpay' AND status='pending'`,
        [JSON.stringify({ authorizationCode: confirmResponse.authorization_code, responseCode: confirmResponse.response_code }), token]
      );

      res.status(400).json({
        status: 'failed',
        responseCode: confirmResponse.response_code,
        message: 'Payment was not authorized'
      });
    }
  } catch (error) {
    console.error('WebPay confirm error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to confirm WebPay transaction' });
  }
});

// Get WebPay Transaction Status
app.get('/api/payments/webpay/status/:token', authenticateToken, async (req, res) => {
  try {
    if (!webpayConfigured) {
      return res.status(503).json({ error: 'WebPay is not configured' });
    }

    const { token } = req.params;

    if (!await findBookingPayment(token, 'webpay', req.user)) return res.status(404).json({ error: 'Pago no disponible' });
    const statusResponse = await WebpayPlus.Transaction.status(token);

    res.json({
      status: statusResponse.status,
      amount: statusResponse.amount,
      buyOrder: statusResponse.buy_order,
      sessionId: statusResponse.session_id,
      accountingDate: statusResponse.accounting_date,
      transactionDate: statusResponse.transaction_date,
      authorizationCode: statusResponse.authorization_code,
      paymentType: statusResponse.payment_type_code,
      responseCode: statusResponse.response_code,
      installments: statusResponse.installments,
      installmentsAmount: statusResponse.installments_amount
    });
  } catch (error) {
    console.error('WebPay status error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to get WebPay status' });
  }
});

// Refund WebPay Transaction (Admin only)
app.post('/api/payments/webpay/refund', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    if (!webpayConfigured) {
      return res.status(503).json({ error: 'WebPay is not configured' });
    }

    const { token, amount } = req.body;

    if (!token || !amount) {
      return res.status(400).json({ error: 'Token and amount are required' });
    }

    if (!await findBookingPayment(token, 'webpay', req.user)) return res.status(404).json({ error: 'Pago no disponible' });
    const refundResponse = await WebpayPlus.Transaction.refund(token, amount);

    // Update payment status
    await query(
      `UPDATE payments SET status = CASE WHEN $3='NULLIFIED' THEN 'refunded' ELSE status END,
         payment_details = COALESCE(payment_details,'{}'::jsonb) || $1::jsonb
       WHERE provider_transaction_id = $2 AND provider='webpay' AND status='completed'`,
      [JSON.stringify({ refund: { type: refundResponse.type, responseCode: refundResponse.response_code, balance: refundResponse.balance } }),
        token, refundResponse.type]
    );

    res.json({
      type: refundResponse.type,
      balance: refundResponse.balance,
      authorizationCode: refundResponse.authorization_code,
      responseCode: refundResponse.response_code,
      authorizationDate: refundResponse.authorization_date,
      nullifiedAmount: refundResponse.nullified_amount
    });
  } catch (error) {
    console.error('WebPay refund error:', error.code || error.name);
    res.status(500).json({ error: 'Failed to refund WebPay transaction' });
  }
});

// ==================== PAYMENT RECORDS ROUTES ====================

// Get payments for a booking
app.get('/api/bookings/:bookingId/payments', authenticateToken, requireRole(['admin','client','owner']), async (req, res) => {
  try {
    const result = await query(
      `SELECT p.id,p.booking_id,p.amount,p.currency,p.provider,p.status,p.payment_method,p.paid_at,p.created_at
       FROM payments p JOIN bookings b ON p.booking_id=b.id JOIN properties listing ON listing.id=b.property_id
       WHERE p.booking_id=$1 AND ($2='admin' OR ($2='client' AND b.client_id=$3)
        OR ($2='owner' AND listing.owner_id=$3))`,
      [req.params.bookingId, req.user.role, req.user.id]);
    res.json(result.rows.map(p => ({
      id: p.id,
      bookingId: p.booking_id,
      amount: p.amount,
      currency: p.currency,
      provider: p.provider,
      status: p.status,
      paymentMethod: p.payment_method,
      paidAt: p.paid_at,
      createdAt: p.created_at
    })));
  } catch (error) {
    console.error('Get payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== SUPPLIES ROUTES ====================

// Get all supplies
app.get('/api/supplies', authenticateToken, requireRole(['admin', 'owner', 'cleaner']), async (req, res) => {
  try {
    const result = await query(
      `SELECT s.*, p.title as property_title, p.location as property_location
       FROM supplies s
       JOIN properties p ON s.property_id = p.id
       WHERE $1='admin' OR ($1='owner' AND p.owner_id=$2) OR
         ($1='cleaner' AND ${assignedCleaner})
       ORDER BY s.created_at DESC`, [req.user.role, req.user.id]
    );
    res.json(result.rows.map(s => ({
      id: s.id,
      propertyId: s.property_id,
      propertyTitle: s.property_title,
      propertyLocation: s.property_location,
      name: s.name,
      category: s.category,
      description: s.description,
      unitCost: s.unit_cost,
      quantity: s.quantity,
      unit: s.unit,
      supplier: s.supplier,
      purchaseDate: s.purchase_date,
      isRecurring: s.is_recurring,
      frequency: s.frequency,
      createdAt: s.created_at
    })));
  } catch (error) {
    console.error('Get supplies error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create supply (Admin only)
app.post('/api/supplies', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const {
      propertyId, name, category, description,
      unitCost, quantity, unit, supplier,
      purchaseDate, isRecurring, frequency
    } = req.body;

    const result = await query(
      `INSERT INTO supplies (property_id, name, category, description, unit_cost, quantity, unit, supplier, purchase_date, is_recurring, frequency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [propertyId, name, category, description, unitCost, quantity, unit, supplier, purchaseDate, isRecurring, frequency]
    );

    const s = result.rows[0];
    res.status(201).json({
      id: s.id,
      propertyId: s.property_id,
      name: s.name,
      category: s.category,
      description: s.description,
      unitCost: s.unit_cost,
      quantity: s.quantity,
      unit: s.unit,
      supplier: s.supplier,
      purchaseDate: s.purchase_date,
      isRecurring: s.is_recurring,
      frequency: s.frequency,
      createdAt: s.created_at
    });
  } catch (error) {
    console.error('Create supply error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== STATS ROUTES ====================

// Get dashboard stats (Admin)
app.get('/api/stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const propertiesCount = await query('SELECT COUNT(*) FROM properties WHERE is_active = true');
    const bookingsCount = await query('SELECT COUNT(*) FROM bookings');
    const revenueResult = await query('SELECT COALESCE(SUM(total_price), 0) as total FROM bookings WHERE charge_currency IS NULL AND status IN (\'confirmed\', \'completed\')');
    
    res.json({
      totalProperties: parseInt(propertiesCount.rows[0].count),
      totalBookings: parseInt(bookingsCount.rows[0].count),
      totalRevenue: parseFloat(revenueResult.rows[0].total),
      occupancyRate: 0
    });
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== HEALTH CHECK ====================

app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

app.get('/api/ready', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { rows: [schema] } = await query(`
      SELECT to_regclass('users') IS NOT NULL
         AND to_regclass('bookings') IS NOT NULL
         AND to_regclass('payments') IS NOT NULL
         AND to_regclass('settings') IS NOT NULL
         AND to_regclass('booking_whatsapp_messages') IS NOT NULL
         AND to_regclass('owner_whatsapp_accounts') IS NOT NULL
         AND to_regclass('owner_stripe_accounts') IS NOT NULL
         AND to_regclass('guest_stripe_checkouts') IS NOT NULL
         AND to_regclass('booking_payment_links') IS NOT NULL
         AND (SELECT count(*)=2 FROM information_schema.columns WHERE table_schema=current_schema()
           AND table_name='guest_stripe_checkouts' AND column_name IN ('mode','payment_intent_id'))
       AND (SELECT count(*)=4 FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name='users'
              AND column_name IN ('session_version','owner_approval_pending','deleted_at','preferred_currency'))
         AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema()
           AND table_name='properties' AND column_name='archived_at')
         AND (SELECT count(*)=2 FROM information_schema.columns WHERE table_schema=current_schema()
           AND table_name='bookings' AND column_name IN ('charge_currency','payment_collector'))
         AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema()
           AND table_name='properties' AND column_name='rate_currency') AS ready
    `);
    res.status(schema.ready ? 200 : 503).json({ status: schema.ready ? 'ready' : 'unavailable' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

// ==================== CALENDAR ROUTE ====================

// Get calendar data for all properties
app.get('/api/calendar', authenticateToken, async (req, res) => {
  try {
    const { month, year } = req.query;
    
    let dateFilter = '';
    const params = [req.user.role, req.user.id];
    
    if (month && year) {
      dateFilter = 'AND EXTRACT(MONTH FROM b.check_in) = $3 AND EXTRACT(YEAR FROM b.check_in) = $4';
      params.push(month, year);
    }

    const result = await query(
      `SELECT b.*, p.title as property_title, p.location as property_location
       FROM bookings b
       JOIN properties p ON b.property_id = p.id
       WHERE b.status IN ('confirmed', 'pending', 'completed')
       AND ($1='admin' OR ($1='owner' AND p.owner_id=$2) OR ($1='client' AND b.client_id=$2)
         OR ($1='cleaner' AND ${assignedCleaner}))
       ${dateFilter}
       ORDER BY b.check_in`,
      params
    );

    if (req.user.role === 'cleaner') {
      return res.json(result.rows.map(b => ({
        id: b.id, propertyId: b.property_id, checkIn: b.check_in, checkOut: b.check_out, status: b.status
      })));
    }
    res.json(result.rows.map(b => ({
      id: b.id,
      propertyId: b.property_id,
      propertyTitle: b.property_title,
      propertyLocation: b.property_location,
      checkIn: b.check_in,
      checkOut: b.check_out,
      guests: b.guests,
      totalPrice: b.total_price,
      status: b.status,
      source: b.source,
      guestName: b.guest_name,
      guestEmail: b.guest_email,
      guestPhone: b.guest_phone
    })));
  } catch (error) {
    console.error('Get calendar error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== SAAS MULTI-TENANT ROUTES ====================

// Middleware para detectar tenant por dominio
const detectTenant = async (req, res, next) => {
  try {
    const hostname = req.headers.host || req.hostname;
    
    // Buscar tenant por dominio
    const result = await query(
      'SELECT * FROM tenants WHERE domain = $1 OR custom_domain = $1',
      [hostname]
    );
    
    if (result.rows.length > 0) {
      req.tenant = result.rows[0];
    }
    
    next();
  } catch (error) {
    console.error('Tenant detection error:', error);
    next();
  }
};

// Get tenant config by domain (public)
app.get('/api/tenant/config', async (req, res) => {
  try {
    const hostname = req.headers.host || req.hostname;
    
    const result = await query(
      `SELECT t.*, tpl.name as template_name, tpl.preview_image_url 
       FROM tenants t
       LEFT JOIN templates tpl ON t.template_id = tpl.id
       WHERE t.domain = $1 OR t.custom_domain = $1`,
      [hostname]
    );
    
    if (result.rows.length === 0) {
      // Return default config for master site
      return res.json({
        isClientSite: false,
        companyName: 'LIFTYLIFE',
        showDestination: true,
        searchButtonText: 'Buscar propiedades'
      });
    }
    
    const tenant = result.rows[0];
    
    // Don't expose sensitive data
    res.json({
      isClientSite: true,
      companyName: tenant.company_name,
      logoUrl: tenant.logo_url,
      primaryColor: tenant.primary_color,
      secondaryColor: tenant.secondary_color,
      contactEmail: tenant.contact_email,
      contactPhone: tenant.contact_phone,
      contactLocation: tenant.contact_location,
      instagramUrl: tenant.instagram_url,
      showDestination: false,
      searchButtonText: 'Buscar disponibilidad',
      paymentCurrency: tenant.payment_currency,
      stripeEnabled: tenant.stripe_enabled,
      paypalEnabled: tenant.paypal_enabled,
      webpayEnabled: tenant.webpay_enabled,
      status: tenant.status
    });
  } catch (error) {
    console.error('Get tenant config error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== SUPER ADMIN ROUTES ====================

// Get all tenants (Super Admin only)
app.get('/api/admin/tenants', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query(
      `SELECT t.*, u.first_name as approved_by_name
       FROM tenants t
       LEFT JOIN users u ON t.approved_by = u.id
       ORDER BY t.created_at DESC`
    );
    
    res.json(result.rows.map(t => ({
      id: t.id,
      companyName: t.company_name,
      domain: t.domain,
      customDomain: t.custom_domain,
      adminEmail: t.admin_email,
      status: t.status,
      paymentStatus: t.payment_status,
      plan: t.plan,
      billingCycle: t.billing_cycle,
      monthlyPrice: t.monthly_price,
      maxProperties: t.max_properties,
      createdAt: t.created_at,
      activatedAt: t.activated_at,
      nextPaymentDate: t.next_payment_date,
      notes: t.notes,
      approvedBy: t.approved_by_name,
      approvedAt: t.approved_at
    })));
  } catch (error) {
    console.error('Get tenants error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create new tenant (from landing page)
app.post('/api/admin/tenants', async (req, res) => {
  try {
    const {
      companyName,
      domain,
      adminEmail,
      plan = 'starter',
      billingCycle = 'monthly'
    } = req.body;
    
    // Check if domain exists
    const existing = await query(
      'SELECT * FROM tenants WHERE domain = $1 OR custom_domain = $1',
      [domain]
    );
    
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Domain already registered' });
    }
    
    // Set price based on plan
    const prices = {
      starter: { monthly: 49, annual: 470 },
      professional: { monthly: 79, annual: 758 },
      enterprise: { monthly: 149, annual: 1430 }
    };
    
    const price = prices[plan][billingCycle];
    const maxProps = { starter: 5, professional: 15, enterprise: 999 };
    
    const result = await query(
      `INSERT INTO tenants (
        company_name, domain, admin_email, status, payment_status,
        plan, billing_cycle, monthly_price, max_properties
      ) VALUES ($1, $2, $3, 'pending', 'pending', $4, $5, $6, $7)
      RETURNING *`,
      [companyName, domain, adminEmail, plan, billingCycle, price, maxProps[plan]]
    );
    
    const tenant = result.rows[0];
    
    // TODO: Send email notification to admin
    
    res.status(201).json({
      id: tenant.id,
      companyName: tenant.company_name,
      domain: tenant.domain,
      status: tenant.status,
      message: 'Tenant created successfully. Awaiting payment approval.'
    });
  } catch (error) {
    console.error('Create tenant error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Approve tenant payment (Super Admin)
app.put('/api/admin/tenants/:id/approve', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const { notes } = req.body;
    
    const result = await query(
      `UPDATE tenants 
       SET status = 'active', 
           payment_status = 'paid',
           activated_at = CURRENT_TIMESTAMP,
           next_payment_date = CURRENT_TIMESTAMP + INTERVAL '1 month',
           approved_by = $1,
           approved_at = CURRENT_TIMESTAMP,
           notes = COALESCE($2, notes)
       WHERE id = $3
       RETURNING *`,
      [req.user.id, notes, req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found' });
    }
    
    // Create subscription record
    await query(
      `INSERT INTO subscriptions (tenant_id, amount, currency, billing_cycle, payment_method, status, approved_by, approved_at, description)
       VALUES ($1, $2, 'USD', $3, 'other', 'completed', $4, CURRENT_TIMESTAMP, $5)`,
      [req.params.id, result.rows[0].monthly_price, result.rows[0].billing_cycle, req.user.id, notes || 'Manual approval']
    );
    
    // TODO: Send welcome email to tenant
    
    res.json({
      message: 'Tenant approved successfully',
      tenant: {
        id: result.rows[0].id,
        companyName: result.rows[0].company_name,
        status: 'active'
      }
    });
  } catch (error) {
    console.error('Approve tenant error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Suspend tenant (Super Admin)
app.put('/api/admin/tenants/:id/suspend', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const { reason } = req.body;
    
    const result = await query(
      `UPDATE tenants 
       SET status = 'suspended',
           notes = COALESCE(notes || '\n' || $1, $1)
       WHERE id = $2
       RETURNING *`,
      [`Suspended: ${reason}`, req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found' });
    }
    
    res.json({ message: 'Tenant suspended successfully' });
  } catch (error) {
    console.error('Suspend tenant error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get pending payments (Super Admin dashboard)
app.get('/api/admin/payments/pending', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query(
      `SELECT t.id, t.company_name, t.domain, t.admin_email, t.monthly_price, 
              t.billing_cycle, t.plan, t.created_at, t.notes
       FROM tenants t
       WHERE t.status = 'pending' OR t.payment_status = 'pending'
       ORDER BY t.created_at DESC`
    );
    
    res.json(result.rows);
  } catch (error) {
    console.error('Get pending payments error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get admin dashboard stats (Super Admin)
app.get('/api/admin/stats', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const stats = await query(`
      SELECT 
        (SELECT COUNT(*) FROM tenants WHERE status = 'active') as active_tenants,
        (SELECT COUNT(*) FROM tenants WHERE status = 'pending') as pending_tenants,
        (SELECT COUNT(*) FROM tenants WHERE status = 'suspended') as suspended_tenants,
        (SELECT COALESCE(SUM(monthly_price), 0) FROM tenants WHERE status = 'active' AND billing_cycle = 'monthly') as monthly_revenue,
        (SELECT COALESCE(SUM(monthly_price), 0) FROM tenants WHERE status = 'active' AND billing_cycle = 'annual') as annual_revenue,
        (SELECT COUNT(*) FROM subscriptions WHERE status = 'completed' AND created_at >= DATE_TRUNC('month', CURRENT_DATE)) as payments_this_month
    `);
    
    res.json(stats.rows[0]);
  } catch (error) {
    console.error('Get admin stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all templates (Super Admin)
app.get('/api/admin/templates', authenticateToken, requireRole(['admin']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM templates WHERE is_active = true ORDER BY name');
    res.json(result.rows);
  } catch (error) {
    console.error('Get templates error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// ==================== ERROR HANDLING ====================

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ==================== START SERVER ====================

app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  bookingWhatsApp.start(createGuestToken, decrypt);
  console.log(`🚀 Lifty Life Server running on port ${PORT}`);
  console.log(`📡 API available at http://localhost:${PORT}/api`);
  console.log(`🔒 Security: Rate limiting enabled`);
  console.log(`💳 Stripe: ${stripe ? 'Configured' : 'Not configured'}`);
  console.log(`💰 PayPal: ${paypalClient ? 'Configured' : 'Not configured'}`);
  console.log(`🇨🇱 WebPay: ${webpayConfigured ? 'Configured' : 'Not configured'}`);
});

module.exports = app;
