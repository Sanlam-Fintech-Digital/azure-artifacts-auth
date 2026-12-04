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
