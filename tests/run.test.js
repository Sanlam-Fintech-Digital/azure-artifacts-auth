import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool, npmInvocation } from '../src/run.js';

test('collects output and resolves with a non-zero code', async () => {
  const result = await runTool(process.execPath, [
    '-e',
    'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)',
  ]);
  assert.deepEqual(result, { code: 3, stdout: 'out', stderr: 'err' });
});

test('rejects when the command is not found', async () => {
  await assert.rejects(runTool('definitely-not-a-command-xyz', []), /was not found/);
});

test('passes shell metacharacters through literally', async () => {
  const arg = '"; echo hacked';
  const result = await runTool(process.execPath, [
    '-e',
    'process.stdout.write(process.argv[1])',
    arg,
  ]);
  assert.equal(result.stdout, arg);
});

test('npmInvocation on linux is plain npm', () => {
  assert.deepEqual(npmInvocation('linux'), { command: 'npm', prefixArgs: [] });
});

test('npmInvocation on win32 runs npm-cli.js with node', () => {
  const inv = npmInvocation('win32', 'C:\\node\\node.exe');
  assert.equal(inv.command, 'C:\\node\\node.exe');
  assert.equal(inv.prefixArgs.length, 1);
  assert.ok(inv.prefixArgs[0].endsWith('npm-cli.js'));
});

test('npmInvocation on win32 uses npm_execpath when it is npm-cli.js', () => {
  const env = { npm_execpath: 'C:\\tools\\npm\\bin\\npm-cli.js' };
  assert.deepEqual(npmInvocation('win32', 'C:\\node\\node.exe', env), {
    command: 'C:\\node\\node.exe',
    prefixArgs: ['C:\\tools\\npm\\bin\\npm-cli.js'],
  });
});

test('npmInvocation on win32 uses the npm-cli.js next to an npx-cli.js npm_execpath', () => {
  const env = { npm_execpath: 'C:\\tools\\npm\\bin\\npx-cli.js' };
  assert.deepEqual(npmInvocation('win32', 'C:\\node\\node.exe', env).prefixArgs, ['C:\\tools\\npm\\bin\\npm-cli.js']);
});

test('npmInvocation on win32 falls back to the npm bundled with node', () => {
  const bundled = ['C:\\node\\node_modules\\npm\\bin\\npm-cli.js'];
  for (const env of [{}, { npm_execpath: 'C:\\tools\\pnpm\\bin\\pnpm.cjs' }]) {
    assert.deepEqual(npmInvocation('win32', 'C:\\node\\node.exe', env).prefixArgs, bundled);
  }
});

test('npmInvocation on linux ignores npm_execpath', () => {
  assert.deepEqual(npmInvocation('linux', '/usr/bin/node', { npm_execpath: '/x/npm-cli.js' }), {
    command: 'npm', prefixArgs: [],
  });
});
