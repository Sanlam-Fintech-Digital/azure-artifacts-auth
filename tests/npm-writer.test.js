import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureNpm, setNpmScopeRegistry } from '../src/npm-writer.js';
import { runTool } from '../src/run.js';

const FEED = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/';
const FEED2 = 'https://pkgs.dev.azure.com/contoso/_packaging/other/npm/registry/';
const NERF = '//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/';
const NERF2 = '//pkgs.dev.azure.com/contoso/_packaging/other/npm/registry/';
const TOKEN = 'tok-secret-value';
const fixture = fileURLToPath(new URL('./fixtures/old-action.npmrc', import.meta.url));

let dir;
let npmrc;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aaa-npm-'));
  npmrc = path.join(dir, '.npmrc');
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function lines() {
  return (await fs.readFile(npmrc, 'utf8')).split(/\r?\n/).filter((l) => l.trim() !== '');
}

/** Value of `key` in the file, with optional quotes stripped; undefined when absent. */
async function value(key) {
  const found = (await lines()).filter((l) => l.startsWith(`${key}=`));
  assert.ok(found.length <= 1, `duplicate ${key}`);
  if (found.length === 0) return undefined;
  return found[0].slice(key.length + 1).replace(/^"(.*)"$/, '$1');
}

test('basic mode on a missing file creates it with username and base64 password', async () => {
  const result = await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  assert.deepEqual(result, { warnings: [] });
  assert.equal(await value(`${NERF}:username`), 'azure-artifacts-auth');
  assert.equal(await value(`${NERF}:_password`), Buffer.from(TOKEN).toString('base64'));
});

test('starting from the old action output removes always-auth, email and the old password', async () => {
  await fs.copyFile(fixture, npmrc);
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  const text = await fs.readFile(npmrc, 'utf8');
  assert.ok(!text.includes('always-auth'));
  assert.ok(!text.includes(':email='));
  assert.ok(!text.includes('b2xk'));
  assert.equal(await value(`${NERF}:username`), 'azure-artifacts-auth');
});

test('bearer mode writes _authToken and removes username and _password', async () => {
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN, auth: 'bearer' });
  assert.equal(await value(`${NERF}:_authToken`), TOKEN);
  assert.equal(await value(`${NERF}:username`), undefined);
  assert.equal(await value(`${NERF}:_password`), undefined);
});

test('running basic twice leaves exactly one username line', async () => {
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  const count = (await lines()).filter((l) => l.startsWith(`${NERF}:username=`)).length;
  assert.equal(count, 1);
});

test('a top-level always-auth line is kept and produces a warning', async () => {
  await fs.writeFile(npmrc, 'always-auth=true\n');
  const { warnings } = await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  assert.deepEqual(warnings, [
    `${npmrc} has a top-level always-auth setting, which npm no longer supports. Remove it.`,
  ]);
  assert.ok((await lines()).includes('always-auth=true'));
});

test('two feeds both get entries', async () => {
  await configureNpm({ npmrc, feeds: [FEED, FEED2], token: TOKEN });
  assert.equal(await value(`${NERF}:username`), 'azure-artifacts-auth');
  assert.equal(await value(`${NERF2}:username`), 'azure-artifacts-auth');
  assert.equal(await value(`${NERF2}:_password`), Buffer.from(TOKEN).toString('base64'));
});

test('an unrelated line survives', async () => {
  await fs.writeFile(npmrc, 'registry=https://registry.npmjs.org/\n');
  await configureNpm({ npmrc, feeds: [FEED], token: TOKEN });
  assert.equal(await value('registry'), 'https://registry.npmjs.org/');
});

test('a failing npm rejects with a redacted message', async () => {
  const fake = async () => ({
    code: 1,
    stdout: '',
    stderr: `bad key ${NERF}:_password=${Buffer.from(TOKEN).toString('base64')} and ${TOKEN}`,
  });
  await assert.rejects(
    configureNpm({ npmrc, feeds: [FEED], token: TOKEN, runTool: fake }),
    (err) => {
      assert.match(err.message, /\*\*\*/);
      assert.ok(!err.message.includes(TOKEN));
      assert.ok(!err.message.includes(Buffer.from(TOKEN).toString('base64')));
      return true;
    },
  );
});

test('a failing npm includes its stdout, redacted', async () => {
  const fake = async () => ({
    code: 1,
    stdout: `echoed ${NERF}:_password=${Buffer.from(TOKEN).toString('base64')} and ${TOKEN}`,
    stderr: 'npm error config set failed',
  });
  await assert.rejects(
    configureNpm({ npmrc, feeds: [FEED], token: TOKEN, runTool: fake }),
    (err) => {
      assert.match(err.message, /echoed/);
      assert.match(err.message, /config set failed/);
      assert.ok(!err.message.includes(TOKEN), err.message);
      assert.ok(!err.message.includes(Buffer.from(TOKEN).toString('base64')), err.message);
      return true;
    },
  );
});

test('an invalid feed anywhere in the list is rejected before anything is written', async () => {
  const { calls, runTool: fakeRun } = fake();
  await assert.rejects(
    configureNpm({ npmrc, feeds: [FEED, 'http://example.com/registry/'], token: TOKEN, runTool: fakeRun }),
    /must be an https URL/,
  );
  assert.equal(calls.length, 0);
});

test('setNpmScopeRegistry writes the scoped registry with a trailing slash', async () => {
  await setNpmScopeRegistry({
    npmrc,
    scope: 'contoso',
    url: 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry',
  });
  assert.equal(await value('@contoso:registry'), FEED);
});

function fake() {
  const calls = [];
  const runTool = async (command, args, options = {}) => {
    const entries = options.cwd ? await fs.readdir(options.cwd) : undefined;
    calls.push({ command, args, options, entries });
    return { code: 0, stdout: '', stderr: '' };
  };
  return { calls, runTool };
}

test('every npm call writes to the user config and runs in a fresh empty temp directory', async () => {
  const { calls, runTool: fakeRun } = fake();
  await configureNpm({ npmrc, feeds: [FEED, FEED2], token: TOKEN, runTool: fakeRun });
  await setNpmScopeRegistry({ npmrc, scope: 'contoso', url: FEED, runTool: fakeRun });
  assert.equal(calls.length, 5);
  for (const c of calls) {
    assert.ok(c.args.includes('--location=user'), c.args.join(' '));
    assert.equal(typeof c.options.cwd, 'string');
    assert.notEqual(path.resolve(c.options.cwd), process.cwd());
    assert.equal(path.dirname(c.options.cwd), os.tmpdir());
    assert.match(path.basename(c.options.cwd), /^azure-artifacts-auth-/);
    assert.deepEqual(c.entries, []);
    await assert.rejects(fs.access(c.options.cwd));
  }
});

test('npm_config_location=project and a project .npmrc do not move the credential into the project',
  async () => {
    const project = path.join(dir, 'project');
    await fs.mkdir(project);
    await fs.writeFile(path.join(project, 'package.json'), '{"name":"placeholder"}\n');
    await fs.writeFile(path.join(project, '.npmrc'), 'location=project\n');
    // Stands in for a job whose working directory is the checkout: a call without a cwd runs there.
    const inProject = (command, args, options = {}) => runTool(command, args, {
      ...options,
      cwd: options.cwd ?? project,
      env: { ...process.env, npm_config_location: 'project' },
    });
    await configureNpm({ npmrc, feeds: [FEED], token: TOKEN, runTool: inProject });
    assert.equal(await value(`${NERF}:username`), 'azure-artifacts-auth');
    assert.equal(await value(`${NERF}:_password`), Buffer.from(TOKEN).toString('base64'));
    assert.equal(await fs.readFile(path.join(project, '.npmrc'), 'utf8'), 'location=project\n');
  });
