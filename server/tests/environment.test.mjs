import assert from 'node:assert/strict';
import test from 'node:test';
import { isPostmanEnvironment, parsePostmanEnvironment } from '../src/postman/environment.js';

test('parses a Postman environment export', () => {
  const parsed = parsePostmanEnvironment({
    id: 'env-1',
    name: 'Staging',
    _postman_variable_scope: 'environment',
    values: [
      { key: 'baseUrl', value: 'https://staging.example.com', type: 'default', enabled: true },
      { key: 'apiKey', value: 'secret-value', type: 'secret', enabled: true },
      { key: 'legacy', value: 'off', type: 'default', enabled: false },
      { key: '', value: 'ignored', enabled: true },
    ],
  });

  assert.equal(parsed.name, 'Staging');
  assert.equal(parsed.scope, 'environment');
  assert.equal(parsed.values.length, 3);
  assert.deepEqual(parsed.values[0], {
    key: 'baseUrl',
    value: 'https://staging.example.com',
    secret: false,
    enabled: true,
  });
  assert.equal(parsed.values[1].secret, true);
  assert.equal(parsed.values[2].enabled, false);
  assert.deepEqual(parsed.stats, { total: 3, enabled: 2, disabled: 1, skipped: 1 });
});

test('accepts arrays, globals exports and JSON strings', () => {
  const fromArray = parsePostmanEnvironment([{ key: 'token', value: 'abc' }], { fallbackName: 'Local' });
  assert.equal(fromArray.name, 'Local');
  assert.equal(fromArray.values[0].enabled, true);

  const globals = parsePostmanEnvironment({
    name: 'Team globals',
    _postman_variable_scope: 'globals',
    values: [{ key: 'region', value: 'eu', enabled: true }],
  });
  assert.equal(globals.scope, 'globals');

  const fromString = parsePostmanEnvironment(JSON.stringify({ name: 'CI', values: [{ key: 'a', value: '1' }] }));
  assert.equal(fromString.name, 'CI');
  assert.equal(fromString.values.length, 1);

  assert.equal(isPostmanEnvironment({ name: 'x', values: [] }), true);
  assert.equal(isPostmanEnvironment({ info: {}, item: [] }), false);
});

test('keeps the last duplicate key and stringifies non-string values', () => {
  const parsed = parsePostmanEnvironment({
    name: 'Dupes',
    values: [
      { key: 'flag', value: false, enabled: true },
      { key: 'count', value: 3, enabled: true },
      { key: 'same', value: 'first', enabled: true },
      { key: 'same', value: 'second', enabled: true },
    ],
  });
  assert.deepEqual(parsed.values.map((entry) => [entry.key, entry.value]), [
    ['flag', 'false'],
    ['count', '3'],
    ['same', 'second'],
  ]);
});

test('rejects payloads without a values array', () => {
  assert.throws(() => parsePostmanEnvironment({ name: 'Broken' }), /missing the "values" array/i);
  assert.throws(() => parsePostmanEnvironment('not json'), /not valid JSON/i);
  assert.throws(() => parsePostmanEnvironment(null), /does not look like/i);
});
