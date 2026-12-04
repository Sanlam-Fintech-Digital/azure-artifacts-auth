import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configureNuget } from '../src/nuget-writer.js';
import { runTool } from '../src/run.js';

const URL1 = 'https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json';
const URL2 = 'https://pkgs.dev.azure.com/contoso/_packaging/other/nuget/v3/index.json';
const TOKEN = 'tok-secret-value';

const hasDotnet = await runTool('dotnet', ['--version']).then((r) => r.code === 0, () => false);

let dir;
let configFile;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aaa-nuget-'));
  configFile = path.join(dir, 'missing', 'NuGet.config');
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const read = () => fs.readFile(configFile, 'utf8');
const count = (text, needle) => text.split(needle).length - 1;

test('a missing config file in a missing directory is created with the feed and token',
  { skip: !hasDotnet }, async () => {
    await configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN });
    const text = await read();
    assert.ok(text.includes(`<add key="contoso" value="${URL1}" />`));
    assert.ok(text.includes('ClearTextPassword'));
    assert.ok(text.includes(TOKEN));
  });

test('a second call replaces the token without duplicating the source',
  { skip: !hasDotnet }, async () => {
    const feeds = [{ name: 'contoso', url: URL1 }];
    await configureNuget({ configFile, feeds, token: TOKEN });
    await configureNuget({ configFile, feeds, token: 'new-token-value' });
    const text = await read();
    assert.equal(count(text, '<add key="contoso"'), 1);
    assert.ok(text.includes('new-token-value'));
    assert.ok(!text.includes(TOKEN));
  });

test('two feeds give two sources', { skip: !hasDotnet }, async () => {
  await configureNuget({
    configFile,
    feeds: [{ name: 'one', url: URL1 }, { name: 'two', url: URL2 }],
    token: TOKEN,
  });
  const text = await read();
  assert.ok(text.includes(`<add key="one" value="${URL1}" />`));
  assert.ok(text.includes(`<add key="two" value="${URL2}" />`));
});

function fake(results) {
  const calls = [];
  const runTool = async (command, args, options = {}) => {
    const entries = options.cwd ? await fs.readdir(options.cwd) : undefined;
    calls.push({ command, args, options, entries });
    return results[calls.length - 1] ?? { code: 0, stdout: '', stderr: '' };
  };
  return { calls, runTool };
}

test('add fails, then update succeeds', async () => {
  const { calls, runTool } = fake([
    { code: 1, stdout: 'The name specified has already been added', stderr: '' },
    { code: 0, stdout: '', stderr: '' },
  ]);
  await configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args.slice(0, 3), ['nuget', 'add', 'source']);
  assert.deepEqual(calls[1].args.slice(0, 3), ['nuget', 'update', 'source']);
  const i = calls[1].args.indexOf('--source');
  assert.equal(calls[1].args[i + 1], URL1);
});

test('both fail: rejects with redacted output from both streams', async () => {
  const { runTool } = fake([
    { code: 1, stdout: `add saw ${TOKEN}`, stderr: '' },
    { code: 1, stdout: '', stderr: `update saw ${TOKEN}` },
  ]);
  await assert.rejects(
    configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool }),
    (err) => err.message.includes('***') && !err.message.includes(TOKEN)
      && err.message.includes('add saw') && err.message.includes('update saw'),
  );
});

test('without configFile every call runs in the same fresh empty temp directory, removed afterwards',
  async () => {
    const { calls, runTool } = fake([{ code: 1, stdout: '', stderr: '' }, { code: 0, stdout: '', stderr: '' }]);
    await configureNuget({ feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool });
    assert.equal(calls.length, 2);
    const cwd = calls[0].options.cwd;
    assert.equal(typeof cwd, 'string');
    assert.notEqual(path.resolve(cwd), process.cwd());
    assert.equal(path.dirname(cwd), os.tmpdir());
    assert.match(path.basename(cwd), /^azure-artifacts-auth-/);
    for (const c of calls) {
      assert.ok(!c.args.includes('--configfile'));
      assert.equal(c.options.cwd, cwd);
      assert.deepEqual(c.entries, []);
    }
    await assert.rejects(fs.access(cwd));
  });

test('without configFile the temp directory is removed even when dotnet fails', async () => {
  const { calls, runTool } = fake([{ code: 1, stdout: 'no', stderr: '' }, { code: 1, stdout: 'no', stderr: '' }]);
  await assert.rejects(configureNuget({ feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool }));
  assert.equal(typeof calls[0].options.cwd, 'string');
  await assert.rejects(fs.access(calls[0].options.cwd));
});

const WORKSPACE_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSourceCredentials>
    <contoso>
      <add key="Username" value="placeholder" />
      <add key="ClearTextPassword" value="placeholder-password" />
    </contoso>
  </packageSourceCredentials>
</configuration>
`;

test('without configFile a workspace nuget.config is left alone and the user-level config gets the source',
  { skip: !hasDotnet }, async () => {
    const home = path.join(dir, 'home');
    const workspace = path.join(dir, 'workspace');
    await fs.mkdir(home);
    await fs.mkdir(workspace);
    await fs.writeFile(path.join(workspace, 'nuget.config'), WORKSPACE_CONFIG);
    const userEnv = { HOME: home, DOTNET_CLI_HOME: home, APPDATA: home, DOTNET_NOLOGO: '1' };
    // Stands in for a job whose working directory is the checkout: a call without a cwd runs there.
    const inWorkspace = (command, args, options = {}) => runTool(command, args, {
      ...options,
      cwd: options.cwd ?? workspace,
      env: { ...process.env, ...userEnv },
    });
    await configureNuget({ feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool: inWorkspace });
    assert.equal(await fs.readFile(path.join(workspace, 'nuget.config'), 'utf8'), WORKSPACE_CONFIG);
    const user = process.platform === 'win32'
      ? path.join(home, 'NuGet', 'NuGet.Config')
      : path.join(home, '.nuget', 'NuGet', 'NuGet.Config');
    const text = await fs.readFile(user, 'utf8');
    assert.ok(text.includes(`<add key="contoso" value="${URL1}" />`));
    assert.ok(text.includes(TOKEN));
  });

test('an invalid feed is rejected before any command runs', async () => {
  const { calls, runTool } = fake([]);
  await assert.rejects(configureNuget({
    configFile,
    feeds: [{ name: 'one', url: URL1 }, { name: 'two', url: 'http://example.com/index.json' }],
    token: TOKEN,
    runTool,
  }));
  await assert.rejects(configureNuget({
    configFile, feeds: [{ name: '', url: URL1 }], token: TOKEN, runTool,
  }));
  assert.equal(calls.length, 0);
  await assert.rejects(fs.access(configFile));
});

test('add carries the credential flags and the config file', async () => {
  const { calls, runTool } = fake([]);
  await configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN, runTool });
  const args = calls[0].args;
  const after = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(after('--username'), 'azure-artifacts-auth');
  assert.equal(after('--password'), TOKEN);
  assert.ok(args.includes('--store-password-in-clear-text'));
  assert.equal(after('--configfile'), configFile);
});

const posix = { skip: !hasDotnet || process.platform === 'win32' };

test('a new config file is owner-only', posix, async () => {
  await configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN });
  assert.equal((await fs.stat(configFile)).mode & 0o777, 0o600);
});

test('an existing 0644 config file ends owner-only', posix, async () => {
  await fs.mkdir(path.dirname(configFile), { recursive: true });
  await fs.writeFile(configFile, '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n</configuration>\n');
  await fs.chmod(configFile, 0o644);
  await configureNuget({ configFile, feeds: [{ name: 'contoso', url: URL1 }], token: TOKEN });
  assert.equal((await fs.stat(configFile)).mode & 0o777, 0o600);
});

test('the config is owner-only even when a later feed fails',
  { skip: process.platform === 'win32' }, async () => {
    await fs.mkdir(path.dirname(configFile), { recursive: true });
    await fs.writeFile(configFile, '<configuration>\n</configuration>\n');
    const results = [
      { code: 0, stdout: '', stderr: '' },
      { code: 1, stdout: 'no', stderr: '' },
      { code: 1, stdout: 'no', stderr: '' },
    ];
    let call = 0;
    // Like dotnet rewriting the file with default modes: the successful first add leaves it 0644,
    // after the chmod before the loop, so only the chmod in `finally` can make it 0600 again.
    const runTool = async () => {
      const result = results[call];
      call += 1;
      if (call === 1) await fs.chmod(configFile, 0o644);
      return result;
    };
    await assert.rejects(configureNuget({
      configFile,
      feeds: [{ name: 'one', url: URL1 }, { name: 'two', url: URL2 }],
      token: TOKEN,
      runTool,
    }));
    assert.equal((await fs.stat(configFile)).mode & 0o777, 0o600);
  });
