import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../.github/scripts/mask-feed-details.sh', import.meta.url));
const skip = process.platform === 'win32' ? 'the workflows run this script on Linux only' : false;

function masks(...values) {
  const result = spawnSync('bash', [script, ...values], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return new Set(result.stdout.split('\n').filter(Boolean).map((line) => {
    assert.match(line, /^::add-mask::/);
    return line.slice('::add-mask::'.length);
  }));
}

test('masks a feed URL whole and its organisation, project and feed names', { skip }, () => {
  const url = 'https://pkgs.dev.azure.com/Contoso/Project/_packaging/MyFeed/npm/registry/';
  const found = masks(url);
  for (const value of [url, url.toLowerCase(), 'Contoso', 'contoso', 'Project', 'MyFeed', 'myfeed']) {
    assert.ok(found.has(value), value);
  }
  for (const generic of ['pkgs.dev.azure.com', '_packaging', 'npm', 'registry']) {
    assert.ok(!found.has(generic), generic);
  }
});

test('masks the parts of an upper-case HTTPS URL too', { skip }, () => {
  const found = masks('HTTPS://pkgs.dev.azure.com/Contoso/_packaging/MyFeed/npm/registry/');
  for (const value of ['Contoso', 'MyFeed']) assert.ok(found.has(value), value);
  const named = masks('Source=HTTPS://pkgs.dev.azure.com/Fabrikam/_packaging/Other/nuget/v3/index.json');
  for (const value of ['Source', 'Fabrikam', 'Other']) assert.ok(named.has(value), value);
});

test('masks NuGet source names and the organisation of a visualstudio.com host', { skip }, () => {
  const found = masks(
    'first=https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json\r\n\n'
      + '  second=https://fabrikam.pkgs.visualstudio.com/_packaging/other/nuget/v3/index.json  ',
  );
  for (const value of ['first', 'second', 'contoso', 'feed', 'fabrikam', 'other']) {
    assert.ok(found.has(value), value);
  }
  assert.ok(!found.has('fabrikam.pkgs.visualstudio.com'));
});

test('masks package ids in lower case, and leaves parts shorter than three characters alone', { skip }, () => {
  const found = masks('Contoso.Package', 'ab=https://pkgs.dev.azure.com/xy/_packaging/feed/nuget/v3/index.json', '');
  assert.ok(found.has('Contoso.Package'));
  assert.ok(found.has('contoso.package'));
  assert.ok(!found.has('ab'));
  assert.ok(!found.has('xy'));
  assert.ok(found.has('feed'));
});
