import assert from 'node:assert/strict';
import test from 'node:test';
import { isDuplicateConflict, statusAssertion } from '../src/engine/runner.js';

const duplicateResponse = {
  status: 400,
  body: JSON.stringify({
    status: 400,
    message: 'Bad Request.',
    errorMessages: { fieldErrors: { blacklist_cli_numbers: ['Blacklist Number already exists.'] } },
  }),
};

const genericBadRequest = {
  status: 400,
  body: JSON.stringify({ status: 400, message: 'Bad Request.' }),
};

test('a duplicate create response passes when duplicate handling is enabled', () => {
  assert.equal(isDuplicateConflict(400, duplicateResponse, 'POST'), true);
  const assertion = statusAssertion(400, {}, duplicateResponse, 'POST');
  assert.equal(assertion.passed, true);
  assert.match(assertion.name, /duplicate/i);
  assert.equal(assertion.actual, 400);
});

test('duplicate detection covers 409/422 and common conflict wording', () => {
  assert.equal(
    isDuplicateConflict(409, { body: '{"message":"Duplicate entry for key email"}' }, 'POST'),
    true
  );
  assert.equal(isDuplicateConflict(422, { body: '{"message":"This email has already been taken"}' }, 'PATCH'), true);
  assert.equal(isDuplicateConflict(400, { body: '{"message":"Already in use"}' }, 'PUT'), true);
});

test('duplicate handling stays scoped to create/update requests and conflict statuses', () => {
  assert.equal(isDuplicateConflict(400, duplicateResponse, 'GET'), false);
  assert.equal(isDuplicateConflict(500, duplicateResponse, 'POST'), false);
  assert.equal(isDuplicateConflict(400, genericBadRequest, 'POST'), false);
  assert.equal(statusAssertion(400, {}, genericBadRequest, 'POST').passed, false);
});

test('an explicit expected status from the collection script wins', () => {
  const assertion = statusAssertion(400, { expectedStatus: [201] }, duplicateResponse, 'POST');
  assert.equal(assertion.passed, false);
  assert.deepEqual(assertion.expected, [201]);
});

test('duplicate handling can be disabled per project', () => {
  const assertion = statusAssertion(400, { duplicateAsPass: false }, duplicateResponse, 'POST');
  assert.equal(assertion.passed, false);
  assert.equal(assertion.name, 'Status code is 2xx');
});
