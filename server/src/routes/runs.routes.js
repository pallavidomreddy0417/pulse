import { Router } from 'express';
import { all, get, run } from '../db.js';
import { authRequired } from '../auth.js';
import { decorateRun } from './projects.routes.js';
import { toJUnit, toReportHtml } from '../engine/export.js';
import { cancelRun, startRun } from '../engine/runner.js';
import { asyncHandler, HttpError, nowIso, parseJson, toInt, toJson, uid } from '../utils.js';

const router = Router();
router.use(authRequired);

const MODES = new Set(['tests', 'scenario', 'suite']);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(toInt(req.query.limit, 50), 1), 200);
    const runs = all(
      `SELECT r.*, p.name AS project_name, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       ORDER BY r.created_at DESC LIMIT ?`,
      [limit]
    ).map(decorateRun);
    res.json({ runs });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const collectionId = String(req.body?.collectionId || '');
    const collection = get('SELECT * FROM collections WHERE id = ?', [collectionId]);
    if (!collection) throw new HttpError(404, 'Collection not found');
    const project = get('SELECT * FROM projects WHERE id = ?', [collection.project_id]);
    if (!project) throw new HttpError(404, 'Project not found');

    const mode = MODES.has(req.body?.mode) ? req.body.mode : 'tests';
    let scenario = null;
    if (mode === 'scenario') {
      if (!req.body?.scenarioId) throw new HttpError(400, 'scenarioId is required when running a scenario');
      scenario = get('SELECT * FROM scenarios WHERE id = ? AND collection_id = ?', [req.body.scenarioId, collection.id]);
      if (!scenario) throw new HttpError(404, 'Scenario not found in this collection');
    }

    let environment = null;
    if (req.body?.environmentId) {
      environment = get('SELECT * FROM environments WHERE id = ? AND project_id = ?', [req.body.environmentId, project.id]);
      if (!environment) throw new HttpError(404, 'Environment not found in this project');
    } else {
      environment = get('SELECT * FROM environments WHERE project_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1', [project.id]);
    }

    const testIds = Array.isArray(req.body?.testIds)
      ? req.body.testIds.filter((id) => typeof id === 'string').slice(0, 2000)
      : [];
    const options = {
      stopOnFailure:
        req.body?.stopOnFailure !== undefined ? Boolean(req.body.stopOnFailure) : mode === 'scenario',
      timeoutMs: Math.min(Math.max(toInt(req.body?.timeoutMs, 30000), 1000), 120000),
      testIds,
    };
    if (mode === 'scenario') options.testIds = [];

    const id = uid('run');
    const initialSummary = { total: 0, completed: 0, passed: 0, failed: 0, skipped: 0, passRate: 0, durationMs: 0 };
    run(
      `INSERT INTO runs (id, project_id, collection_id, scenario_id, environment_id, mode, status, options, summary, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        project.id,
        collection.id,
        scenario?.id || null,
        environment?.id || null,
        mode,
        'queued',
        toJson(options),
        toJson(initialSummary),
        req.user.id,
        nowIso(),
      ]
    );

    setImmediate(() => {
      startRun(id).catch((error) => {
        try {
          run('UPDATE runs SET status = ?, error = ?, finished_at = ? WHERE id = ?', [
            'error',
            error?.message || String(error),
            nowIso(),
            id,
          ]);
        } catch {
          /* ignore */
        }
      });
    });

    const created = get(
      `SELECT r.*, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.id = ?`,
      [id]
    );
    res.status(202).json({ run: decorateRun(created) });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const run = get(
      `SELECT r.*, p.name AS project_name, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name,
              u.name AS created_by_name
       FROM runs r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.id = ?`,
      [req.params.id]
    );
    if (!run) throw new HttpError(404, 'Run not found');
    const results = all('SELECT * FROM run_results WHERE run_id = ? ORDER BY seq ASC', [run.id]).map((result) => ({
      ...result,
      request: parseJson(result.request, null),
      response: parseJson(result.response, null),
      assertions: parseJson(result.assertions, []),
      logs: parseJson(result.logs, []),
      test_id: result.test_id,
      scenario_id: result.scenario_id,
    }));
    res.json({ run: decorateRun(run), results });
  })
);

router.post(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const run = get('SELECT * FROM runs WHERE id = ?', [req.params.id]);
    if (!run) throw new HttpError(404, 'Run not found');
    if (!['queued', 'running'].includes(run.status)) throw new HttpError(400, 'This run has already finished');
    cancelRun(run.id);
    res.json({ ok: true });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const existing = get('SELECT * FROM runs WHERE id = ?', [req.params.id]);
    if (!existing) throw new HttpError(404, 'Run not found');
    run('DELETE FROM runs WHERE id = ?', [existing.id]);
    res.json({ ok: true });
  })
);

router.get(
  '/:id/export',
  asyncHandler(async (req, res) => {
    const run = get(
      `SELECT r.*, p.name AS project_name, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN projects p ON p.id = r.project_id
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.id = ?`,
      [req.params.id]
    );
    if (!run) throw new HttpError(404, 'Run not found');
    const results = all('SELECT * FROM run_results WHERE run_id = ? ORDER BY seq ASC', [run.id]).map((result) => ({
      ...result,
      request: parseJson(result.request, null),
      response: parseJson(result.response, null),
      assertions: parseJson(result.assertions, []),
      logs: parseJson(result.logs, []),
    }));
    const project = { name: run.project_name };
    const collection = { name: run.collection_name };
    const environment = run.environment_name ? { name: run.environment_name } : null;
    const baseName = `api-test-report-${run.id}`;
    const format = String(req.query.format || 'json').toLowerCase();

    if (format === 'junit') {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xml"`);
      return res.send(toJUnit({ run: decorateRun(run), project, collection, results }));
    }
    if (format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.html"`);
      return res.send(
        toReportHtml({ run: decorateRun(run), project, collection, environment, results })
      );
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.json"`);
    return res.send(
      JSON.stringify(
        {
          generated_at: nowIso(),
          run: { ...decorateRun(run), project: project.name, collection: collection.name, environment: environment?.name || null },
          results,
        },
        null,
        2
      )
    );
  })
);

export default router;
