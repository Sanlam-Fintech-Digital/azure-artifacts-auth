import { AuthError } from './errors.js';
import { hostOf, readJson, send } from './http.js';
import { redact } from './redact.js';

/**
 * Exchange a federated assertion for an access token (client credentials).
 * @param {{ tenantId: string, clientId: string, assertion: string, scope: string, fetch?: typeof globalThis.fetch }} options
 * @returns {Promise<string>}
 */
export async function exchangeFederatedToken({
  tenantId,
  clientId,
  assertion,
  scope,
  fetch = globalThis.fetch,
}) {
  const url = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: assertion,
    scope,
  });
  const response = await send(
    fetch,
    url,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
    },
    'The Entra token request',
  );
  const json = await readJson(response, 'The Entra token request', url);
  if (typeof json.error === 'string') {
    const firstLine = String(json.error_description ?? '').split(/\r?\n/)[0].trim();
    // The response is untrusted text and could echo the assertion, which is a credential too.
    throw new AuthError(
      redact(`Entra rejected the sign-in: ${json.error}${firstLine ? `: ${firstLine}` : ''}`, [assertion]),
    );
  }
  if (!response.ok || typeof json.access_token !== 'string' || json.access_token === '') {
    throw new AuthError(
      `The Entra token request returned HTTP ${response.status} from ${hostOf(url)} without an access token.`,
    );
  }
  return json.access_token;
}
