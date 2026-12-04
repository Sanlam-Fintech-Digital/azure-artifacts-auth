import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getGitHubOidcToken, decodeJwtClaims } from '../src/github-oidc.js';
import { AuthError } from '../src/errors.js';

const env = {
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.invalid/token?api-version=2.0',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-secret',
};

test('requests the token with the audience and bearer header', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ value: 'the.jwt.value' }), { status: 200 });
  };
  assert.equal(await getGitHubOidcToken({ env, fetch }), 'the.jwt.value');
  assert.equal(
    calls[0].url,
    'https://example.invalid/token?api-version=2.0&audience=api%3A%2F%2FAzureADTokenExchange',
  );
  assert.equal(calls[0].init.headers.authorization, 'Bearer request-secret');
});

test('names id-token: write when the environment is missing', async () => {
  await assert.rejects(
    getGitHubOidcToken({ env: {}, fetch: async () => assert.fail('no call') }),
    (e) => e instanceof AuthError && /id-token: write/.test(e.message),
  );
});

test('a 500 names the status and host, not the body', async () => {
  const fetch = async () => new Response('<html>secret-page</html>', { status: 500 });
  await assert.rejects(getGitHubOidcToken({ env, fetch }), (e) => {
    assert.match(e.message, /HTTP 500/);
    assert.match(e.message, /example\.invalid/);
    assert.doesNotMatch(e.message, /html|secret-page|request-secret|api-version/);
    return true;
  });
});

test('a network failure names the host and no query', async () => {
  const fetch = async () => {
    throw new TypeError('fetch failed https://example.invalid/token?api-version=2.0 request-secret');
  };
  await assert.rejects(getGitHubOidcToken({ env, fetch }), (e) => {
    assert.ok(e instanceof AuthError);
    assert.match(e.message, /example\.invalid/);
    assert.doesNotMatch(e.message, /api-version|request-secret|\?/);
    return true;
  });
});

test('a non-JSON 200 does not leak the body', async () => {
  const fetch = async () => new Response('not json token-body', { status: 200 });
  await assert.rejects(getGitHubOidcToken({ env, fetch }), (e) => {
    assert.match(e.message, /not JSON/);
    assert.doesNotMatch(e.message, /token-body/);
    return true;
  });
});

test('decodeJwtClaims reads the payload', () => {
  const payload = Buffer.from(JSON.stringify({ sub: 'repo:contoso/app:ref:refs/heads/main' })).toString('base64url');
  assert.equal(decodeJwtClaims(`h.${payload}.sig`).sub, 'repo:contoso/app:ref:refs/heads/main');
});

test('decodeJwtClaims returns {} on garbage', () => {
  for (const input of ['garbage', '', 'a.!!!.c', 'a.bm90anNvbg.c', undefined, null, 42]) {
    assert.deepEqual(decodeJwtClaims(input), {});
  }
});
