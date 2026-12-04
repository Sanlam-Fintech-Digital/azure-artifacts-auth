import { AuthError } from './errors.js';
import { hostOf, readJson, send } from './http.js';

/**
 * Ask GitHub Actions for the job's OIDC token.
 * @param {{ env: Record<string, string | undefined>, fetch?: typeof globalThis.fetch, audience?: string }} options
 * @returns {Promise<string>}
 */
export async function getGitHubOidcToken({
  env,
  fetch = globalThis.fetch,
  audience = 'api://AzureADTokenExchange',
}) {
  const base = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!base || !requestToken) {
    throw new AuthError(
      'The GitHub OIDC token is not available. Give the job permissions: id-token: write.',
    );
  }
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new AuthError('The GitHub OIDC request URL is not a valid URL.');
  }
  url.searchParams.set('audience', audience);
  const host = hostOf(url);
  const response = await send(
    fetch,
    url,
    { headers: { authorization: `Bearer ${requestToken}`, accept: 'application/json' } },
    'The GitHub OIDC token request',
  );
  if (!response.ok) {
    throw new AuthError(`The GitHub OIDC token request failed with HTTP ${response.status} from ${host}.`);
  }
  const body = await readJson(response, 'The GitHub OIDC token request', url);
  if (typeof body.value !== 'string' || body.value === '') {
    throw new AuthError(`The GitHub OIDC token response from ${host} has no token.`);
  }
  return body.value;
}

/**
 * Decode a JWT's claims without verifying it. Returns {} on anything malformed.
 * @param {string} jwt
 * @returns {Record<string, unknown>}
 */
export function decodeJwtClaims(jwt) {
  try {
    const payload = String(jwt).split('.')[1];
    if (!payload) return {};
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims !== null && typeof claims === 'object' && !Array.isArray(claims) ? claims : {};
  } catch {
    return {};
  }
}
