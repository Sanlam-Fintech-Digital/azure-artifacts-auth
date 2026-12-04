import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseNpmFeedUrl, validateNugetFeedUrl, nerfDart, hostNerfDart } from '../src/urls.js';
import { UsageError } from '../src/errors.js';

const bare = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry';

test('normaliseNpmFeedUrl adds a trailing slash', () => {
  assert.equal(normaliseNpmFeedUrl(bare), `${bare}/`);
});

test('normaliseNpmFeedUrl keeps an already-slashed URL', () => {
  assert.equal(normaliseNpmFeedUrl(`${bare}/`), `${bare}/`);
});

test('normaliseNpmFeedUrl rejects non-https and invalid URLs', () => {
  assert.throws(() => normaliseNpmFeedUrl('http://example.com/registry/'), UsageError);
  assert.throws(() => normaliseNpmFeedUrl('not a url'), UsageError);
});

test('validateNugetFeedUrl returns https URLs unchanged and rejects others', () => {
  const u = 'https://example.com/index.json?x=1';
  assert.equal(validateNugetFeedUrl(u), u);
  assert.throws(() => validateNugetFeedUrl('http://example.com/index.json'), UsageError);
  assert.throws(() => validateNugetFeedUrl('nope'), UsageError);
});

test('nerfDart and hostNerfDart', () => {
  const url = normaliseNpmFeedUrl(bare);
  assert.equal(nerfDart(url), '//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/');
  assert.equal(hostNerfDart(url), '//pkgs.dev.azure.com/');
});
