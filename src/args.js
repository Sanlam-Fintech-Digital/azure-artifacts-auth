import path from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError } from './errors.js';
import { normaliseNpmFeedUrl, validateNugetFeedUrl } from './urls.js';

/**
 * @typedef {object} LoginOptions
 * @property {string} clientId
 * @property {string} tenantId
 * @property {string[]} npmFeeds
 * @property {{ name: string, url: string }[]} nugetFeeds
 * @property {string} npmrc
 * @property {string | undefined} nugetConfig
 * @property {'basic' | 'bearer'} npmAuth
 * @property {string[]} notices
 */

/**
 * Parse the arguments of `login`.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {string} homedir
 * @returns {LoginOptions}
 */
export function parseLoginArgs(argv, env, homedir) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        'client-id': { type: 'string' },
        'tenant-id': { type: 'string' },
        'npm-feed': { type: 'string', multiple: true },
        'nuget-feed': { type: 'string', multiple: true },
        npmrc: { type: 'string' },
        'nuget-config': { type: 'string' },
        'npm-auth': { type: 'string' },
      },
    }));
  } catch (error) {
    throw new UsageError(error.message);
  }

  const notices = [];
  const fromEnv = (flag, name) => {
    if (values[flag]) return values[flag];
    if (env[name]) {
      notices.push(`Using ${name} from the environment.`);
      return env[name];
    }
    throw new UsageError(`--${flag} is required (or set ${name}).`);
  };
  const clientId = fromEnv('client-id', 'AZURE_CLIENT_ID');
  const tenantId = fromEnv('tenant-id', 'AZURE_TENANT_ID');

  const npmFeeds = (values['npm-feed'] ?? []).map(normaliseNpmFeedUrl);
  const nugetFeeds = (values['nuget-feed'] ?? []).map((spec) => {
    const eq = spec.indexOf('=');
    if (eq <= 0) {
      throw new UsageError(`--nuget-feed must be <name>=<url>: ${spec}`);
    }
    return { name: spec.slice(0, eq), url: validateNugetFeedUrl(spec.slice(eq + 1)) };
  });
  if (npmFeeds.length === 0 && nugetFeeds.length === 0) {
    throw new UsageError('At least one --npm-feed or --nuget-feed is required.');
  }

  const npmAuth = values['npm-auth'] ?? 'basic';
  if (npmAuth !== 'basic' && npmAuth !== 'bearer') {
    throw new UsageError(`--npm-auth must be basic or bearer: ${npmAuth}`);
  }

  const npmrc = values.npmrc
    ?? (env.npm_config_userconfig || env.NPM_CONFIG_USERCONFIG || path.join(homedir, '.npmrc'));

  return { clientId, tenantId, npmFeeds, nugetFeeds, npmrc, nugetConfig: values['nuget-config'], npmAuth, notices };
}
