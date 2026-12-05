import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { get, run, all } from './db.js';
import { HttpError, uid, nowIso } from './utils.js';

export const TOKEN_COOKIE = 'portal_token';

export function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password, hash) {
  try {
    return bcrypt.compareSync(password, hash);
  } catch {
    return false;
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function setAuthCookie(res, token) {
  const secure =
    config.cookieSecure === true || (config.cookieSecure === 'auto' && Boolean(res.req?.secure));
  res.cookie(TOKEN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(TOKEN_COOKIE, { path: '/' });
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
    two_factor_enabled: Boolean(row.two_factor_enabled),
  };
}

export function getAuthUser(req) {
  const header = req.get('authorization') || '';
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const token = req.cookies?.[TOKEN_COOKIE] || bearer;
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const row = get('SELECT * FROM users WHERE id = ?', [payload.sub]);
    return row ? publicUser(row) : null;
  } catch {
    return null;
  }
}

export function authRequired(req, res, next) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required' });
  req.user = user;
  return next();
}

export function adminRequired(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  return next();
}

const loginAttempts = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 12;

export function loginRateLimit(req, res, next) {
  const key = `${req.ip}|${String(req.body?.email || '').toLowerCase()}`;
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
    return res.status(429).json({ error: 'Too many login attempts. Try again in a few minutes.' });
  }
  req.recordLoginFailure = () => {
    const current = loginAttempts.get(key);
    if (!current || current.resetAt <= now) {
      loginAttempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      current.count += 1;
    }
  };
  req.clearLoginFailures = () => loginAttempts.delete(key);
  return next();
}

export function seedAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  const existing = get('SELECT id FROM users WHERE email = ?', [config.adminEmail]);
  if (existing) return;
  const users = all('SELECT id FROM users LIMIT 1');
  run(
    'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [uid('usr'), config.adminEmail, config.adminName, hashPassword(config.adminPassword), users.length ? 'admin' : 'admin', nowIso()]
  );
}

export function usersExist() {
  return all('SELECT id FROM users LIMIT 1').length > 0;
}

export function assertPassword(password, name = 'password') {
  if (typeof password !== 'string' || password.length < 8) {
    throw new HttpError(400, `${name} must be at least 8 characters`);
  }
  if (password.length > 200) throw new HttpError(400, `${name} is too long`);
  return password;
}
