import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeVersionProblem } from '../src/node-version.js';

test('accepts Node 24 and later', () => {
  assert.equal(nodeVersionProblem('24.0.0'), null);
  assert.equal(nodeVersionProblem('26.15.0'), null);
});

test('rejects older Node with a message naming the version', () => {
  assert.equal(
    nodeVersionProblem('22.24.0'),
    'azure-artifacts-auth needs Node 24 or later; this is Node 22.24.0.',
  );
  assert.equal(
    nodeVersionProblem('20.11.1'),
    'azure-artifacts-auth needs Node 24 or later; this is Node 20.11.1.',
  );
});
