import { Router } from 'express';
import { all, get, run } from '../db.js';
import { authRequired } from '../auth.js';
import { asyncHandler, HttpError, parseJson, requireString } from '../utils.js';

const router = Router();
router.use(authRequired);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const scenario = get('SELECT * FROM scenarios WHERE id = ?', [req.params.id]);
    if (!scenario) throw new HttpError(404, 'Scenario not found');
    res.json({ scenario: { ...scenario, steps: parseJson(scenario.steps, []), enabled: Boolean(scenario.enabled) } });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const scenario = get('SELECT * FROM scenarios WHERE id = ?', [req.params.id]);
    if (!scenario) throw new HttpError(404, 'Scenario not found');
    const updates = [];
    const params = [];
    if (req.body?.enabled !== undefined) {
      updates.push('enabled = ?');
      params.push(req.body.enabled ? 1 : 0);
    }
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Scenario name', { max: 200 }));
    }
    if (req.body?.description !== undefined) {
      updates.push('description = ?');
      params.push(String(req.body.description || '').slice(0, 2000));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    params.push(scenario.id);
    run(`UPDATE scenarios SET ${updates.join(', ')} WHERE id = ?`, params);
    const updated = get('SELECT * FROM scenarios WHERE id = ?', [scenario.id]);
    res.json({ scenario: { ...updated, steps: parseJson(updated.steps, []), enabled: Boolean(updated.enabled) } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const scenario = get('SELECT * FROM scenarios WHERE id = ?', [req.params.id]);
    if (!scenario) throw new HttpError(404, 'Scenario not found');
    run('DELETE FROM scenarios WHERE id = ?', [scenario.id]);
    res.json({ ok: true, remaining: all('SELECT id FROM scenarios WHERE collection_id = ?', [scenario.collection_id]).length });
  })
);

export default router;
