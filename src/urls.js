import { UsageError } from './errors.js';

function parseHttps(url, what) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new UsageError(`${what} must be an https URL: ${url}`);
  }
  // Checked first, and never echoed: the URL itself would print the credentials.
  if (parsed.username !== '' || parsed.password !== '') {
    throw new UsageError(`${what} must not contain credentials. Remove the user name and password from it.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new UsageError(`${what} must be an https URL: ${url}`);
  }
  return parsed;
}

/** Validate an npm feed URL (https, no credentials, no query or fragment) and make sure its path ends in a slash. */
export function normaliseNpmFeedUrl(url) {
  const parsed = parseHttps(url, 'npm feed URL');
  // npm matches credentials to a registry by host and path, so a query or a fragment has no use,
  // and it may carry a secret: name only the host and path.
  if (/[?#]/.test(parsed.href)) {
    throw new UsageError(
      `npm feed URL must not have a query or a fragment: ${parsed.origin}${parsed.pathname}`,
    );
  }
  if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
  return parsed.href;
}

/** Validate a NuGet feed URL (https, no credentials) and return it unchanged. */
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
