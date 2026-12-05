import { Router } from 'express';
import { all, get, run } from '../db.js';
import { authRequired } from '../auth.js';
import { regenerateCollectionSuite } from '../postman/import.js';
import { decorateRun } from './projects.routes.js';
import {
  asyncHandler,
  HttpError,
  nowIso,
  optionalString,
  parseJson,
  projectSettings,
  requireString,
  toJson,
} from '../utils.js';

const router = Router();
router.use(authRequired);

function collectionOr404(id) {
  const collection = get('SELECT * FROM collections WHERE id = ?', [id]);
  if (!collection) throw new HttpError(404, 'Collection not found');
  const project = get('SELECT * FROM projects WHERE id = ?', [collection.project_id]);
  if (!project) throw new HttpError(404, 'Project not found');
  return { collection, project };
}

function collectionStats(collectionId) {
  const runs = all("SELECT summary, finished_at, created_at, status FROM runs WHERE collection_id = ? ORDER BY created_at DESC LIMIT 20", [
    collectionId,
  ]).map((row) => ({ ...row, summary: parseJson(row.summary, {}) }));
  const completed = runs.filter((row) => (row.summary?.completed || 0) > 0);
  const passed = completed.reduce((sum, row) => sum + (row.summary.passed || 0), 0);
  const failed = completed.reduce((sum, row) => sum + (row.summary.failed || 0), 0);
  const executed = passed + failed;
  return {
    passRate: executed ? Math.round((passed / executed) * 1000) / 10 : null,
    runCount: runs.length,
    trend: [...completed]
      .slice(0, 15)
      .reverse()
      .map((row) => ({
        id: row.id,
        at: row.finished_at || row.created_at,
        passRate: row.summary.passRate || 0,
        passed: row.summary.passed || 0,
        failed: row.summary.failed || 0,
        total: row.summary.completed || 0,
      })),
  };
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { collection, project } = collectionOr404(req.params.id);
    const meta = parseJson(collection.meta, {});
    const requests = all('SELECT * FROM requests WHERE collection_id = ? ORDER BY order_index, rowid', [collection.id]).map(
      (request) => ({
        id: request.id,
        name: request.name,
        folder: request.folder,
        method: request.method,
        url: request.url,
        order_index: request.order_index,
        meta: parseJson(request.meta, {}),
        has_script: Boolean(parseJson(request.scripts, {}).test),
      })
    );
    const tests = all('SELECT * FROM tests WHERE collection_id = ? ORDER BY rowid', [collection.id]).map((test) => ({
      ...test,
      spec: parseJson(test.spec, {}),
      auto: Boolean(test.auto),
      enabled: Boolean(test.enabled),
    }));
    const scenarios = all('SELECT * FROM scenarios WHERE collection_id = ? ORDER BY created_at', [collection.id]).map(
      (scenario) => ({ ...scenario, steps: parseJson(scenario.steps, []), enabled: Boolean(scenario.enabled) })
    );
    const environments = all('SELECT * FROM environments WHERE project_id = ? ORDER BY created_at', [project.id]).map(
      (environment) => ({
        ...environment,
        values: parseJson(environment.values_json, []),
        is_default: Boolean(environment.is_default),
      })
    );
    const runs = all(
      `SELECT r.*, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.collection_id = ? ORDER BY r.created_at DESC LIMIT 12`,
      [collection.id]
    ).map(decorateRun);

    res.json({
      collection: { ...collection, meta },
      project: { id: project.id, name: project.name, settings: projectSettings(project) },
      requests,
      tests,
      scenarios,
      environments,
      runs,
      stats: collectionStats(collection.id),
    });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { collection } = collectionOr404(req.params.id);
    const updates = [];
    const params = [];
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Collection name', { max: 200 }));
    }
    if (req.body?.description !== undefined) {
      updates.push('description = ?');
      params.push(optionalString(req.body.description, 'Description', { max: 4000 }));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    updates.push('updated_at = ?');
    params.push(nowIso(), collection.id);
    run(`UPDATE collections SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ collection: get('SELECT * FROM collections WHERE id = ?', [collection.id]) });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { collection } = collectionOr404(req.params.id);
    run('DELETE FROM collections WHERE id = ?', [collection.id]);
    res.json({ ok: true });
  })
);

router.post(
  '/:id/generate',
  asyncHandler(async (req, res) => {
    const { collection, project } = collectionOr404(req.params.id);
    try {
      const result = regenerateCollectionSuite(collection.id, projectSettings(project));
      res.json({ ...result, ok: true });
    } catch (error) {
      throw new HttpError(400, error.message);
    }
  })
);

router.get(
  '/:id/requests/:requestId',
  asyncHandler(async (req, res) => {
    const { collection } = collectionOr404(req.params.id);
    const request = get('SELECT * FROM requests WHERE id = ? AND collection_id = ?', [req.params.requestId, collection.id]);
    if (!request) throw new HttpError(404, 'Request not found');
    res.json({
      request: {
        ...request,
        url_json: parseJson(request.url_json, {}),
        headers: parseJson(request.headers, []),
        body: parseJson(request.body, null),
        auth: parseJson(request.auth, null),
        scripts: parseJson(request.scripts, {}),
        meta: parseJson(request.meta, {}),
      },
    });
  })
);

router.get(
  '/:id/runs',
  asyncHandler(async (req, res) => {
    const { collection } = collectionOr404(req.params.id);
    const runs = all(
      `SELECT r.*, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.collection_id = ? ORDER BY r.created_at DESC LIMIT 50`,
      [collection.id]
    ).map(decorateRun);
    res.json({ runs });
  })
);

export default router;

export function parseTestRow(row) {
  return { ...row, spec: parseJson(row.spec, {}), enabled: Boolean(row.enabled), auto: Boolean(row.auto) };
}
