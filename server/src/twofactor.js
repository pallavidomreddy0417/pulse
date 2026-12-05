import crypto from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { config } from './config.js';
import { all, get, run, tx } from './db.js';
import { hashPassword, verifyPassword } from './auth.js';
import { HttpError, nowIso, uid } from './utils.js';

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RECOVERY_CODE_COUNT = 8;
const RECOVERY_RE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function newRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    crypto.randomBytes(4).toString('hex').toUpperCase().replace(/(.{4})/g, '$1-').replace(/-$/, '')
  );
}

export function isRecoveryCode(code) {
  return RECOVERY_RE.test(String(code || '').trim().toUpperCase());
}

export function totpVerify(code, secret) {
  if (!secret || !/^\d{6}$/.test(String(code || '').trim())) return false;
  try {
    const result = verifySync({ token: String(code).trim(), secret });
    return typeof result === 'boolean' ? result : Boolean(result?.valid);
  } catch {
    return false;
  }
}

export async function beginTwoFactorSetup(userId) {
  const secret = generateSecret();
  const row = get('SELECT email FROM users WHERE id = ?', [userId]);
  if (!row) throw new HttpError(404, 'User not found');
  const recoveryCodes = newRecoveryCodes();

  tx(() => {
    run('DELETE FROM two_factor_challenges WHERE user_id = ? OR created_at < ?', [
      userId,
      new Date(Date.now() - CHALLENGE_TTL_MS).toISOString(),
    ]);
    run('INSERT INTO two_factor_challenges (id, user_id, secret, recovery_codes, created_at) VALUES (?, ?, ?, ?, ?)', [
      uid('2fa'),
      userId,
      secret,
      JSON.stringify(recoveryCodes),
      nowIso(),
    ]);
  });

  const uri = generateURI({ issuer: config.twoFactorIssuer, label: row.email, secret });
  const qr = await QRCode.toDataURL(uri, { width: 256, margin: 1 });
  return { secret, uri, qr, recoveryCodes };
}

export function completeTwoFactorSetup(userId, code) {
  const challenges = all('SELECT * FROM two_factor_challenges WHERE user_id = ? ORDER BY created_at DESC', [userId]);
  const valid = challenges.find((challenge) => {
    if (Date.parse(challenge.created_at) + CHALLENGE_TTL_MS < Date.now()) return false;
    return totpVerify(code, challenge.secret);
  });
  if (!valid) throw new HttpError(400, 'That code is invalid or the setup request expired');
  const recoveryCodes = JSON.parse(valid.recovery_codes || '[]');

  tx(() => {
    run('UPDATE users SET two_factor_enabled = 1, two_factor_secret = ?, two_factor_enrolled_at = ? WHERE id = ?', [
      valid.secret,
      nowIso(),
      userId,
    ]);
    run('DELETE FROM recovery_codes WHERE user_id = ?', [userId]);
    for (const value of recoveryCodes) {
      run('INSERT INTO recovery_codes (id, user_id, hash, created_at) VALUES (?, ?, ?, ?)', [
        uid('rcv'),
        userId,
        hashPassword(value),
        nowIso(),
      ]);
    }
    run('DELETE FROM two_factor_challenges WHERE user_id = ?', [userId]);
  });

  return { ok: true, recoveryCodes };
}

export function disableTwoFactor(userId, code) {
  const row = get('SELECT two_factor_secret FROM users WHERE id = ?', [userId]);
  if (!row?.two_factor_secret || !totpVerify(code, row.two_factor_secret)) {
    throw new HttpError(400, 'Invalid authenticator code');
  }
  tx(() => {
    run('UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_enrolled_at = NULL WHERE id = ?', [
      userId,
    ]);
    run('DELETE FROM recovery_codes WHERE user_id = ?', [userId]);
  });
  return { ok: true };
}

export function regenerateRecoveryCodes(userId, code) {
  const row = get('SELECT two_factor_secret FROM users WHERE id = ?', [userId]);
  if (!row?.two_factor_secret || !totpVerify(code, row.two_factor_secret)) {
    throw new HttpError(400, 'Invalid authenticator code');
  }
  const recoveryCodes = newRecoveryCodes();
  tx(() => {
    run('DELETE FROM recovery_codes WHERE user_id = ?', [userId]);
    for (const value of recoveryCodes) {
      run('INSERT INTO recovery_codes (id, user_id, hash, created_at) VALUES (?, ?, ?, ?)', [
        uid('rcv'),
        userId,
        hashPassword(value),
        nowIso(),
      ]);
    }
  });
  return { recoveryCodes };
}

export function issueLoginChallenge(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  tx(() => {
    run('DELETE FROM login_challenges WHERE user_id = ? OR expires_at < ?', [userId, nowIso()]);
    run('INSERT INTO login_challenges (id, user_id, hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', [
      uid('l2f'),
      userId,
      hashPassword(token),
      new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS).toISOString(),
      nowIso(),
    ]);
  });
  return token;
}

export function resolveLoginChallenge(token) {
  if (typeof token !== 'string' || !token.trim() || token.length > 200) return null;
  const rows = all('SELECT * FROM login_challenges WHERE expires_at > ? ORDER BY created_at DESC', [nowIso()]);
  return rows.find((entry) => verifyPassword(token.trim(), entry.hash)) || null;
}

export function consumeLoginChallenge(userId, id) {
  run('DELETE FROM login_challenges WHERE user_id = ? OR id = ?', [userId, id]);
}

export function consumeRecoveryCode(userId, code) {
  const candidates = all('SELECT * FROM recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]);
  const match = candidates.find((entry) => verifyPassword(String(code || '').trim().toUpperCase(), entry.hash));
  if (!match) return false;
  run('UPDATE recovery_codes SET used_at = ? WHERE id = ?', [nowIso(), match.id]);
  return true;
}
