import { Router } from 'express';
import { all, get, run } from '../db.js';
import { adminRequired, authRequired, assertPassword, hashPassword, publicUser } from '../auth.js';
import { asyncHandler, HttpError, nowIso, requireString, uid } from '../utils.js';

const router = Router();

router.use(authRequired, adminRequired);

router.get('/', (req, res) => {
  const users = all('SELECT * FROM users ORDER BY created_at ASC').map(publicUser);
  res.json({ users });
});

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const name = requireString(req.body?.name, 'Name', { max: 120 });
    const email = requireString(req.body?.email, 'Email', { max: 200 }).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
    assertPassword(req.body?.password);
    const role = req.body?.role === 'admin' ? 'admin' : 'member';
    if (get('SELECT id FROM users WHERE email = ?', [email])) throw new HttpError(409, 'That email is already registered');
    const id = uid('usr');
    run('INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      email,
      name,
      hashPassword(req.body.password),
      role,
      nowIso(),
    ]);
    res.status(201).json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', [id])) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const row = get('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!row) throw new HttpError(404, 'User not found');
    const updates = [];
    const params = [];
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Name', { max: 120 }));
    }
    if (req.body?.role !== undefined) {
      const role = req.body.role === 'admin' ? 'admin' : 'member';
      if (row.id === req.user.id && role !== 'admin') {
        throw new HttpError(400, 'You cannot remove your own admin role');
      }
      updates.push('role = ?');
      params.push(role);
    }
    if (req.body?.password) {
      assertPassword(req.body.password);
      updates.push('password_hash = ?');
      params.push(hashPassword(req.body.password));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    params.push(row.id);
    run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', [row.id])) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user.id) throw new HttpError(400, 'You cannot delete your own account');
    const row = get('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!row) throw new HttpError(404, 'User not found');
    if (row.role === 'admin') {
      const admins = all("SELECT id FROM users WHERE role = 'admin'");
      if (admins.length <= 1) throw new HttpError(400, 'The workspace needs at least one admin');
    }
    run('DELETE FROM users WHERE id = ?', [row.id]);
    res.json({ ok: true });
  })
);

export default router;
