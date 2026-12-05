import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(rootDir, 'data');

fs.mkdirSync(dataDir, { recursive: true });

function loadJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) return process.env.JWT_SECRET.trim();
  const file = path.join(dataDir, '.jwt-secret');
  try {
    if (fs.existsSync(file)) {
      const existing = fs.readFileSync(file, 'utf8').trim();
      if (existing) return existing;
    }
  } catch {
    /* ignore and regenerate */
  }
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export const config = {
  rootDir,
  dataDir,
  dbPath: process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(dataDir, 'portal.db'),
  port: Number(process.env.PORT || 8080),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: loadJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Administrator',
  allowRegistration: process.env.ALLOW_REGISTRATION !== 'false',
  // "auto" sets the Secure cookie flag only when the request arrived over HTTPS.
  cookieSecure:
    process.env.COOKIE_SECURE === 'true'
      ? true
      : process.env.COOKIE_SECURE === 'false'
        ? false
        : 'auto',
  tlsCert: process.env.TLS_CERT ? path.resolve(process.env.TLS_CERT) : '',
  tlsKey: process.env.TLS_KEY ? path.resolve(process.env.TLS_KEY) : '',
  tlsPort: Number(process.env.TLS_PORT || 443),
  // Port seen by browsers (the host port when running in Docker).
  tlsPublicPort: Number(process.env.TLS_PUBLIC_PORT || process.env.TLS_PORT || 443),
  httpsRedirect: process.env.HTTPS_REDIRECT !== 'false',
  twoFactorIssuer: (process.env.TWO_FACTOR_ISSUER || 'Pulse').trim() || 'Pulse',
  // Used only for demo-data seeding when the request host is unavailable.
  appBaseUrl: (process.env.APP_BASE_URL || '').replace(/\/+$/, ''),
  requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS || 30000),
  maxResponseBytes: Number(process.env.MAX_RESPONSE_BYTES || 1_000_000),
  webDist: path.join(rootDir, 'web', 'dist'),
};

export const isProd = config.nodeEnv === 'production';
