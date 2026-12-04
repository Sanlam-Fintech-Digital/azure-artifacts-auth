import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exchangeFederatedToken } from '../src/entra.js';
import { AuthError } from '../src/errors.js';

const tenantId = '00000000-0000-0000-0000-000000000000';
const options = { tenantId, clientId: 'client-1', assertion: 'assertion.jwt.x', scope: 'scope/.default' };

test('posts the federated assertion and returns the access token', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ access_token: 'at-123' }), { status: 200 });
  };
  assert.equal(await exchangeFederatedToken({ ...options, fetch }), 'at-123');
  assert.equal(calls[0].url, `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(calls[0].init.headers.accept, 'application/json');
  const form = new URLSearchParams(calls[0].init.body);
  assert.deepEqual(Object.fromEntries(form), {
    grant_type: 'client_credentials',
    client_id: 'client-1',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: 'assertion.jwt.x',
    scope: 'scope/.default',
  });
});

test('an Entra error shows the error and the first description line only', async () => {
  const fetch = async () =>
    new Response(
      JSON.stringify({
        error: 'invalid_client',
        error_description: 'AADSTS70021: No matching federated identity record found\r\nTrace ID: abc',
      }),
      { status: 401 },
    );
  await assert.rejects(exchangeFederatedToken({ ...options, fetch }), (e) => {
    assert.ok(e instanceof AuthError);
    assert.equal(
      e.message,
      'Entra rejected the sign-in: invalid_client: AADSTS70021: No matching federated identity record found',
    );
    return true;
  });
});

test('a non-JSON response names status and host, not the body or assertion', async () => {
  const fetch = async () => new Response('<html>assertion.jwt.x</html>', { status: 502 });
  await assert.rejects(exchangeFederatedToken({ ...options, fetch }), (e) => {
    assert.match(e.message, /HTTP 502 from login\.microsoftonline\.com/);
    assert.doesNotMatch(e.message, /html|assertion\.jwt/);
    return true;
  });
});

test('a network failure names the host only', async () => {
  const fetch = async () => {
    throw new TypeError('boom assertion.jwt.x');
  };
  await assert.rejects(exchangeFederatedToken({ ...options, fetch }), (e) => {
    assert.match(e.message, /login\.microsoftonline\.com/);
    assert.doesNotMatch(e.message, /boom|assertion\.jwt/);
    return true;
  });
});

test('a 200 without an access token fails', async () => {
  const fetch = async () => new Response('{}', { status: 200 });
  await assert.rejects(exchangeFederatedToken({ ...options, fetch }), /without an access token/);
});

test('an Entra error that echoes the assertion has it redacted', async () => {
  const fetch = async () =>
    new Response(
      JSON.stringify({ error: 'invalid_assertion assertion.jwt.x', error_description: 'bad: assertion.jwt.x' }),
      { status: 400 },
    );
  await assert.rejects(exchangeFederatedToken({ ...options, fetch }), (e) => {
    assert.ok(e instanceof AuthError);
    assert.ok(!e.message.includes('assertion.jwt.x'), e.message);
    assert.match(e.message, /\*\*\*/);
    return true;
  });
});
