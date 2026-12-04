import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../src/index.js';

test('the library entry point exports the public API', () => {
  for (const name of ['getAzureDevOpsToken', 'configureNpm', 'setNpmScopeRegistry', 'configureNuget', 'normaliseNpmFeedUrl']) {
    assert.equal(typeof api[name], 'function', name);
  }
  assert.equal(typeof api.AZURE_DEVOPS_SCOPE, 'string');
});
