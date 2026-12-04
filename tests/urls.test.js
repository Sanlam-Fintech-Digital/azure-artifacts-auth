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
  const u = 'https://example.com/index.json';
  assert.equal(validateNugetFeedUrl(u), u);
  assert.throws(() => validateNugetFeedUrl('http://example.com/index.json'), UsageError);
  assert.throws(() => validateNugetFeedUrl('nope'), UsageError);
});

test('nerfDart and hostNerfDart', () => {
  const url = normaliseNpmFeedUrl(bare);
  assert.equal(nerfDart(url), '//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/');
  assert.equal(hostNerfDart(url), '//pkgs.dev.azure.com/');
});

test('feed URLs with credentials are rejected without echoing them', () => {
  const cases = [
    'https://alice:hunter2@pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/',
    'https://hunter2@pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/',
    'https://:hunter2@pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/',
    'http://alice:hunter2@pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/',
  ];
  for (const check of [normaliseNpmFeedUrl, validateNugetFeedUrl]) {
    for (const url of cases) {
      assert.throws(() => check(url), (err) => {
        assert.ok(err instanceof UsageError, url);
        assert.match(err.message, /must not contain credentials/);
        assert.ok(!err.message.includes('hunter2'), err.message);
        assert.ok(!err.message.includes('alice'), err.message);
        return true;
      });
    }
  }
});

test('npm feed URLs with a query or a fragment are rejected without echoing them', () => {
  for (const url of [`${bare}/?sig=hunter2`, `${bare}/#hunter2`, `${bare}?`]) {
    assert.throws(() => normaliseNpmFeedUrl(url), (err) => {
      assert.ok(err instanceof UsageError, url);
      assert.match(err.message, /must not have a query or a fragment/);
      assert.ok(!err.message.includes('hunter2'), err.message);
      return true;
    });
  }
});

test('NuGet feed URLs with a query or a fragment are rejected without echoing them', () => {
  const index = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json';
  for (const url of [`${index}?sig=hunter2`, `${index}#hunter2`, `${index}?`]) {
    assert.throws(() => validateNugetFeedUrl(url), (err) => {
      assert.ok(err instanceof UsageError, url);
      assert.match(err.message, /must not have a query or a fragment/);
      assert.ok(!err.message.includes('hunter2'), err.message);
      return true;
    });
  }
});

test('unparseable and non-https feed URLs are rejected without echoing them', () => {
  const cases = ['https://alice:hunter2@', 'not a url hunter2', 'http://example.com/hunter2/', 'ftp://example.com/hunter2'];
  for (const check of [normaliseNpmFeedUrl, validateNugetFeedUrl]) {
    for (const url of cases) {
      assert.throws(() => check(url), (err) => {
        assert.ok(err instanceof UsageError, url);
        assert.match(err.message, /must be an https URL/);
        assert.ok(!err.message.includes('hunter2'), err.message);
        assert.ok(!err.message.includes('alice'), err.message);
        return true;
      });
    }
  }
});
