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

const TIMEOUT_MS = 30_000;

/** Why a fetch failed, in a form safe to print: a timeout, or a cause code such as ENOTFOUND. */
function reason(error) {
  if (error?.name === 'TimeoutError' || error?.cause?.name === 'TimeoutError') {
    return `timed out after ${TIMEOUT_MS / 1000}s`;
  }
  const code = error?.cause?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : undefined;
}

/**
 * Call fetch with a 30-second timeout and turn a network failure into an AuthError that names
 * only the host and why, never the path or query.
 * @param {typeof globalThis.fetch} fetch
 * @param {string | URL} url
 * @param {RequestInit} init
 * @param {string} what
 */
export async function send(fetch, url, init, what) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const why = reason(error);
    throw new AuthError(`${what} could not reach ${hostOf(url)}${why ? ` (${why})` : ''}.`);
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
