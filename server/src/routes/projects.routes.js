import { Router } from 'express';
import { config } from '../config.js';
import { all, get, run, tx } from '../db.js';
import { authRequired } from '../auth.js';
import { importCollection, importEnvironment } from '../postman/import.js';
import { parsePostmanEnvironment } from '../postman/environment.js';
import { normalizeManualCollection } from '../postman/manual.js';
import { generateSuite } from '../postman/generator.js';
import { demoCollection } from '../seed/demo-collection.js';
import {
  asyncHandler,
  HttpError,
  nowIso,
  optionalString,
  parseJson,
  projectSettings,
  requireString,
  toInt,
  toJson,
  uid,
} from '../utils.js';

const router = Router();
router.use(authRequired);

export function decorateRun(row) {
  if (!row) return null;
  return {
    ...row,
    summary: parseJson(row.summary, {}),
    options: parseJson(row.options, {}),
  };
}

function projectOr404(id) {
  const project = get('SELECT * FROM projects WHERE id = ?', [id]);
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

function collectionCards(projectId) {
  const collections = all('SELECT * FROM collections WHERE project_id = ? ORDER BY created_at DESC', [projectId]);
  return collections.map((collection) => {
    const counts = get(
      `SELECT
         (SELECT COUNT(*) FROM requests WHERE collection_id = ?) AS requests,
         (SELECT COUNT(*) FROM tests WHERE collection_id = ?) AS tests,
         (SELECT COUNT(*) FROM tests WHERE collection_id = ? AND enabled = 1) AS enabled_tests,
         (SELECT COUNT(*) FROM scenarios WHERE collection_id = ?) AS scenarios
      `,
      [collection.id, collection.id, collection.id, collection.id]
    );
    const lastRun = get('SELECT id, status, summary, created_at FROM runs WHERE collection_id = ? ORDER BY created_at DESC LIMIT 1', [
      collection.id,
    ]);
    return {
      id: collection.id,
      name: collection.name,
      description: collection.description,
      created_at: collection.created_at,
      updated_at: collection.updated_at,
      request_count: counts.requests,
      test_count: counts.tests,
      enabled_test_count: counts.enabled_tests,
      scenario_count: counts.scenarios,
      last_run: lastRun ? { ...lastRun, summary: parseJson(lastRun.summary, {}) } : null,
    };
  });
}

function projectStats(projectId) {
  const recent = all(
    "SELECT id, mode, status, summary, created_at, finished_at FROM runs WHERE project_id = ? AND status != 'deleted' ORDER BY created_at DESC LIMIT 25",
    [projectId]
  ).map((row) => ({ ...row, summary: parseJson(row.summary, {}) }));
  const completed = recent.filter((row) => row.summary && row.summary.completed > 0);
  const passed = completed.reduce((sum, row) => sum + (row.summary.passed || 0), 0);
  const failed = completed.reduce((sum, row) => sum + (row.summary.failed || 0), 0);
  const executed = passed + failed;
  const trend = [...completed]
    .slice(0, 20)
    .reverse()
    .map((row) => ({
      id: row.id,
      at: row.finished_at || row.created_at,
      passRate: row.summary.passRate || 0,
      total: row.summary.completed || 0,
      passed: row.summary.passed || 0,
      failed: row.summary.failed || 0,
    }));
  const testCount = get('SELECT COUNT(*) AS n FROM tests WHERE collection_id IN (SELECT id FROM collections WHERE project_id = ?)', [
    projectId,
  ]);
  return {
    totalRuns: recent.length,
    passRate: executed ? Math.round((passed / executed) * 1000) / 10 : null,
    passed,
    failed,
    executed,
    testCount: testCount?.n || 0,
    lastRunAt: recent[0]?.finished_at || recent[0]?.created_at || null,
    trend,
  };
}

router.get('/', (req, res) => {
  const projects = all('SELECT * FROM projects ORDER BY created_at DESC').map((project) => {
    const collections = collectionCards(project.id);
    const lastRun = get(
      'SELECT id, status, summary, created_at FROM runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1',
      [project.id]
    );
    const stats = projectStats(project.id);
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      created_at: project.created_at,
      collection_count: collections.length,
      test_count: collections.reduce((sum, collection) => sum + collection.test_count, 0),
      scenario_count: collections.reduce((sum, collection) => sum + collection.scenario_count, 0),
      pass_rate: stats.passRate,
      last_run: lastRun ? { ...lastRun, summary: parseJson(lastRun.summary, {}) } : null,
    };
  });
  res.json({ projects });
});

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const name = requireString(req.body?.name, 'Project name', { max: 160 });
    const description = optionalString(req.body?.description, 'Description', { max: 2000 });
    const id = uid('prj');
    run('INSERT INTO projects (id, name, description, owner_id, settings, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      name,
      description,
      req.user.id,
      '{}',
      nowIso(),
    ]);
    res.status(201).json({ project: { id, name, description, created_at: nowIso(), settings: {} } });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const collections = collectionCards(project.id);
    const environments = all('SELECT * FROM environments WHERE project_id = ? ORDER BY created_at ASC', [project.id]).map(
      (environment) => ({ ...environment, values: parseJson(environment.values_json, []) })
    );
    const runs = all(
      `SELECT r.*, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.project_id = ?
       ORDER BY r.created_at DESC LIMIT 12`,
      [project.id]
    ).map(decorateRun);
    res.json({
      project: { ...project, settings: projectSettings(project) },
      collections,
      environments,
      runs,
      stats: projectStats(project.id),
    });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const updates = [];
    const params = [];
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Project name', { max: 160 }));
    }
    if (req.body?.description !== undefined) {
      updates.push('description = ?');
      params.push(optionalString(req.body.description, 'Description', { max: 2000 }));
    }
    if (req.body?.settings !== undefined) {
      const current = projectSettings(project);
      const next = { ...current };
      const incoming = req.body.settings || {};
      if (incoming.slaMs !== undefined) {
        const sla = toInt(incoming.slaMs, current.slaMs);
        next.slaMs = Math.min(Math.max(sla, 100), 120000);
      }
      for (const key of [
        'autoNegative',
        'negativeMissingField',
        'negativeInvalidJson',
        'negativeNoAuth',
        'duplicateAsPass',
      ]) {
        if (incoming[key] !== undefined) next[key] = Boolean(incoming[key]);
      }
      updates.push('settings = ?');
      params.push(toJson(next));
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    params.push(project.id);
    run(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ project: { ...projectOr404(project.id), settings: projectSettings(projectOr404(project.id)) } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    run('DELETE FROM projects WHERE id = ?', [project.id]);
    res.json({ ok: true });
  })
);

router.post(
  '/:id/import',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const payload = req.body?.collection ?? req.body?.content;
    if (!payload) throw new HttpError(400, 'Upload or paste a Postman collection JSON first');

    // Environments can travel with the collection so one upload sets up both.
    const environmentInputs = [];
    if (req.body?.environment !== undefined) environmentInputs.push(req.body.environment);
    if (req.body?.environmentJson !== undefined) environmentInputs.push(req.body.environmentJson);
    if (Array.isArray(req.body?.environments)) environmentInputs.push(...req.body.environments);
    const parsedEnvironments = environmentInputs.map((input, index) => {
      try {
        return parsePostmanEnvironment(input, {
          fallbackName: environmentInputs.length > 1 ? `Imported environment ${index + 1}` : 'Imported environment',
        });
      } catch (error) {
        throw new HttpError(400, `Environment import failed: ${error.message}`);
      }
    });

    let result;
    try {
      result = importCollection({
        projectId: project.id,
        payload,
        name: typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 200) : '',
        settings: projectSettings(project),
        replaceCollectionId: req.body?.replaceCollectionId || null,
      });
    } catch (error) {
      throw new HttpError(400, error.message);
    }

    const environments = parsedEnvironments.map(
      (environment, index) =>
        importEnvironment({
          projectId: project.id,
          payload: environment,
          isDefault: Boolean(req.body?.environmentIsDefault) && index === 0,
        }).environment
    );

    res.status(201).json({ ...result, environments, collections: collectionCards(project.id) });
  })
);

router.post(
  '/:id/import/manual',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);

    let parsed;
    try {
      parsed = normalizeManualCollection({
        name: req.body?.name,
        description: req.body?.description,
        requests: req.body?.requests,
      });
    } catch (error) {
      throw new HttpError(400, error.message);
    }

    const generated = generateSuite({ requests: parsed.requests, settings: projectSettings(project) });
    const environmentInput = req.body?.environment;
    let existingEnvironment = null;
    let newEnvironmentPayload = null;

    if (environmentInput && environmentInput.mode === 'existing') {
      existingEnvironment = get('SELECT * FROM environments WHERE id = ? AND project_id = ?', [
        environmentInput.id,
        project.id,
      ]);
      if (!existingEnvironment) throw new HttpError(404, 'Environment not found in this project');
    } else if (environmentInput && environmentInput.mode !== 'none') {
      try {
        newEnvironmentPayload = parsePostmanEnvironment({
          name: environmentInput.name || 'Manual environment',
          values: Array.isArray(environmentInput.values) ? environmentInput.values : [],
        });
      } catch (error) {
        throw new HttpError(400, `Environment is invalid: ${error.message}`);
      }
    }

    const collectionId = uid('col');
    const stamp = nowIso();
    tx(() => {
      run(
        `INSERT INTO collections (id, project_id, name, description, meta, raw, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [collectionId, project.id, parsed.name, parsed.description, '{}', toJson(parsed.raw), stamp, stamp]
      );

      const requestIdByKey = new Map();
      for (const request of parsed.requests) {
        const id = uid('req');
        requestIdByKey.set(request.key, id);
        run(
          `INSERT INTO requests
             (id, collection_id, name, folder, method, url, url_json, headers, body, auth, scripts, meta, order_index)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            collectionId,
            request.name,
            request.folder || '',
            request.method,
            request.url,
            toJson(request.urlJson || {}),
            toJson(request.headers || []),
            toJson(request.body || null),
            toJson(request.auth || null),
            toJson(request.scripts || {}),
            toJson(request.meta || {}),
            request.order ?? 0,
          ]
        );
      }
      for (const test of generated.tests) {
        const requestId = requestIdByKey.get(test.requestKey);
        if (!requestId) continue;
        run(
          `INSERT INTO tests (id, collection_id, request_id, name, category, kind, spec, enabled, auto, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
          [uid('tst'), collectionId, requestId, test.name, test.category, test.kind, toJson(test.spec), nowIso()]
        );
      }
      for (const scenario of generated.scenarios) {
        const steps = (scenario.steps || [])
          .map((step) => ({
            requestId: requestIdByKey.get(step.requestKey) || step.requestId,
            name: step.name,
            method: step.method,
            url: step.url,
            destructive: Boolean(step.destructive),
          }))
          .filter((step) => step.requestId);
        if (!steps.length) continue;
        run(
          `INSERT INTO scenarios (id, collection_id, name, description, source, steps, enabled, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            uid('scn'),
            collectionId,
            scenario.name,
            scenario.description || '',
            scenario.source || 'full',
            toJson(steps),
            nowIso(),
          ]
        );
      }

      run('UPDATE collections SET meta = ? WHERE id = ?', [
        toJson({
          variables: parsed.variables,
          auth: parsed.auth,
          folders: parsed.folders,
          counts: {
            requests: parsed.requests.length,
            tests: generated.tests.length,
            scenarios: generated.scenarios.length,
          },
          imported_at: stamp,
          source: 'manual',
        }),
        collectionId,
      ]);
    });

    const environments = [];
    if (existingEnvironment) {
      environments.push({ ...existingEnvironment, values: parseJson(existingEnvironment.values_json, []) });
    } else if (newEnvironmentPayload) {
      environments.push(
        importEnvironment({ projectId: project.id, payload: newEnvironmentPayload, isDefault: Boolean(environmentInput.isDefault) })
          .environment
      );
    }

    res.status(201).json({
      collectionId,
      requestCount: parsed.requests.length,
      testCount: generated.tests.length,
      scenarioCount: generated.scenarios.length,
      source: 'manual',
      environments,
      collections: collectionCards(project.id),
    });
  })
);

router.post(
  '/:id/environments/import',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const payload = req.body?.environment ?? req.body?.content ?? req.body?.environmentJson;
    if (!payload) throw new HttpError(400, 'Upload or paste a Postman environment JSON first');
    const name = optionalString(req.body?.name, 'Environment name', { max: 120 }).trim() || undefined;
    let result;
    try {
      result = importEnvironment({
        projectId: project.id,
        payload,
        name,
        isDefault: Boolean(req.body?.is_default),
      });
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    res.status(result.created ? 201 : 200).json(result);
  })
);

router.post(
  '/:id/environments',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const name = requireString(req.body?.name, 'Environment name', { max: 120 });
    const values = normalizeEnvironmentValues(req.body?.values);
    const id = uid('env');
    if (req.body?.is_default) run('UPDATE environments SET is_default = 0 WHERE project_id = ?', [project.id]);
    run('INSERT INTO environments (id, project_id, name, values_json, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      project.id,
      name,
      toJson(values),
      req.body?.is_default ? 1 : 0,
      nowIso(),
    ]);
    res.status(201).json({ environment: { id, project_id: project.id, name, values, is_default: req.body?.is_default ? 1 : 0 } });
  })
);

router.patch(
  '/:id/environments/:environmentId',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const environment = get('SELECT * FROM environments WHERE id = ? AND project_id = ?', [
      req.params.environmentId,
      project.id,
    ]);
    if (!environment) throw new HttpError(404, 'Environment not found');
    const updates = [];
    const params = [];
    if (req.body?.name !== undefined) {
      updates.push('name = ?');
      params.push(requireString(req.body.name, 'Environment name', { max: 120 }));
    }
    if (req.body?.values !== undefined) {
      updates.push('values_json = ?');
      params.push(toJson(normalizeEnvironmentValues(req.body.values)));
    }
    if (req.body?.is_default !== undefined) {
      if (req.body.is_default) {
        run('UPDATE environments SET is_default = 0 WHERE project_id = ?', [project.id]);
        updates.push('is_default = ?');
        params.push(1);
      } else {
        updates.push('is_default = ?');
        params.push(0);
      }
    }
    if (!updates.length) throw new HttpError(400, 'Nothing to update');
    params.push(environment.id);
    run(`UPDATE environments SET ${updates.join(', ')} WHERE id = ?`, params);
    const updated = get('SELECT * FROM environments WHERE id = ?', [environment.id]);
    res.json({ environment: { ...updated, values: parseJson(updated.values_json, []) } });
  })
);

router.delete(
  '/:id/environments/:environmentId',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    run('DELETE FROM environments WHERE id = ? AND project_id = ?', [req.params.environmentId, project.id]);
    res.json({ ok: true });
  })
);

router.get(
  '/:id/runs',
  asyncHandler(async (req, res) => {
    const project = projectOr404(req.params.id);
    const limit = Math.min(Math.max(toInt(req.query.limit, 30), 1), 200);
    const runs = all(
      `SELECT r.*, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
       FROM runs r
       LEFT JOIN collections c ON c.id = r.collection_id
       LEFT JOIN scenarios s ON s.id = r.scenario_id
       LEFT JOIN environments e ON e.id = r.environment_id
       WHERE r.project_id = ?
       ORDER BY r.created_at DESC LIMIT ?`,
      [project.id, limit]
    ).map(decorateRun);
    res.json({ runs });
  })
);

router.post(
  '/demo/load',
  asyncHandler(async (req, res) => {
    const base = `http://127.0.0.1:${config.port}`;
    const projectId = uid('prj');
    run('INSERT INTO projects (id, name, description, owner_id, settings, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      projectId,
      'Demo API Project',
      'A ready-to-run sample with auth chaining, scenarios and negative tests.',
      req.user.id,
      toJson({ slaMs: 5000, autoNegative: true }),
      nowIso(),
    ]);

    const environmentId = uid('env');
    run('INSERT INTO environments (id, project_id, name, values_json, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      environmentId,
      projectId,
      'Demo',
      toJson([{ key: 'baseUrl', value: base, enabled: true, secret: false }]),
      1,
      nowIso(),
    ]);

    const payload = JSON.parse(JSON.stringify(demoCollection));
    payload.variable = [{ key: 'baseUrl', value: base }];
    const result = importCollection({
      projectId,
      payload,
      settings: projectSettings({ settings: '{}' }),
    });

    res.status(201).json({ projectId, environmentId, ...result });
  })
);

export default router;

function normalizeEnvironmentValues(values) {
  if (!Array.isArray(values)) return [];
  return values
    .filter((entry) => entry && String(entry.key || '').trim())
    .slice(0, 500)
    .map((entry) => ({
      key: String(entry.key).trim().slice(0, 200),
      value: entry.value === undefined || entry.value === null ? '' : String(entry.value).slice(0, 20000),
      secret: Boolean(entry.secret),
      enabled: entry.enabled === undefined ? true : Boolean(entry.enabled),
    }));
}
