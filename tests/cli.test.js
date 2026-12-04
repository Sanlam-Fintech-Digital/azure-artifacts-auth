import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { main } from '../src/cli.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));

function capture() {
  const out = [];
  const err = [];
  return {
    out,
    err,
    io: { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) } },
  };
}

test('--version prints the package version', async () => {
  const c = capture();
  assert.equal(await main(['--version'], c.io), 0);
  assert.equal(c.out.join(''), `${version}\n`);
});

test('--help and no arguments print usage and exit 0', async () => {
  for (const argv of [['--help'], ['-h'], []]) {
    const c = capture();
    assert.equal(await main(argv, c.io), 0);
    const text = c.out.join('');
    assert.match(text, /login/);
    assert.match(text, /--npm-feed/);
    assert.match(text, /--nuget-feed/);
    assert.match(text, /--npm-auth/);
  }
});

test('an unknown command is a usage error', async () => {
  const c = capture();
  assert.equal(await main(['frobnicate'], c.io), 2);
  assert.match(c.err.join(''), /Unknown command "frobnicate"\. Run azure-artifacts-auth --help\./);
  assert.equal(c.out.join(''), '');
});

test('the bin script prints the version', () => {
  const out = execFileSync(process.execPath, ['bin/azure-artifacts-auth.js', '--version'], {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
  });
  assert.equal(out, `${version}\n`);
});
