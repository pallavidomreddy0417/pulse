import { generateSync } from 'otplib';

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:8080';
let cookie = '';

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  if (!res.ok) {
    const error = new Error(`${method} ${path} -> ${res.status}: ${typeof json === 'string' ? json : JSON.stringify(json)}`);
    error.status = res.status;
    throw error;
  }
  return json;
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
  console.log(`  ✓ ${message}`);
}

const email = `smoke-${Date.now()}@example.com`;
console.log('1. register');
const registered = await request('/api/auth/register', {
  method: 'POST',
  body: { name: 'Smoke Tester', email, password: 'smoke-pass-123' },
});
assert(registered.user.email === email, 'registered user');

console.log('2. demo project');
const demo = await request('/api/projects/demo/load', { method: 'POST', body: {} });
assert(demo.projectId, 'demo project created');
assert(demo.requestCount === 5, `5 requests imported (got ${demo.requestCount})`);
console.log(`   tests=${demo.testCount} scenarios=${demo.scenarioCount}`);

console.log('3. project detail');
const detail = await request(`/api/projects/${demo.projectId}`);
assert(detail.collections.length === 1, 'one collection');
assert(detail.environments.length === 1, 'demo environment present');
const collectionId = detail.collections[0].id;
const environmentId = detail.environments[0].id;
assert(detail.stats.testCount > 0, 'generated tests counted');

console.log('4. collection detail');
const collection = await request(`/api/collections/${collectionId}`);
assert(collection.tests.length > 0, 'tests generated');
assert(collection.scenarios.length >= 2, `scenarios generated (${collection.scenarios.length})`);
for (const scenario of collection.scenarios) console.log(`   scenario: ${scenario.name} (${scenario.steps.length} steps)`);
const negative = collection.tests.filter((test) => test.category === 'negative');
assert(negative.length > 0, `negative tests generated (${negative.length})`);

console.log('4b. environment imports');
const importedEnvironment = await request(`/api/projects/${demo.projectId}/environments/import`, {
  method: 'POST',
  body: {
    environment: {
      name: 'Smoke Environment',
      _postman_variable_scope: 'environment',
      values: [
        { key: 'baseUrl', value: BASE, type: 'default', enabled: true },
        { key: 'token', value: 'disabled-token', type: 'secret', enabled: false },
      ],
    },
  },
});
assert(importedEnvironment.created === true, 'environment imported');
assert(importedEnvironment.environment.values.length === 2, 'environment variables imported');
assert(importedEnvironment.environment.values[1].enabled === false, 'disabled variable preserved');
assert(importedEnvironment.environment.values[1].secret === true, 'secret variable preserved');

const reimportedEnvironment = await request(`/api/projects/${demo.projectId}/environments/import`, {
  method: 'POST',
  body: { environment: { name: 'Smoke Environment', values: [{ key: 'baseUrl', value: BASE }] } },
});
assert(reimportedEnvironment.created === false, 're-import updates the existing environment');
assert(reimportedEnvironment.environment.values.length === 1, 're-import replaces values');

const combinedImport = await request(`/api/projects/${demo.projectId}/import`, {
  method: 'POST',
  body: {
    collection: {
      info: { name: 'Smoke Combined API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [{ name: 'Health', request: { method: 'GET', url: `${BASE}/api/health` } }],
    },
    environments: [{ name: 'Combined Environment', values: [{ key: 'baseUrl', value: BASE }] }],
  },
});
assert(combinedImport.requestCount === 1, 'collection imported with environment');
assert(combinedImport.environments.length === 1, 'environment imported alongside collection');

console.log('4c. manual endpoint import');
const manualImport = await request(`/api/projects/${demo.projectId}/import/manual`, {
  method: 'POST',
  body: {
    name: 'Smoke Manual API',
    requests: [
      {
        name: 'Health (manual)',
        method: 'GET',
        url: `${BASE}/api/health`,
        headers: 'Accept: application/json',
      },
    ],
    environment: {
      mode: 'create',
      name: 'Manual Environment',
      values: [{ key: 'baseUrl', value: BASE, enabled: true }],
    },
  },
});
assert(manualImport.source === 'manual', 'manual import marked as manual');
assert(manualImport.requestCount === 1, 'manual request imported');
assert(manualImport.testCount > 0, 'tests generated for manual request');
assert(manualImport.environments.length === 1, 'manual environment created');
assert(manualImport.environments[0].values[0].key === 'baseUrl', 'manual environment values saved');

const withEnvironments = await request(`/api/projects/${demo.projectId}`);
assert(withEnvironments.environments.length === 4, 'all environments attached to project');

console.log('5. run suite');
const created = await request('/api/runs', {
  method: 'POST',
  body: { collectionId, environmentId, mode: 'suite' },
});
const runId = created.run.id;
let run;
for (let i = 0; i < 120; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  run = await request(`/api/runs/${runId}`);
  if (['completed', 'cancelled', 'error'].includes(run.run.status)) break;
}
console.log(`   status=${run.run.status} summary=${JSON.stringify(run.run.summary)}`);
assert(run.run.status === 'completed', 'run completed');
assert(run.results.length > 0, 'results recorded');
const failed = run.results.filter((result) => result.status === 'failed');
if (failed.length) {
  console.log('   failed results:');
  for (const result of failed) {
    console.log(`   - ${result.name}`);
    for (const assertion of result.assertions.filter((entry) => !entry.passed)) {
      console.log(`       ${assertion.soft ? 'warn' : 'FAIL'}: ${assertion.name} ${assertion.error || ''}`);
    }
  }
}
assert(run.run.summary.passRate >= 70, `pass rate is healthy (${run.run.summary.passRate}%)`);

console.log('6. exports');
const junit = await fetch(`${BASE}/api/runs/${runId}/export?format=junit`, { headers: { cookie } });
assert(junit.ok && (await junit.text()).includes('<testsuite'), 'JUnit export');
const html = await fetch(`${BASE}/api/runs/${runId}/export?format=html`, { headers: { cookie } });
assert(html.ok && (await html.text()).includes('<!doctype html>'), 'HTML export');

console.log('6b. delete run');
const deletedRun = await request(`/api/runs/${runId}`, { method: 'DELETE' });
assert(deletedRun.ok === true, 'run deleted');

console.log('7. toggles');
const testId = collection.tests[0].id;
await request(`/api/tests/${testId}`, { method: 'PATCH', body: { enabled: false } });
const afterToggle = await request(`/api/collections/${collectionId}`);
assert(afterToggle.tests.find((test) => test.id === testId).enabled === false, 'test disabled');

console.log('8. regenerate');
const regenerated = await request(`/api/collections/${collectionId}/generate`, { method: 'POST', body: {} });
assert(regenerated.testCount === collection.tests.length, 'regenerated same test count');

console.log('9. two-factor authentication');
const setup = await request('/api/auth/2fa/setup', { method: 'POST', body: {} });
assert(Boolean(setup.setup.secret && setup.setup.qr), 'authenticator setup returned secret and QR');
const enabled = await request('/api/auth/2fa/enable', {
  method: 'POST',
  body: { code: generateSync({ secret: setup.setup.secret }) },
});
assert(enabled.user.two_factor_enabled === true, '2FA enabled on account');
assert(enabled.recoveryCodes.length === 8, 'recovery codes issued');

await request('/api/auth/logout', { method: 'POST', body: {} });
const challenge = await request('/api/auth/login', {
  method: 'POST',
  body: { email, password: 'smoke-pass-123' },
});
assert(challenge.twoFactorRequired === true && Boolean(challenge.challenge), 'login requires second factor');
const verified = await request('/api/auth/2fa/verify', {
  method: 'POST',
  body: { challenge: challenge.challenge, code: generateSync({ secret: setup.setup.secret }) },
});
assert(verified.user.email === email, 'authenticator code completes login');

const recovery = await request('/api/auth/2fa/recovery-codes', {
  method: 'POST',
  body: { code: generateSync({ secret: setup.setup.secret }) },
});
assert(recovery.recoveryCodes.length === 8, 'recovery codes regenerated');
await request('/api/auth/logout', { method: 'POST', body: {} });
const recoveryChallenge = await request('/api/auth/login', {
  method: 'POST',
  body: { email, password: 'smoke-pass-123' },
});
const recoveryLogin = await request('/api/auth/2fa/verify', {
  method: 'POST',
  body: { challenge: recoveryChallenge.challenge, code: recovery.recoveryCodes[0] },
});
assert(recoveryLogin.user.email === email, 'recovery code completes login');

console.log('\nSmoke test passed.');
