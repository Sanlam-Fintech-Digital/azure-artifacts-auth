import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../src/index.js';
import { UsageError, AuthError } from '../src/errors.js';

test('the library entry point exports the public API', () => {
  for (const name of ['getAzureDevOpsToken', 'configureNpm', 'setNpmScopeRegistry', 'configureNuget', 'normaliseNpmFeedUrl']) {
    assert.equal(typeof api[name], 'function', name);
  }
  assert.equal(typeof api.AZURE_DEVOPS_SCOPE, 'string');
});

test('the library entry point exports the error classes callers can check with instanceof', () => {
  assert.equal(api.UsageError, UsageError);
  assert.equal(api.AuthError, AuthError);
  assert.throws(() => api.normaliseNpmFeedUrl('http://example.com/'), api.UsageError);
});
