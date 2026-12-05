/**
 * Turns parsed Postman requests into an opinionated, ready-to-run test suite.
 *
 * - One happy-path / contract test per request (runs the original Postman test
 *   script when present, plus generated status, latency, JSON and field checks).
 * - Optional negative tests (missing body field, malformed JSON, missing auth).
 * - End-to-end scenarios built from variable dependencies plus folder grouping.
 */

const NEGATIVE_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH']);
const FIELD_PRIORITY = [
  'password', 'email', 'name', 'username', 'title', 'amount', 'quantity', 'message',
  'subject', 'description', 'phone', 'role', 'status', 'body', 'content', 'id',
];

function parseJsonBody(body) {
  if (!body || body.mode !== 'raw') return null;
  const text = body.raw || '';
  if (body.language !== 'json' && !/^\s*[[{]/.test(text)) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function hasAuth(request) {
  if (request.auth && !request.auth.unsupported) return true;
  return (request.headers || []).some(
    (header) => !header.disabled && /^(authorization|x-api-key|api-key)$/i.test(header.key) && header.value
  );
}

function positiveCategory(meta) {
  if (meta.hasTests) return 'script';
  if (meta.requiredFields?.length) return 'contract';
  return 'smoke';
}

function buildPositiveTest(request, settings) {
  const meta = request.meta || {};
  const spec = {
    description: meta.hasTests
      ? 'Runs the request, generated checks and the original Postman test script.'
      : 'Runs the request and validates status, latency, JSON and inferred response fields.',
    expectedStatus: Array.isArray(meta.expectedStatus) ? meta.expectedStatus : [],
    maxResponseTimeMs: Number(settings.slaMs) || 5000,
    expectJson: Boolean(meta.expectJson),
    requiredFields: Array.isArray(meta.requiredFields) ? meta.requiredFields : [],
    script: request.scripts?.test || '',
    expect4xx: false,
    duplicateAsPass: settings.duplicateAsPass !== false,
    override: null,
  };
  return {
    requestKey: request.key,
    name: request.name,
    category: positiveCategory(meta),
    kind: 'positive',
    spec,
  };
}

function buildNegativeTests(request, settings) {
  const tests = [];
  const meta = request.meta || {};
  if (!settings.autoNegative || meta.destructive) return tests;
  if (!NEGATIVE_METHODS.has(request.method)) return tests;

  const base = {
    expectedStatus: [],
    expectedStatusRange: '4xx',
    maxResponseTimeMs: Number(settings.slaMs) || 5000,
    expectJson: false,
    requiredFields: [],
    script: '',
    expect4xx: true,
    override: null,
  };

  const bodyObject = parseJsonBody(request.body);
  if (bodyObject && (settings.negativeMissingField ?? true)) {
    const keys = Object.keys(bodyObject);
    if (keys.length > 0) {
      const asserted = (meta.requiredFields || []).find((field) => keys.includes(field));
      const preferred = FIELD_PRIORITY.find((field) => keys.includes(field));
      const field = asserted || preferred || keys[0];
      const clone = { ...bodyObject };
      delete clone[field];
      tests.push({
        requestKey: request.key,
        name: `Negative · ${request.name} · missing "${field}"`,
        category: 'negative',
        kind: 'missing_field',
        spec: {
          ...base,
          description: `Removes the "${field}" field from the JSON body and expects a 4xx response.`,
          override: { body: JSON.stringify(clone, null, 2) },
        },
      });
    }
  }

  if (bodyObject && (settings.negativeInvalidJson ?? true)) {
    tests.push({
      requestKey: request.key,
      name: `Negative · ${request.name} · malformed JSON body`,
      category: 'negative',
      kind: 'invalid_json',
      spec: {
        ...base,
        description: 'Sends a deliberately malformed JSON body and expects a 4xx response.',
        override: { body: '{ "invalid": ' },
      },
    });
  }

  if (hasAuth(request) && (settings.negativeNoAuth ?? true)) {
    tests.push({
      requestKey: request.key,
      name: `Negative · ${request.name} · missing credentials`,
      category: 'negative',
      kind: 'no_auth',
      spec: {
        ...base,
        description: 'Strips authorization (headers and auth config) and expects a 4xx response.',
        override: { auth: 'none', stripAuthHeaders: true },
      },
    });
  }

  return tests;
}

function buildDependencies(requests) {
  const producers = new Map();
  for (const request of requests) {
    for (const produced of request.meta?.produces || []) {
      const current = producers.get(produced.name);
      if (!current || request.order < current.order) producers.set(produced.name, request);
    }
  }
  const deps = new Map();
  for (const request of requests) {
    const set = new Set();
    for (const variable of request.meta?.consumes || []) {
      const producer = producers.get(variable);
      if (!producer || producer.key === request.key) continue;
      const alsoProduces = (request.meta?.produces || []).some((item) => item.name === variable);
      if (alsoProduces) continue;
      set.add(producer.key);
    }
    deps.set(request.key, set);
  }
  return deps;
}

function topoSort(items, deps) {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const indegree = new Map(items.map((item) => [item.key, 0]));
  const children = new Map(items.map((item) => [item.key, []]));

  for (const item of items) {
    for (const dep of deps.get(item.key) || []) {
      if (!byKey.has(dep) || dep === item.key) continue;
      children.get(dep).push(item.key);
      indegree.set(item.key, indegree.get(item.key) + 1);
    }
  }

  const ready = items.filter((item) => indegree.get(item.key) === 0).sort((a, b) => a.order - b.order);
  const sorted = [];
  while (ready.length) {
    const next = ready.shift();
    sorted.push(next);
    for (const child of children.get(next.key)) {
      indegree.set(child, indegree.get(child) - 1);
      if (indegree.get(child) === 0) {
        ready.push(byKey.get(child));
        ready.sort((a, b) => a.order - b.order);
      }
    }
  }
  if (sorted.length < items.length) {
    for (const item of items) if (!sorted.includes(item)) sorted.push(item);
  }
  return sorted;
}

function stepSummary(request) {
  return {
    requestKey: request.key,
    name: request.name,
    method: request.method,
    url: request.url,
    destructive: Boolean(request.meta?.destructive),
  };
}

function buildScenarios(requests, deps) {
  const scenarios = [];
  if (requests.length === 0) return scenarios;

  const ordered = topoSort(
    [...requests].sort((a, b) => a.order - b.order),
    deps
  );
  scenarios.push({
    name: 'Full collection flow',
    description: `End-to-end run across all ${requests.length} request(s), ordered by variable dependencies.`,
    source: 'full',
    steps: ordered.map(stepSummary),
  });

  const groups = new Map();
  for (const request of requests) {
    const folder = request.folder || '';
    if (!folder) continue;
    const top = folder.split(' / ')[0];
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top).push(request);
  }

  if (groups.size > 1) {
    const byKey = new Map(requests.map((request) => [request.key, request]));
    for (const [folder, groupRequests] of groups) {
      const included = new Set(groupRequests.map((request) => request.key));
      const queue = [...groupRequests];
      // Pull in external producer requests the folder depends on.
      while (queue.length) {
        const current = queue.pop();
        for (const depKey of deps.get(current.key) || []) {
          if (included.has(depKey)) continue;
          const dep = byKey.get(depKey);
          if (!dep) continue;
          included.add(depKey);
          queue.push(dep);
        }
      }
      const subset = requests.filter((request) => included.has(request.key));
      if (subset.length < 2) continue;
      const sorted = topoSort(subset, deps);
      scenarios.push({
        name: `${folder} flow`,
        description: `Auto-generated flow for "${folder}" including ${sorted.length} step(s).`,
        source: 'folder',
        steps: sorted.map(stepSummary),
      });
    }
  }

  return scenarios;
}

export function generateSuite({ requests, settings = {} }) {
  const merged = {
    slaMs: 5000,
    autoNegative: true,
    negativeMissingField: true,
    negativeInvalidJson: true,
    negativeNoAuth: true,
    duplicateAsPass: true,
    ...settings,
  };
  const deps = buildDependencies(requests);
  const tests = [];
  for (const request of requests) {
    tests.push(buildPositiveTest(request, merged));
    tests.push(...buildNegativeTests(request, merged));
  }
  return {
    tests,
    scenarios: buildScenarios(requests, deps),
    dependencies: Object.fromEntries([...deps.entries()].map(([key, set]) => [key, [...set]])),
  };
}
