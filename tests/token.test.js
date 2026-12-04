import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAzureDevOpsToken, AZURE_DEVOPS_SCOPE } from '../src/token.js';
import { AuthError } from '../src/errors.js';

const claims = { sub: 'repo:contoso/app:ref:refs/heads/main', aud: 'api://AzureADTokenExchange', iss: 'https://token.example.invalid' };
const jwt = `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const env = {
  GITHUB_ACTIONS: 'true',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.invalid/token?api-version=2.0',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-secret',
};
const base = { clientId: 'client-1', tenantId: '00000000-0000-0000-0000-000000000000' };

function fakeFetch(entraResponse) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith('https://example.invalid')) {
      return new Response(JSON.stringify({ value: jwt }), { status: 200 });
    }
    return entraResponse();
  };
  return { fetch, calls };
}

test('outside GitHub Actions it says it only runs there', async () => {
  await assert.rejects(
    getAzureDevOpsToken({ ...base, env: {}, fetch: async () => assert.fail('no call') }),
    (e) => e instanceof AuthError && /GitHub Actions only/.test(e.message),
  );
});

test('returns the access token and asks for the Azure DevOps scope', async () => {
  const { fetch, calls } = fakeFetch(() => new Response(JSON.stringify({ access_token: 'at-1' }), { status: 200 }));
  assert.equal(await getAzureDevOpsToken({ ...base, env, fetch }), 'at-1');
  const form = new URLSearchParams(calls[1].init.body);
  assert.equal(form.get('scope'), AZURE_DEVOPS_SCOPE);
  assert.equal(form.get('client_assertion'), jwt);
});

test('an Entra rejection ends with the sub, aud and iss of the GitHub token', async () => {
  const { fetch } = fakeFetch(
    () => new Response(JSON.stringify({ error: 'invalid_client', error_description: 'AADSTS70021: nope\r\nTrace' }), { status: 401 }),
  );
  await assert.rejects(getAzureDevOpsToken({ ...base, env, fetch }), (e) => {
    assert.ok(e.message.endsWith(
      'AADSTS70021: nope The GitHub token had sub=repo:contoso/app:ref:refs/heads/main, aud=api://AzureADTokenExchange, iss=https://token.example.invalid.',
    ));
    assert.doesNotMatch(e.message, new RegExp(jwt.replace(/\./g, '\\.')));
    return true;
  });
});
