import fs from 'node:fs/promises';
import { normaliseNpmFeedUrl, nerfDart, hostNerfDart } from './urls.js';
import { runTool as defaultRunTool, npmInvocation } from './run.js';
import { redact } from './redact.js';

const USERNAME = 'azure-artifacts-auth';

async function runNpm(runTool, subcommand, npmrc, items, secrets) {
  const { command, prefixArgs } = npmInvocation();
  const result = await runTool(command, [
    ...prefixArgs, 'config', subcommand, '--userconfig', npmrc, ...items,
  ]);
  if (result.code !== 0) {
    const detail = redact(result.stderr.trim(), secrets);
    throw new Error(`npm config ${subcommand} failed: ${detail}`);
  }
}

async function topLevelAlwaysAuth(npmrc) {
  let text;
  try {
    text = await fs.readFile(npmrc, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  return /^\s*always-auth\s*=/m.test(text);
}

/**
 * Write feed credentials into an npm config file through `npm config`.
 * `always-auth` is never written.
 * @param {{ npmrc: string, feeds: string[], token: string, auth?: 'basic' | 'bearer', runTool?: Function }} options
 * @returns {Promise<{ warnings: string[] }>}
 */
export async function configureNpm({ npmrc, feeds, token, auth = 'basic', runTool = defaultRunTool }) {
  const warnings = [];
  if (await topLevelAlwaysAuth(npmrc)) {
    warnings.push(`${npmrc} has a top-level always-auth setting, which npm no longer supports. Remove it.`);
  }
  const secrets = [token];
  const password = Buffer.from(token, 'utf8').toString('base64');
  for (const feed of feeds) {
    const url = normaliseNpmFeedUrl(feed);
    const nerf = nerfDart(url);
    const pairs = auth === 'bearer'
      ? [`${nerf}:_authToken=${token}`]
      : [`${nerf}:username=${USERNAME}`, `${nerf}:_password=${password}`];
    const stale = auth === 'bearer'
      ? [`${nerf}:username`, `${nerf}:_password`]
      : [`${nerf}:_authToken`];
    stale.push(`${nerf}:always-auth`, `${nerf}:email`, `${hostNerfDart(url)}:always-auth`);
    await runNpm(runTool, 'set', npmrc, pairs, secrets);
    await runNpm(runTool, 'delete', npmrc, stale, secrets);
  }
  return { warnings };
}

/**
 * Point an npm scope at a registry.
 * @param {{ npmrc: string, scope: string, url: string, runTool?: Function }} options
 * @returns {Promise<void>}
 */
export async function setNpmScopeRegistry({ npmrc, scope, url, runTool = defaultRunTool }) {
  const name = scope.startsWith('@') ? scope : `@${scope}`;
  await runNpm(runTool, 'set', npmrc, [`${name}:registry=${normaliseNpmFeedUrl(url)}`], []);
}
