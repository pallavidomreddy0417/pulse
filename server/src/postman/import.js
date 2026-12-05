import { all, get, run, tx } from '../db.js';
import { nowIso, parseJson, toJson, uid } from '../utils.js';
import { parsePostmanCollection } from './parser.js';
import { generateSuite } from './generator.js';
import { parsePostmanEnvironment } from './environment.js';

function insertRequest(collectionId, request) {
  const id = uid('req');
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
      request.url || '',
      toJson(request.urlJson || {}),
      toJson(request.headers || []),
      toJson(request.body || null),
      toJson(request.auth || null),
      toJson(request.scripts || {}),
      toJson(request.meta || {}),
      request.order ?? 0,
    ]
  );
  return id;
}

function insertTest(collectionId, test, requestId, enabled = 1) {
  const id = uid('tst');
  run(
    `INSERT INTO tests (id, collection_id, request_id, name, category, kind, spec, enabled, auto, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      collectionId,
      requestId,
      test.name,
      test.category,
      test.kind,
      toJson(test.spec),
      enabled ? 1 : 0,
      1,
      nowIso(),
    ]
  );
  return id;
}

function insertScenario(collectionId, scenario, requestIdByKey, enabled = 1) {
  const steps = (scenario.steps || [])
    .map((step) => ({
      requestId: requestIdByKey.get(step.requestKey) || step.requestId,
      name: step.name,
      method: step.method,
      url: step.url,
      destructive: Boolean(step.destructive),
    }))
    .filter((step) => step.requestId);
  if (!steps.length) return null;
  const id = uid('scn');
  run(
    `INSERT INTO scenarios (id, collection_id, name, description, source, steps, enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, collectionId, scenario.name, scenario.description || '', scenario.source || 'folder', toJson(steps), enabled ? 1 : 0, nowIso()]
  );
  return id;
}

export function importCollection({ projectId, payload, name, settings = {}, replaceCollectionId = null }) {
  const parsed = parsePostmanCollection(payload, { sourceName: name });
  if (name) parsed.name = name;
  const generated = generateSuite({ requests: parsed.requests, settings });
  const collectionId = replaceCollectionId || uid('col');
  const stamp = nowIso();

  tx(() => {
    if (replaceCollectionId) {
      const existing = get('SELECT id FROM collections WHERE id = ? AND project_id = ?', [replaceCollectionId, projectId]);
      if (!existing) throw new Error('Collection to replace was not found in this project');
      run('DELETE FROM collections WHERE id = ?', [replaceCollectionId]);
    }

    run(
      `INSERT INTO collections (id, project_id, name, description, meta, raw, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        collectionId,
        projectId,
        parsed.name,
        parsed.description,
        '{}',
        toJson(parsed.raw),
        stamp,
        stamp,
      ]
    );

    const requestIdByKey = new Map();
    for (const request of parsed.requests) {
      requestIdByKey.set(request.key, insertRequest(collectionId, request));
    }
    for (const test of generated.tests) {
      const requestId = requestIdByKey.get(test.requestKey);
      if (requestId) insertTest(collectionId, test, requestId, 1);
    }
    for (const scenario of generated.scenarios) {
      insertScenario(collectionId, scenario, requestIdByKey, 1);
    }

    const counts = get(
      `SELECT
         (SELECT COUNT(*) FROM requests WHERE collection_id = ?) AS requests,
         (SELECT COUNT(*) FROM tests WHERE collection_id = ?) AS tests,
         (SELECT COUNT(*) FROM scenarios WHERE collection_id = ?) AS scenarios`,
      [collectionId, collectionId, collectionId]
    );
    run('UPDATE collections SET meta = ? WHERE id = ?', [
      toJson({
        variables: parsed.variables,
        auth: parsed.auth,
        folders: parsed.folders,
        counts,
        imported_at: stamp,
        source: 'postman',
      }),
      collectionId,
    ]);
  });

  return {
    collectionId,
    requestCount: parsed.requests.length,
    testCount: generated.tests.length,
    scenarioCount: generated.scenarios.length,
    folders: parsed.folders,
  };
}

export function importEnvironment({ projectId, payload, name, isDefault = false }) {
  const parsed = parsePostmanEnvironment(payload, { fallbackName: name || 'Imported environment' });
  const environmentName = (name ? String(name).trim() : parsed.name).slice(0, 120) || 'Imported environment';

  const existing = get('SELECT * FROM environments WHERE project_id = ? AND lower(name) = lower(?)', [
    projectId,
    environmentName,
  ]);
  const total = get('SELECT COUNT(*) AS count FROM environments WHERE project_id = ?', [projectId])?.count || 0;
  // The first environment in a project becomes the default automatically.
  const makeDefault = Boolean(isDefault) || total === 0 || Boolean(existing?.is_default);

  if (makeDefault) run('UPDATE environments SET is_default = 0 WHERE project_id = ?', [projectId]);

  let id;
  let createdAt;
  let created = false;

  if (existing) {
    id = existing.id;
    createdAt = existing.created_at;
    run('UPDATE environments SET name = ?, values_json = ?, is_default = ? WHERE id = ?', [
      environmentName,
      toJson(parsed.values),
      makeDefault ? 1 : 0,
      id,
    ]);
  } else {
    id = uid('env');
    createdAt = nowIso();
    created = true;
    run('INSERT INTO environments (id, project_id, name, values_json, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
      id,
      projectId,
      environmentName,
      toJson(parsed.values),
      makeDefault ? 1 : 0,
      createdAt,
    ]);
  }

  return {
    created,
    environment: {
      id,
      project_id: projectId,
      name: environmentName,
      values: parsed.values,
      is_default: makeDefault ? 1 : 0,
      created_at: createdAt,
    },
    stats: parsed.stats,
  };
}

export function regenerateCollectionSuite(collectionId, settings = {}) {
  const collection = get('SELECT * FROM collections WHERE id = ?', [collectionId]);
  if (!collection) throw new Error('Collection not found');
  const rows = all('SELECT * FROM requests WHERE collection_id = ? ORDER BY order_index, rowid', [collectionId]);
  const requests = rows.map((row) => ({
    key: row.id,
    name: row.name,
    folder: row.folder,
    method: row.method,
    url: row.url,
    urlJson: parseJson(row.url_json, {}),
    headers: parseJson(row.headers, []),
    body: parseJson(row.body, null),
    auth: parseJson(row.auth, null),
    scripts: parseJson(row.scripts, {}),
    meta: parseJson(row.meta, {}),
    order: row.order_index,
  }));
  const generated = generateSuite({ requests, settings });

  const previousTests = new Map(
    all('SELECT request_id, name, enabled FROM tests WHERE collection_id = ?', [collectionId]).map((test) => [
      `${test.request_id}::${test.name}`,
      test.enabled,
    ])
  );
  const previousScenarios = new Map(
    all('SELECT name, enabled FROM scenarios WHERE collection_id = ?', [collectionId]).map((scenario) => [
      scenario.name,
      scenario.enabled,
    ])
  );

  let insertedTests = 0;
  let insertedScenarios = 0;
  tx(() => {
    run('DELETE FROM tests WHERE collection_id = ?', [collectionId]);
    run('DELETE FROM scenarios WHERE collection_id = ?', [collectionId]);
    for (const test of generated.tests) {
      const requestId = test.requestKey;
      if (!requestId) continue;
      const key = `${requestId}::${test.name}`;
      insertTest(collectionId, test, requestId, previousTests.has(key) ? previousTests.get(key) : 1);
      insertedTests += 1;
    }
    const requestIdByKey = new Map(rows.map((row) => [row.id, row.id]));
    for (const scenario of generated.scenarios) {
      const enabled = previousScenarios.has(scenario.name) ? previousScenarios.get(scenario.name) : 1;
      if (insertScenario(collectionId, scenario, requestIdByKey, enabled)) insertedScenarios += 1;
    }
    const meta = parseJson(collection.meta, {});
    meta.counts = { requests: rows.length, tests: insertedTests, scenarios: insertedScenarios };
    meta.regenerated_at = nowIso();
    run('UPDATE collections SET meta = ?, updated_at = ? WHERE id = ?', [toJson(meta), nowIso(), collectionId]);
  });

  return { testCount: insertedTests, scenarioCount: insertedScenarios, requestCount: rows.length };
}
