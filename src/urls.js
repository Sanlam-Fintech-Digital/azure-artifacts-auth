import { UsageError } from './errors.js';

// None of these errors repeat the URL: it may carry a secret in its user info, path or query.
function parseHttps(url, what) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new UsageError(`${what} must be an https URL, and this one could not be parsed.`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new UsageError(`${what} must not contain credentials. Remove the user name and password from it.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new UsageError(`${what} must be an https URL, not ${parsed.protocol}`);
  }
  // A feed URL has no use for a query or a fragment, and either may carry a secret.
  if (/[?#]/.test(parsed.href)) {
    throw new UsageError(
      `${what} must not have a query or a fragment: ${parsed.origin}${parsed.pathname}`,
    );
  }
  return parsed;
}

/** Validate an npm feed URL (https, no credentials, no query or fragment) and make sure its path ends in a slash. */
export function normaliseNpmFeedUrl(url) {
  const parsed = parseHttps(url, 'npm feed URL');
  if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
  return parsed.href;
}

/** Validate a NuGet feed URL (https, no credentials, no query or fragment) and return it unchanged. */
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
