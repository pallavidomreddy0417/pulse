import { Router } from 'express';
import { all, get, run } from '../db.js';
import { authRequired } from '../auth.js';
import { asyncHandler, HttpError } from '../utils.js';

const router = Router();
router.use(authRequired);

router.patch(
  '/bulk',
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => typeof id === 'string') : [];
    if (!ids.length) throw new HttpError(400, 'No test ids supplied');
    const enabled = req.body?.enabled ? 1 : 0;
    for (const id of ids.slice(0, 2000)) run('UPDATE tests SET enabled = ? WHERE id = ?', [enabled, id]);
    res.json({ ok: true, updated: ids.length });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const test = get('SELECT * FROM tests WHERE id = ?', [req.params.id]);
    if (!test) throw new HttpError(404, 'Test not found');
    if (req.body?.enabled === undefined) throw new HttpError(400, 'enabled is required');
    run('UPDATE tests SET enabled = ? WHERE id = ?', [req.body.enabled ? 1 : 0, test.id]);
    res.json({ test: { ...test, enabled: Boolean(req.body.enabled) } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const test = get('SELECT * FROM tests WHERE id = ?', [req.params.id]);
    if (!test) throw new HttpError(404, 'Test not found');
    run('DELETE FROM tests WHERE id = ?', [test.id]);
    res.json({ ok: true, remaining: all('SELECT id FROM tests WHERE collection_id = ?', [test.collection_id]).length });
  })
);

export default router;
