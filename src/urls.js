import { UsageError } from './errors.js';

function parseHttps(url, what) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new UsageError(`${what} must be an https URL: ${url}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new UsageError(`${what} must be an https URL: ${url}`);
  }
  return parsed;
}

/** Validate an npm feed URL and make sure its path ends in a slash. */
export function normaliseNpmFeedUrl(url) {
  const parsed = parseHttps(url, 'npm feed URL');
  if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
  return parsed.href;
}

/** Validate a NuGet feed URL (https only) and return it unchanged. */
export function validateNugetFeedUrl(url) {
  parseHttps(url, 'NuGet feed URL');
  return url;
}

/** npm's "nerf dart" for a registry URL: `//<host><pathname>`. */
export function nerfDart(registryUrl) {
  const { host, pathname } = new URL(registryUrl);
  return `//${host}${pathname}`;
}

/** The host-level nerf dart: `//<host>/`. */
export function hostNerfDart(registryUrl) {
  return `//${new URL(registryUrl).host}/`;
}
