/**
 * Test/scenario execution engine.
 * Runs are executed in-process after the API responds with 202 and progress is
 * persisted after every result so the UI can poll for live updates.
 */
import { all, get, run as dbRun } from '../db.js';
import { config } from '../config.js';
import {
  parseJson,
  projectSettings,
  redactHeaders,
  redactBody,
  truncate,
  uid,
  nowIso,
  toJson,
} from '../utils.js';
import { prepareRequest, sendRequest } from './http.js';
import { runPostmanScript } from './pm-shim.js';

const cancelledRuns = new Set();
const STORED_BODY_LIMIT = 200_000;
const STORED_LOG_LIMIT = 20_000;

export function cancelRun(runId) {
  cancelledRuns.add(runId);
}

function isCancelled(runId) {
  return cancelledRuns.has(runId);
}

function rowToRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    method: row.method,
    url: row.url,
    urlJson: parseJson(row.url_json, {}),
    headers: parseJson(row.headers, []),
    body: parseJson(row.body, null),
    auth: parseJson(row.auth, null),
    scripts: parseJson(row.scripts, {}),
    meta: parseJson(row.meta, {}),
  };
}

function envValuesToObject(envRow) {
  if (!envRow) return {};
  const list = parseJson(envRow.values_json, []);
  const out = {};
  for (const entry of list) {
    if (!entry || !entry.key || entry.disabled === true || entry.enabled === false) continue;
    out[entry.key] = entry.value ?? '';
  }
  return out;
}

function getByPath(value, path) {
  if (!path) return value;
  const parts = String(path).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cursor = value;
  for (const part of parts) {
    if (cursor === null || cursor === undefined) return undefined;
    cursor = cursor[part];
  }
  return cursor;
}

function normalizeKey(key) {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findValueByKey(value, key, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return undefined;
  const target = normalizeKey(key);
  for (const [entryKey, entryValue] of Object.entries(value)) {
    if (normalizeKey(entryKey) === target && (entryValue === null || typeof entryValue !== 'object')) {
      return entryValue;
    }
  }
  for (const entryValue of Object.values(value)) {
    if (entryValue && typeof entryValue === 'object') {
      const found = findValueByKey(entryValue, key, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function stringifyVariable(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function extractVariables(request, response, scriptUpdates, resolvedHeaders) {
  const meta = request.meta || {};
  const extracted = {};
  let json;
  try {
    json = JSON.parse(response.body);
  } catch {
    json = undefined;
  }
  for (const produced of meta.produces || []) {
    let value;
    if (produced.from === 'json') value = getByPath(json, produced.path);
    else if (produced.from === 'text') value = produced.path === '__status__' ? response.status : response.body;
    else if (produced.from === 'header') {
      const key = Object.keys(response.headers || {}).find(
        (entry) => entry.toLowerCase() === String(produced.header || '').toLowerCase()
      );
      value = key ? response.headers[key] : undefined;
    } else if (produced.from === 'literal') value = produced.value;
    if (value !== undefined) extracted[produced.name] = stringifyVariable(value);
  }
  if (json !== undefined) {
    for (const variable of meta.consumes || []) {
      if (variable in extracted) continue;
      const found = findValueByKey(json, variable);
      if (found !== undefined) extracted[variable] = stringifyVariable(found);
    }
  }
  return { extracted, updates: scriptUpdates || {} };
}

function buildSnapshot(spec) {
  return {
    method: spec.method,
    url: spec.url,
    headers: redactHeaders(spec.headers),
    body: redactBody(spec.body),
  };
}

const DUPLICATE_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const DUPLICATE_STATUSES = new Set([400, 409, 422]);
const DUPLICATE_PATTERN =
  /already\s+(?:exist\w*|been\s+(?:created|registered|added|taken|used)|registered|present|taken|in\s+use)|duplicate\s+(?:entry|record|value|key|resource|request)|unique\s+constraint|resource\s+already/i;

/**
 * A create/update that is rejected because the resource already exists is a
 * valid positive outcome: the state the test wanted is already in place. This
 * happens naturally when a suite is re-run against a stateful API or when a
 * scenario replays a request that its standalone test already performed.
 */
export function isDuplicateConflict(status, response, method) {
  if (!DUPLICATE_METHODS.has(String(method || '').toUpperCase())) return false;
  if (!DUPLICATE_STATUSES.has(Number(status))) return false;
  const body = typeof response?.body === 'string' ? response.body : JSON.stringify(response?.body ?? '');
  return Boolean(body) && DUPLICATE_PATTERN.test(body);
}

export function statusAssertion(status, spec, response, method) {
  if (spec.expect4xx || spec.expectedStatusRange === '4xx') {
    return {
      name: 'Status code is 4xx',
      passed: status >= 400 && status < 500,
      expected: '4xx',
      actual: status,
    };
  }
  const expected = Array.isArray(spec.expectedStatus) ? spec.expectedStatus.filter(Boolean) : [];
  if (expected.length) {
    // An explicit expectation from the collection script always wins.
    return {
      name: `Status code is ${expected.join(' or ')}`,
      passed: expected.includes(status),
      expected,
      actual: status,
    };
  }
  if (spec.duplicateAsPass !== false && isDuplicateConflict(status, response, method)) {
    return {
      name: 'Status code is 2xx or duplicate conflict',
      passed: true,
      expected: '2xx or 400/409/422 duplicate',
      actual: status,
      note: 'The response reports that the resource already exists; treated as an expected duplicate.',
    };
  }
  return {
    name: 'Status code is 2xx',
    passed: status >= 200 && status < 300,
    expected: '2xx',
    actual: status,
  };
}

function jsonAssertions(spec, response) {
  const assertions = [];
  if (!spec.expectJson) return assertions;
  if (response.status === 204 || !response.body) return assertions;

  const contentType = Object.entries(response.headers || {}).find(([key]) => key.toLowerCase() === 'content-type');
  if (contentType) {
    assertions.push({
      name: 'Content-Type is JSON',
      passed: /json/i.test(contentType[1]),
      soft: true,
      actual: contentType[1],
    });
  }

  let parsed;
  try {
    parsed = JSON.parse(response.body);
    assertions.push({ name: 'Response body is valid JSON', passed: true });
  } catch {
    assertions.push({ name: 'Response body is valid JSON', passed: false, error: 'Response body could not be parsed as JSON' });
    return assertions;
  }

  for (const field of spec.requiredFields || []) {
    let value;
    if (String(field).includes('.')) value = getByPath(parsed, field);
    else value = parsed && typeof parsed === 'object' ? parsed[field] : undefined;
    assertions.push({
      name: `Response contains field "${field}"`,
      passed: value !== undefined,
      actual: value === undefined ? 'missing' : typeof value === 'object' ? Array.isArray(value) ? 'array' : 'object' : value,
    });
  }
  return assertions;
}

function resultStatus(assertions) {
  const hardFailure = assertions.some((assertion) => !assertion.passed && !assertion.soft);
  return hardFailure ? 'failed' : 'passed';
}

function specFromMeta(requestRow, settings) {
  const request = rowToRequest(requestRow);
  const meta = request.meta || {};
  return {
    expectedStatus: meta.expectedStatus || [],
    maxResponseTimeMs: settings.slaMs,
    expectJson: Boolean(meta.expectJson),
    requiredFields: meta.requiredFields || [],
    script: request.scripts?.test || '',
    expect4xx: false,
    duplicateAsPass: settings.duplicateAsPass !== false,
    override: null,
  };
}

function mergeResultVariables(variables, result) {
  if (!result) return;
  for (const bucket of ['collection', 'environment', 'local']) {
    for (const [key, value] of Object.entries(result.updates?.[bucket] || {})) {
      if (value === undefined) delete variables[key];
      else variables[key] = value;
    }
  }
  for (const [key, value] of Object.entries(result.extracted || {})) {
    variables[key] = value;
  }
}

/**
 * Independent test cases still need auth tokens and ids produced by earlier
 * requests. Before running a test we execute (once per run) the producer
 * requests for any variable the test needs but does not have.
 */
async function resolveSetup({
  requestRow,
  variables,
  collectionVariables,
  timeoutMs,
  settings,
  byId,
  byVar,
  completed,
  failures,
  logs,
  visiting,
  depth = 0,
}) {
  if (!requestRow || depth > 6) return;
  const meta = parseJson(requestRow.meta, {});
  for (const variable of meta.consumes || []) {
    const current = variables[variable];
    if (current !== undefined && current !== null && String(current) !== '') continue;
    if (visiting.has(variable)) continue;
    const producerId = byVar.get(variable);
    if (!producerId) continue;
    const producer = byId.get(producerId);
    if (!producer || producer.id === requestRow.id) continue;
    visiting.add(variable);
    if (!completed.has(producer.id)) {
      await resolveSetup({
        requestRow: producer,
        variables,
        collectionVariables,
        timeoutMs,
        settings,
        byId,
        byVar,
        completed,
        failures,
        logs,
        visiting,
        depth: depth + 1,
      });
      if (!completed.has(producer.id)) {
        const result = await executeCase({
          name: `Setup · ${producer.name}`,
          category: 'setup',
          spec: specFromMeta(producer, settings),
          requestRow: producer,
          variables,
          collectionVariables,
          timeoutMs,
          requestId: producer.id,
        });
        completed.add(producer.id);
        mergeResultVariables(variables, result);
        if (result.status === 'failed') {
          const failed = (result.assertions || []).find((assertion) => !assertion.passed && !assertion.soft);
          failures.push({ name: producer.name, error: failed?.error || failed?.name || 'Setup request failed' });
        } else {
          logs.push(`Setup · ${producer.name} → HTTP ${result.response?.status}`);
        }
      }
    }
    visiting.delete(variable);
  }
}

async function executeCase({ name, category, spec, requestRow, variables, collectionVariables, timeoutMs, testId, scenarioId, requestId }) {
  const startedAt = Date.now();
  const request = rowToRequest(requestRow);
  const assertions = [];
  let logs = [];
  let updates = {};
  let extracted = {};
  let requestSnapshot = null;
  let responseSnapshot = null;

  let prepared;
  try {
    prepared = prepareRequest(request, variables, spec.override || {});
  } catch (error) {
    const result = {
      id: uid('res'),
      seq: 0,
      test_id: testId || null,
      request_id: requestId || requestRow?.id || null,
      scenario_id: scenarioId || null,
      name,
      category,
      status: 'failed',
      duration_ms: 0,
      request: null,
      response: null,
      assertions: [{ name: 'Request prepared', passed: false, error: error.message }],
      error: error.message,
      logs: [],
      created_at: nowIso(),
      extracted: {},
    };
    return result;
  }

  requestSnapshot = { ...buildSnapshot(prepared), unresolved: prepared.unresolved };
  if (prepared.unresolved.length) {
    assertions.push({
      name: 'All variables resolved',
      passed: false,
      error: `Unresolved variables: ${prepared.unresolved.join(', ')}`,
    });
  }

  let response;
  try {
    response = await sendRequest(prepared, { timeoutMs });
  } catch (error) {
    assertions.push({ name: 'Request completed', passed: false, error: error.message });
    return {
      id: uid('res'),
      seq: 0,
      test_id: testId || null,
      request_id: requestId || requestRow?.id || null,
      scenario_id: scenarioId || null,
      name,
      category,
      status: 'failed',
      duration_ms: error.durationMs || Date.now() - startedAt,
      request: requestSnapshot,
      response: null,
      assertions,
      error: error.message,
      logs: [],
      created_at: nowIso(),
      extracted: {},
    };
  }

  const storedBody = truncate(response.body, STORED_BODY_LIMIT);
  responseSnapshot = {
    status: response.status,
    statusText: response.statusText,
    headers: redactHeaders(response.headers),
    body: redactBody(storedBody.text),
    size: response.size,
    durationMs: response.durationMs,
    url: response.url,
    bodyTruncated: storedBody.truncated,
  };

  assertions.push(statusAssertion(response.status, spec, response, prepared.method));

  if (Number(spec.maxResponseTimeMs) > 0) {
    assertions.push({
      name: `Response time under ${spec.maxResponseTimeMs} ms`,
      passed: response.durationMs <= Number(spec.maxResponseTimeMs),
      soft: Boolean(spec.softLatency),
      actual: `${response.durationMs} ms`,
    });
  }

  assertions.push(...jsonAssertions(spec, response));

  if (spec.script) {
    const scriptResult = runPostmanScript(spec.script, {
      response,
      request: {
        name: request?.name || name,
        method: prepared.method,
        url: prepared.url,
        headers: prepared.headers,
        body: typeof prepared.body === 'string' ? prepared.body : '',
      },
      variables,
      collectionVariables,
    });
    assertions.push(...scriptResult.assertions);
    logs = scriptResult.logs;
    updates = scriptResult.updates;
    extracted = extractVariables(request, response, scriptResult.updates).extracted;
  } else {
    extracted = extractVariables(request, response, {}, prepared.headers).extracted;
  }

  return {
    id: uid('res'),
    seq: 0,
    test_id: testId || null,
    request_id: requestId || requestRow?.id || null,
    scenario_id: scenarioId || null,
    name,
    category,
    status: resultStatus(assertions),
    duration_ms: Math.round(response.durationMs ?? Date.now() - startedAt),
    request: requestSnapshot,
    response: responseSnapshot,
    assertions,
    error: null,
    logs: logs.slice(0, 100),
    created_at: nowIso(),
    extracted,
    updates,
  };
}

function computeSummary(results, startedAt, plannedTotal) {
  const summary = {
    total: Math.max(plannedTotal || 0, results.length),
    completed: results.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    passRate: 0,
    assertions: { total: 0, passed: 0, failed: 0 },
    byCategory: {},
    durationMs: Date.now() - startedAt,
  };
  for (const result of results) {
    summary[result.status] = (summary[result.status] || 0) + 1;
    const category = result.category || 'test';
    if (!summary.byCategory[category]) summary.byCategory[category] = { total: 0, passed: 0, failed: 0 };
    summary.byCategory[category].total += 1;
    if (result.status === 'passed') summary.byCategory[category].passed += 1;
    if (result.status === 'failed') summary.byCategory[category].failed += 1;
    for (const assertion of result.assertions || []) {
      summary.assertions.total += 1;
      if (assertion.passed) summary.assertions.passed += 1;
      else if (!assertion.soft) summary.assertions.failed += 1;
    }
  }
  const executed = summary.passed + summary.failed;
  summary.passRate = executed ? Math.round((summary.passed / executed) * 1000) / 10 : 0;
  return summary;
}

function persistResult(runId, result, seq) {
  const record = { ...result, seq };
  dbRun(
    `INSERT INTO run_results
       (id, run_id, seq, test_id, request_id, scenario_id, name, category, status, duration_ms, request, response, assertions, error, logs, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      runId,
      seq,
      record.test_id || null,
      record.request_id || null,
      record.scenario_id || null,
      String(record.name || 'Test').slice(0, 300),
      record.category || 'test',
      record.status,
      Math.round(record.duration_ms || 0),
      toJson(record.request),
      toJson(record.response),
      toJson(record.assertions || []),
      record.error || null,
      toJson((record.logs || []).map((line) => String(line).slice(0, 2000))),
      record.created_at || nowIso(),
    ]
  );
  return record;
}

function updateRunRow(runId, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE runs SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`;
  try {
    dbRun(sql, [...keys.map((key) => fields[key]), runId]);
  } catch {
    /* run may have been deleted while executing */
  }
}

function insertSkipped({ runId, seq, name, category, testId, requestId, scenarioId, reason }) {
  return persistResult(runId, {
    id: uid('res'),
    test_id: testId || null,
    request_id: requestId || null,
    scenario_id: scenarioId || null,
    name,
    category,
    status: 'skipped',
    duration_ms: 0,
    request: null,
    response: null,
    assertions: [{ name: 'Skipped', passed: false, soft: true, error: reason }],
    error: reason,
    logs: [],
    created_at: nowIso(),
  }, seq);
}

export async function startRun(runId) {
  const run = get('SELECT * FROM runs WHERE id = ?', [runId]);
  if (!run) return;
  if (isCancelled(runId)) {
    updateRunRow(runId, { status: 'cancelled', finished_at: nowIso() });
    cancelledRuns.delete(runId);
    return;
  }
  const project = get('SELECT * FROM projects WHERE id = ?', [run.project_id]);
  const collection = run.collection_id ? get('SELECT * FROM collections WHERE id = ?', [run.collection_id]) : null;
  if (!project || !collection) {
    updateRunRow(runId, {
      status: 'error',
      error: 'Collection or project no longer exists',
      finished_at: nowIso(),
    });
    return;
  }

  const settings = projectSettings(project);
  const collectionMeta = parseJson(collection.meta, {});
  const collectionVariables = { ...(collectionMeta.variables || {}) };
  const environment = run.environment_id ? get('SELECT * FROM environments WHERE id = ?', [run.environment_id]) : null;
  const environmentVariables = envValuesToObject(environment);
  const baseVariables = { ...collectionVariables, ...environmentVariables };
  const options = parseJson(run.options, {});
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : config.requestTimeoutMs;
  const stopOnFailure = Boolean(options.stopOnFailure);
  const sequence = [];
  const results = [];
  const startedAt = Date.now();

  try {
    updateRunRow(runId, { status: 'running', started_at: nowIso(), error: null });

    const scenarioSteps = [];
    if (run.mode === 'scenario' || run.mode === 'suite') {
      const scenarios =
        run.mode === 'scenario' && run.scenario_id
          ? all('SELECT * FROM scenarios WHERE id = ?', [run.scenario_id])
          : all('SELECT * FROM scenarios WHERE collection_id = ? AND enabled = 1 ORDER BY created_at', [collection.id]);
      for (const scenario of scenarios) {
        const steps = parseJson(scenario.steps, []);
        for (const step of steps) scenarioSteps.push({ ...step, scenarioId: scenario.id, scenarioName: scenario.name });
      }
    }

    const testFilter = Array.isArray(options.testIds) && options.testIds.length ? new Set(options.testIds) : null;
    const tests =
      run.mode === 'scenario'
        ? []
        : all('SELECT * FROM tests WHERE collection_id = ? AND enabled = 1 ORDER BY rowid', [collection.id]).filter(
            (test) => !testFilter || testFilter.has(test.id)
          );

    const plannedTotal = tests.length + (run.mode === 'scenario' || run.mode === 'suite' ? scenarioSteps.length : 0);
    let seq = 0;
    const commit = (result) => {
      seq += 1;
      const stored = persistResult(runId, result, seq);
      results.push(stored);
      return stored;
    };
    const saveSummary = () => updateRunRow(runId, { summary: toJson(computeSummary(results, startedAt, plannedTotal)) });
    saveSummary();

    // 1. Independent test cases (with run-scoped dependency bootstrapping).
    const requestRows = all('SELECT * FROM requests WHERE collection_id = ? ORDER BY order_index, rowid', [collection.id]);
    const requestById = new Map(requestRows.map((row) => [row.id, row]));
    const producerByVar = new Map();
    for (const row of requestRows) {
      const meta = parseJson(row.meta, {});
      if (meta.destructive) continue;
      for (const produced of meta.produces || []) {
        if (!producerByVar.has(produced.name)) producerByVar.set(produced.name, row.id);
      }
    }
    const runVariables = { ...baseVariables };
    const setupCompleted = new Set();

    for (const test of tests) {
      if (isCancelled(runId)) break;
      const requestRow = requestById.get(test.request_id);
      if (!requestRow) {
        commit({
          id: uid('res'),
          test_id: test.id,
          name: test.name,
          category: test.category,
          status: 'skipped',
          duration_ms: 0,
          request: null,
          response: null,
          assertions: [{ name: 'Request found', passed: false, soft: true, error: 'Request was removed from the collection' }],
          error: 'Request not found',
          logs: [],
          created_at: nowIso(),
        });
        saveSummary();
        continue;
      }

      const setupFailures = [];
      const setupLogs = [];
      await resolveSetup({
        requestRow,
        variables: runVariables,
        collectionVariables,
        timeoutMs,
        settings,
        byId: requestById,
        byVar: producerByVar,
        completed: setupCompleted,
        failures: setupFailures,
        logs: setupLogs,
        visiting: new Set(),
      });

      const spec = parseJson(test.spec, {});
      if (spec.duplicateAsPass === undefined) spec.duplicateAsPass = settings.duplicateAsPass !== false;
      const result = await executeCase({
        name: test.name,
        category: test.category,
        spec,
        requestRow,
        variables: runVariables,
        collectionVariables,
        timeoutMs,
        testId: test.id,
        requestId: test.request_id,
      });
      if (setupLogs.length) result.logs = [...setupLogs, ...(result.logs || [])];
      if (setupFailures.length) {
        for (const failure of setupFailures) {
          result.assertions.unshift({
            name: `Setup dependency "${failure.name}"`,
            passed: false,
            error: failure.error,
          });
        }
        result.status = resultStatus(result.assertions);
      }
      commit(result);
      saveSummary();
      mergeResultVariables(runVariables, result);
      if (result.status === 'failed' && run.mode === 'tests' && stopOnFailure) break;
    }

    // 2. Scenarios run sequentially in a shared variable context.
    if (run.mode === 'scenario' || run.mode === 'suite') {
      let variables = { ...baseVariables };
      let scenarioStopped = false;
      let currentScenarioId = null;

      for (let index = 0; index < scenarioSteps.length; index += 1) {
        const step = scenarioSteps[index];
        if (isCancelled(runId)) break;
        if (step.scenarioId !== currentScenarioId) {
          currentScenarioId = step.scenarioId;
          variables = { ...baseVariables };
          scenarioStopped = false;
        }
        const stepNumber =
          scenarioSteps.slice(0, index + 1).filter((entry) => entry.scenarioId === step.scenarioId).length;
        const label = `${step.scenarioName} · ${stepNumber}. ${step.name}`;

        if (scenarioStopped) {
          insertSkipped({
            runId,
            seq: ++seq,
            name: label,
            category: 'scenario',
            requestId: step.requestId,
            scenarioId: step.scenarioId,
            reason: 'Previous step failed',
          });
          results.push({ status: 'skipped', category: 'scenario', assertions: [] });
          saveSummary();
          continue;
        }

        const requestRow = get('SELECT * FROM requests WHERE id = ?', [step.requestId]);
        if (!requestRow) {
          insertSkipped({
            runId,
            seq: ++seq,
            name: label,
            category: 'scenario',
            requestId: step.requestId,
            scenarioId: step.scenarioId,
            reason: 'Request was removed from the collection',
          });
          results.push({ status: 'skipped', category: 'scenario', assertions: [] });
          saveSummary();
          continue;
        }
        const request = rowToRequest(requestRow);
        const spec = specFromMeta(requestRow, settings);
        const result = await executeCase({
          name: label,
          category: 'scenario',
          spec,
          requestRow,
          variables,
          collectionVariables,
          timeoutMs,
          requestId: step.requestId,
          scenarioId: step.scenarioId,
        });
        commit(result);
        saveSummary();

        if (result.status === 'failed' && stopOnFailure) scenarioStopped = true;

        // Merge script-set variables and inferred response values for later steps.
        mergeResultVariables(variables, result);
      }
    }

    const summary = computeSummary(results, startedAt, Math.max(plannedTotal, results.length));
    const wasCancelled = isCancelled(runId);
    updateRunRow(runId, {
      status: wasCancelled ? 'cancelled' : 'completed',
      finished_at: nowIso(),
      summary: toJson(summary),
    });
  } catch (error) {
    updateRunRow(runId, {
      status: 'error',
      error: error?.message || String(error),
      finished_at: nowIso(),
      summary: toJson(computeSummary(results, startedAt, Math.max(sequence.length, results.length))),
    });
  } finally {
    cancelledRuns.delete(runId);
  }
}
