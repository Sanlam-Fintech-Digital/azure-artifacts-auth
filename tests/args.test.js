import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseLoginArgs } from '../src/args.js';
import { UsageError } from '../src/errors.js';

const ID = '00000000-0000-0000-0000-000000000000';
const TENANT = '11111111-1111-1111-1111-111111111111';
const base = ['--client-id', ID, '--tenant-id', TENANT];
const npm = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry';
const nuget = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json';

test('a full argv gives the expected options', () => {
  const opts = parseLoginArgs([
    ...base,
    '--npm-feed', npm, '--npm-feed', `${npm}2/`,
    '--nuget-feed', `a=${nuget}`, '--nuget-feed', `b=${nuget}`,
    '--npmrc', '/tmp/x.npmrc', '--nuget-config', '/tmp/nuget.config', '--npm-auth', 'bearer',
  ], {}, '/home/u');
  assert.deepEqual(opts, {
    clientId: ID,
    tenantId: TENANT,
    npmFeeds: [`${npm}/`, `${npm}2/`],
    nugetFeeds: [{ name: 'a', url: nuget }, { name: 'b', url: nuget }],
    npmrc: '/tmp/x.npmrc',
    nugetConfig: '/tmp/nuget.config',
    npmAuth: 'bearer',
    notices: [],
  });
});

test('nuget feed splits on the first =', () => {
  const o = parseLoginArgs([...base, '--nuget-feed', 'contoso=https://example.com/a=b/index.json'], {}, '/h');
  assert.deepEqual(o.nugetFeeds, [{ name: 'contoso', url: 'https://example.com/a=b/index.json' }]);
  assert.equal(o.npmAuth, 'basic');
  assert.equal(o.nugetConfig, undefined);
});

test('malformed --nuget-feed throws naming the flag', () => {
  for (const v of ['contoso', '=https://example.com/i.json']) {
    assert.throws(() => parseLoginArgs([...base, '--nuget-feed', v], {}, '/h'),
      (e) => e instanceof UsageError && e.message.includes('--nuget-feed'));
  }
});

test('no feeds throws', () => {
  assert.throws(() => parseLoginArgs(base, {}, '/h'),
    (e) => e instanceof UsageError && e.message === 'At least one --npm-feed or --nuget-feed is required.');
});

test('missing client id or tenant id throws naming the flag', () => {
  assert.throws(() => parseLoginArgs(['--tenant-id', TENANT, '--npm-feed', npm], {}, '/h'),
    (e) => e instanceof UsageError && e.message.includes('--client-id'));
  assert.throws(() => parseLoginArgs(['--client-id', ID, '--npm-feed', npm], {}, '/h'),
    (e) => e instanceof UsageError && e.message.includes('--tenant-id'));
});

test('environment fallbacks set notices', () => {
  const o = parseLoginArgs(['--npm-feed', npm], { AZURE_CLIENT_ID: ID, AZURE_TENANT_ID: TENANT }, '/h');
  assert.equal(o.clientId, ID);
  assert.equal(o.tenantId, TENANT);
  assert.deepEqual(o.notices, [
    'Using AZURE_CLIENT_ID from the environment.',
    'Using AZURE_TENANT_ID from the environment.',
  ]);
});

test('invalid --npm-auth throws naming both modes', () => {
  assert.throws(() => parseLoginArgs([...base, '--npm-feed', npm, '--npm-auth', 'token'], {}, '/h'),
    (e) => e instanceof UsageError && e.message.includes('basic') && e.message.includes('bearer'));
});

test('unknown flag throws UsageError', () => {
  assert.throws(() => parseLoginArgs([...base, '--npm-feed', npm, '--bogus'], {}, '/h'), UsageError);
});

test('npmrc default order', () => {
  const a = [...base, '--npm-feed', npm];
  assert.equal(parseLoginArgs(a, {}, '/home/u').npmrc, path.join('/home/u', '.npmrc'));
  assert.equal(parseLoginArgs(a, { NPM_CONFIG_USERCONFIG: '/upper' }, '/h').npmrc, '/upper');
  assert.equal(parseLoginArgs(a, { npm_config_userconfig: '/lower', NPM_CONFIG_USERCONFIG: '/upper' }, '/h').npmrc, '/lower');
});
