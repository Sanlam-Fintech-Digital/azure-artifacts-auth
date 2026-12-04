import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

const TOKEN = 'ado-access-token-value';
const claims = { sub: 'repo:contoso/app', aud: 'api://AzureADTokenExchange', iss: 'https://token.example.invalid' };
const jwt = `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const env = {
  GITHUB_ACTIONS: 'true',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.invalid/token?api-version=2.0',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-secret',
};
const FEED = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/';
const NUGET = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json';
const ids = ['--client-id', 'client-1', '--tenant-id', '00000000-0000-0000-0000-000000000000'];

function setup(entra = () => new Response(JSON.stringify({ access_token: TOKEN }), { status: 200 })) {
  const out = [];
  const err = [];
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    if (new URL(String(url)).host === 'example.invalid') {
      return new Response(JSON.stringify({ value: jwt }), { status: 200 });
    }
    return entra();
  };
  return {
    out, err, calls,
    io: { env, fetch, stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) } },
  };
}

function tempNpmrc() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aaa-login-'));
  return { dir, npmrc: path.join(dir, '.npmrc') };
}

test('npm login masks the token and its base64 first, configures the feed and keeps the token out of output', async () => {
  const s = setup();
  const { dir, npmrc } = tempNpmrc();
  try {
    assert.equal(await main(['login', ...ids, '--npm-feed', FEED, '--npmrc', npmrc], s.io), 0);
    const base64 = Buffer.from(TOKEN, 'utf8').toString('base64');
    const lines = s.out.join('').split('\n');
    assert.equal(lines[0], `::add-mask::${TOKEN}`);
    assert.equal(lines[1], `::add-mask::${base64}`);
    assert.equal(lines[2], `Configured npm feed ${FEED}`);
    assert.match(fs.readFileSync(npmrc, 'utf8'), /_password=/);
    const rest = [...lines.slice(2), ...s.err].join('\n');
    assert.ok(!rest.includes(TOKEN));
    assert.ok(!rest.includes(base64));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an Entra rejection returns 1', async () => {
  const s = setup(() => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'AADSTS70021: nope' }), { status: 401 }));
  assert.equal(await main(['login', ...ids, '--npm-feed', FEED, '--npmrc', '/nonexistent/.npmrc'], s.io), 1);
  assert.match(s.err.join(''), /^azure-artifacts-auth: Entra rejected the sign-in/);
});

test('a usage error returns 2 and makes no network call', async () => {
  const s = setup();
  assert.equal(await main(['login', ...ids], s.io), 2);
  assert.match(s.err.join(''), /Run azure-artifacts-auth --help\.\n$/);
  assert.equal(s.calls.length, 0);
});

test('login --help prints usage without any environment', async () => {
  const out = [];
  assert.equal(await main(['login', '--help'], { env: {}, stdout: { write: (s) => out.push(s) } }), 0);
  assert.match(out.join(''), /--npm-feed/);
});

test('a tool failure that echoes the token is redacted and returns 1', async () => {
  const s = setup();
  s.io.runTool = async () => ({ code: 1, stdout: '', stderr: `boom ${TOKEN}` });
  assert.equal(await main(['login', ...ids, '--nuget-feed', `feed=${NUGET}`], s.io), 1);
  const text = s.err.join('');
  assert.match(text, /\*\*\*/);
  assert.ok(!text.includes(TOKEN));
});

test('with only a NuGet feed, npm is not invoked', async () => {
  const s = setup();
  const commands = [];
  s.io.runTool = async (command, args) => {
    commands.push([command, ...args]);
    return { code: 0, stdout: '', stderr: '' };
  };
  assert.equal(await main(['login', ...ids, '--nuget-feed', `feed=${NUGET}`], s.io), 0);
  assert.ok(commands.length > 0);
  assert.ok(commands.every(([c]) => c !== 'npm'));
  assert.ok(s.out.join('').includes(`Configured NuGet feed feed (${NUGET})`));
});

test('outside GitHub Actions the token is never printed', async () => {
  const s = setup();
  s.io.env = {};
  s.io.getToken = async () => TOKEN;
  s.io.runTool = async () => ({ code: 0, stdout: '', stderr: '' });
  assert.equal(await main(['login', ...ids, '--nuget-feed', `feed=${NUGET}`], s.io), 0);
  assert.equal(s.out.join(''), `Configured NuGet feed feed (${NUGET})\n`);
  assert.ok(!s.err.join('').includes(TOKEN));
});

test('the command redacts the token from an error a writer throws', async () => {
  const s = setup();
  s.io.runTool = async () => { throw new Error(`spawn failed with ${TOKEN}`); };
  assert.equal(await main(['login', ...ids, '--nuget-feed', `feed=${NUGET}`], s.io), 1);
  const text = s.err.join('');
  assert.match(text, /^azure-artifacts-auth: spawn failed with \*\*\*/);
  assert.ok(!text.includes(TOKEN));
});

test('notices reach stderr', async () => {
  const s = setup();
  s.io.env = { ...env, AZURE_CLIENT_ID: 'client-1' };
  s.io.runTool = async () => ({ code: 0, stdout: '', stderr: '' });
  const argv = ['login', '--tenant-id', '00000000-0000-0000-0000-000000000000', '--nuget-feed', `feed=${NUGET}`];
  assert.equal(await main(argv, s.io), 0);
  assert.match(s.err.join(''), /Using AZURE_CLIENT_ID from the environment\./);
});
