import { AuthError } from './errors.js';

/**
 * Host of a URL, never its path or query (a query can carry a token).
 * @param {string | URL} url
 */
export function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return 'an unparseable URL';
  }
}

/**
 * Call fetch and turn a network failure into an AuthError that names only the host.
 * @param {typeof globalThis.fetch} fetch
 * @param {string | URL} url
 * @param {RequestInit} init
 * @param {string} what
 */
export async function send(fetch, url, init, what) {
  try {
    return await fetch(url, init);
  } catch {
    throw new AuthError(`${what} could not reach ${hostOf(url)}.`);
  }
}

/**
 * Parse a response body as JSON. Never puts the body in an error.
 * @param {Response} response
 * @param {string} what
 * @param {string | URL} [url] the request URL, used for the host when the response carries none
 * @returns {Promise<any>}
 */
export async function readJson(response, what, url) {
  const host = hostOf(response.url || url || '');
  let parsed;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    parsed = undefined;
  }
  if (parsed === null || typeof parsed !== 'object') {
    throw new AuthError(
      `${what} returned HTTP ${response.status} from ${host} with a body that is not JSON.`,
    );
  }
  return parsed;
}
