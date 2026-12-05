import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePostmanCollection } from '../src/postman/parser.js';
import { generateSuite } from '../src/postman/generator.js';
import { runPostmanScript } from '../src/engine/pm-shim.js';
import { interpolate } from '../src/engine/http.js';
import { demoCollection } from '../src/seed/demo-collection.js';

const parsed = parsePostmanCollection(demoCollection);

test('parses the demo collection into requests with folders and auth', () => {
  assert.equal(parsed.name, 'Demo Users API');
  assert.equal(parsed.requests.length, 5);
  assert.deepEqual(parsed.folders, ['Auth', 'Users']);
  assert.equal(parsed.variables.baseUrl, 'http://127.0.0.1:8080');

  const login = parsed.requests.find((request) => request.name === 'Login');
  assert.equal(login.method, 'POST');
  assert.equal(login.folder, 'Auth');
  assert.equal(login.meta.expectJson, true);
  assert.deepEqual(login.meta.produces, [{ name: 'token', from: 'json', path: 'token' }]);

  const list = parsed.requests.find((request) => request.name === 'List users');
  assert.deepEqual(list.meta.consumes, ['token']);
  assert.equal(list.auth.type, 'bearer');

  const remove = parsed.requests.find((request) => request.name === 'Delete created user');
  assert.equal(remove.meta.destructive, true);
});

test('generates positive, negative and scenario coverage', () => {
  const { tests, scenarios } = generateSuite({ requests: parsed.requests });

  const positive = tests.filter((entry) => entry.category === 'script');
  const negative = tests.filter((entry) => entry.category === 'negative');
  assert.equal(positive.length, 5);
  assert.ok(negative.length >= 6, `expected several negative tests, got ${negative.length}`);

  const loginPositive = positive.find((entry) => entry.name === 'Login');
  assert.equal(loginPositive.spec.expectedStatus[0], 200);
  assert.equal(loginPositive.spec.expectJson, true);
  assert.equal(loginPositive.spec.duplicateAsPass, true);
  assert.ok(loginPositive.spec.script.includes('pm.test'));

  const names = negative.map((entry) => entry.name);
  assert.ok(names.some((name) => name.includes('missing "password"')));
  assert.ok(names.some((name) => name.includes('malformed JSON')));
  assert.ok(names.some((name) => name.includes('missing credentials')));

  assert.equal(scenarios.length, 2);
  const full = scenarios.find((scenario) => scenario.name === 'Full collection flow');
  assert.equal(full.steps.length, 5);
  assert.equal(full.steps[0].name, 'Login');
  assert.equal(full.steps[4].name, 'Delete created user');
  assert.equal(full.steps[4].destructive, true);
});

test('a narrower project policy generates no negative tests', () => {
  const { tests } = generateSuite({
    requests: parsed.requests,
    settings: { autoNegative: false, slaMs: 1200 },
  });
  assert.equal(tests.filter((entry) => entry.category === 'negative').length, 0);
  const login = tests.find((entry) => entry.name === 'Login');
  assert.equal(login.spec.maxResponseTimeMs, 1200);

  const strict = generateSuite({
    requests: parsed.requests,
    settings: { duplicateAsPass: false },
  });
  assert.equal(strict.tests.find((entry) => entry.name === 'Login').spec.duplicateAsPass, false);
});

test('postman script shim records assertions, logs and variable updates', () => {
  const result = runPostmanScript(
    [
      'pm.test("status is 200", function () { pm.expect(pm.response.code).to.eql(200); });',
      'pm.test("token exists", function () { pm.expect(pm.response.json().token).to.be.a("string"); });',
      'pm.test("fails on purpose", function () { pm.expect(1).to.eql(2); });',
      'console.log("hello", "world");',
      'pm.collectionVariables.set("token", pm.response.json().token);',
    ].join('\n'),
    {
      response: {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'abc123' }),
        durationMs: 12,
        size: 20,
      },
      request: { method: 'GET', url: 'http://example.com' },
      variables: {},
      collectionVariables: {},
    }
  );

  assert.equal(result.error, null);
  assert.equal(result.assertions.length, 3);
  assert.equal(result.assertions.filter((entry) => entry.passed).length, 2);
  assert.match(result.assertions[2].error, /expected 1 to deeply equal 2/i);
  assert.deepEqual(result.logs, ['hello world']);
  assert.equal(result.updates.collection.token, 'abc123');
});

test('interpolation resolves variables and collects unresolved keys', () => {
  const unresolved = new Set();
  const output = interpolate('{{baseUrl}}/users/{{id}}?n={{$randomInt}}', { baseUrl: 'https://api.test' }, { collect: unresolved });
  assert.match(output, /^https:\/\/api\.test\/users\/\{\{id\}\}\?n=\d+$/);
  assert.deepEqual([...unresolved], ['id']);
});
