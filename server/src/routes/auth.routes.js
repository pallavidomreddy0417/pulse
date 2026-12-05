import { Router } from 'express';
import { config } from '../config.js';
import { get, run } from '../db.js';
import {
  assertPassword,
  authRequired,
  clearAuthCookie,
  getAuthUser,
  hashPassword,
  loginRateLimit,
  publicUser,
  setAuthCookie,
  signToken,
  usersExist,
  verifyPassword,
} from '../auth.js';
import {
  beginTwoFactorSetup,
  completeTwoFactorSetup,
  consumeLoginChallenge,
  consumeRecoveryCode,
  disableTwoFactor,
  isRecoveryCode,
  issueLoginChallenge,
  regenerateRecoveryCodes,
  resolveLoginChallenge,
  totpVerify,
} from '../twofactor.js';
import { asyncHandler, HttpError, nowIso, requireString, uid } from '../utils.js';

const router = Router();
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function finishLogin(res, row) {
  run('UPDATE users SET last_login_at = ? WHERE id = ?', [nowIso(), row.id]);
  const user = publicUser({ ...row, last_login_at: nowIso() });
  setAuthCookie(res, signToken(user));
  return user;
}

function verifySecondFactor(row, code) {
  if (isRecoveryCode(code)) return consumeRecoveryCode(row.id, code);
  return totpVerify(code, row.two_factor_secret);
}

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const hasUsers = usersExist();
    if (!config.allowRegistration && hasUsers) throw new HttpError(403, 'Registration is disabled for this workspace');

    const name = requireString(req.body?.name, 'Name', { max: 120 });
    const email = requireString(req.body?.email, 'Email', { max: 200 }).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
    assertPassword(req.body?.password);

    const existing = get('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) throw new HttpError(409, 'An account with that email already exists');

    const role = hasUsers ? 'member' : 'admin';
    const id = uid('usr');
    run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      email,
      name,
      hashPassword(req.body.password),
      role,
      nowIso(),
    ]);
    const user = publicUser(get('SELECT * FROM users WHERE id = ?', [id]));
    setAuthCookie(res, signToken(user));
    res.status(201).json({ user });
  })
);

router.post(
  '/login',
  loginRateLimit,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) throw new HttpError(400, 'Email and password are required');
    const row = get('SELECT * FROM users WHERE email = ?', [email]);
    if (!row || !verifyPassword(password, row.password_hash)) {
      req.recordLoginFailure?.();
      throw new HttpError(401, 'Invalid email or password');
    }

    if (row.two_factor_enabled) {
      // Some API clients can supply the second factor in the first request.
      if (req.body?.code !== undefined) {
        if (!verifySecondFactor(row, req.body.code)) {
          req.recordLoginFailure?.();
          throw new HttpError(400, 'Invalid authenticator code or recovery code');
        }
        req.clearLoginFailures?.();
        return res.json({ user: finishLogin(res, row) });
      }

      const challenge = issueLoginChallenge(row.id);
      return res.json({ twoFactorRequired: true, challenge });
    }

    req.clearLoginFailures?.();
    return res.json({ user: finishLogin(res, row) });
  })
);

router.post(
  '/2fa/verify',
  loginRateLimit,
  asyncHandler(async (req, res) => {
    const challenge = resolveLoginChallenge(req.body?.challenge);
    if (!challenge) throw new HttpError(400, 'Verification expired. Sign in again.');
    const row = get('SELECT * FROM users WHERE id = ?', [challenge.user_id]);
    if (!row?.two_factor_enabled) throw new HttpError(400, 'Verification expired. Sign in again.');

    if (!verifySecondFactor(row, req.body?.code)) {
      req.recordLoginFailure?.();
      throw new HttpError(400, 'Invalid authenticator code or recovery code');
    }

    run('DELETE FROM login_challenges WHERE user_id = ?', [row.id]);
    consumeLoginChallenge(row.id, challenge.id);
    req.clearLoginFailures?.();
    res.json({ user: finishLogin(res, row) });
  })
);

router.post(
  '/2fa/setup',
  authRequired,
  asyncHandler(async (req, res) => {
    const setup = await beginTwoFactorSetup(req.user.id);
    res.json({ setup });
  })
);

router.post(
  '/2fa/enable',
  authRequired,
  asyncHandler(async (req, res) => {
    const result = completeTwoFactorSetup(req.user.id, req.body?.code);
    res.json({
      ok: true,
      recoveryCodes: result.recoveryCodes,
      user: publicUser(get('SELECT * FROM users WHERE id = ?', [req.user.id])),
    });
  })
);

router.post(
  '/2fa/disable',
  authRequired,
  asyncHandler(async (req, res) => {
    disableTwoFactor(req.user.id, req.body?.code);
    res.json({ ok: true, user: publicUser(get('SELECT * FROM users WHERE id = ?', [req.user.id])) });
  })
);

router.post(
  '/2fa/recovery-codes',
  authRequired,
  asyncHandler(async (req, res) => {
    const result = regenerateRecoveryCodes(req.user.id, req.body?.code);
    res.json({ ok: true, recoveryCodes: result.recoveryCodes });
  })
);

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  return res.json({ user });
});

router.patch(
  '/me',
  authRequired,
  asyncHandler(async (req, res) => {
    const row = get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (!row) throw new HttpError(404, 'User not found');
    const updates = [];
    const params = [];
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Name', { max: 120 }));
    }
    if (req.body?.newPassword) {
      if (!verifyPassword(String(req.body?.currentPassword || ''), row.password_hash)) {
        throw new HttpError(400, 'Current password is incorrect');
      }
      assertPassword(req.body.newPassword, 'New password');
      updates.push('password_hash = ?');
      params.push(hashPassword(req.body.newPassword));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    params.push(row.id);
    run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', [row.id])) });
  })
);

export default router;
