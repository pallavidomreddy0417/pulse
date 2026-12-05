import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeManualCollection } from '../src/postman/manual.js';

test('normalizes manual endpoint payload into request shape', () => {
  const parsed = normalizeManualCollection({
    name: 'Manual',
    requests: [
      {
        name: 'Create user',
        method: 'post',
        url: 'https://api.example.com/users',
        headers: 'Content-Type: application/json\nAuthorization: Bearer {{token}}',
        body: '{"name":"Ada"}',
        auth: { type: 'bearer', token: '{{token}}' },
      },
    ],
  });

  assert.equal(parsed.name, 'Manual');
  assert.equal(parsed.requests.length, 1);
  assert.equal(parsed.requests[0].method, 'POST');
  assert.equal(parsed.requests[0].url, 'https://api.example.com/users');
  assert.equal(parsed.requests[0].body.mode, 'raw');
  assert.equal(parsed.requests[0].body.language, 'json');
  assert.equal(parsed.requests[0].headers.length, 2);
  assert.equal(parsed.requests[0].auth.type, 'bearer');
  assert.equal(parsed.requests[0].meta.consumes.includes('token'), true);
});

test('rejects invalid manual payloads', () => {
  assert.throws(() => normalizeManualCollection({ requests: [] }), /at least one endpoint/i);
  assert.throws(() => normalizeManualCollection({ requests: [{ method: 'GET' }] }), /url/i);
  assert.throws(() => normalizeManualCollection({ requests: [{ method: 'NOPE', url: 'https://x' }] }), /Unsupported method/i);
});
