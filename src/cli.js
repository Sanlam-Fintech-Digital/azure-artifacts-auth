import { readFileSync } from 'node:fs';
import os from 'node:os';
import { parseLoginArgs } from './args.js';
import { UsageError } from './errors.js';
import { getAzureDevOpsToken } from './token.js';
import { configureNpm } from './npm-writer.js';
import { configureNuget } from './nuget-writer.js';
import { runTool as defaultRunTool } from './run.js';
import { redact } from './redact.js';

const USAGE = `Usage: azure-artifacts-auth <command> [options]

Commands:
  login    Sign in to Azure Artifacts with the job's OIDC token and configure npm and NuGet.

Options for login:
  --client-id <id>              Entra app (client) id. Falls back to AZURE_CLIENT_ID.
  --tenant-id <id>              Entra tenant id. Falls back to AZURE_TENANT_ID.
  --npm-feed <url>              An npm registry URL. Repeatable.
  --nuget-feed <name>=<url>     A NuGet source name and its v3 index URL. Repeatable.
  --npmrc <path>                npm user config to write. Default ~/.npmrc.
  --nuget-config <path>         NuGet config to write. Default: the user-level NuGet config.
  --npm-auth basic|bearer       How npm sends the token. Default basic.

Global options:
  -h, --help                    Show this help.
  --version                     Show the version.

At least one feed is required.
`;

async function login(argv, io) {
  const env = io.env ?? process.env;
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const fetch = io.fetch ?? globalThis.fetch;
  const runTool = io.runTool ?? defaultRunTool;
  const getToken = io.getToken ?? getAzureDevOpsToken;
  let token;
  try {
    const options = parseLoginArgs(argv, env, io.homedir ?? os.homedir());
    for (const notice of options.notices) stderr.write(`${notice}\n`);
    token = await getToken({
      clientId: options.clientId,
      tenantId: options.tenantId,
      env,
      fetch,
    });
    if (env.GITHUB_ACTIONS === 'true') {
      stdout.write(`::add-mask::${token}\n`);
      // npm's _password holds the base64 form, so mask that too.
      stdout.write(`::add-mask::${Buffer.from(token, 'utf8').toString('base64')}\n`);
    }
    if (options.npmFeeds.length > 0) {
      const { warnings } = await configureNpm({
        npmrc: options.npmrc,
        feeds: options.npmFeeds,
        token,
        auth: options.npmAuth,
        runTool,
      });
      for (const warning of warnings) stderr.write(`${warning}\n`);
      for (const url of options.npmFeeds) stdout.write(`Configured npm feed ${url}\n`);
    }
    if (options.nugetFeeds.length > 0) {
      await configureNuget({
        configFile: options.nugetConfig,
        feeds: options.nugetFeeds,
        token,
        runTool,
      });
      for (const feed of options.nugetFeeds) {
        stdout.write(`Configured NuGet feed ${feed.name} (${feed.url})\n`);
      }
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      stderr.write(`${error.message} Run azure-artifacts-auth --help.\n`);
      return 2;
    }
    const message = error instanceof Error ? error.message : String(error);
    stderr.write(`azure-artifacts-auth: ${redact(message, token ? [token] : [])}\n`);
    return 1;
  }
}

/**
 * @param {string[]} argv
 * @param {{ env?: object, stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown },
 *   fetch?: typeof fetch, runTool?: Function, getToken?: typeof getAzureDevOpsToken, homedir?: string }} [io]
 * @returns {Promise<number>} The exit code.
 */
export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;

  const [first, ...rest] = argv;
  if (first === 'login' && !rest.includes('--help') && !rest.includes('-h')) {
    return login(rest, io);
  }
  if (first === undefined || first === '--help' || first === '-h' || first === 'login') {
    stdout.write(USAGE);
    return 0;
  }
  if (first === '--version') {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    stdout.write(`${pkg.version}\n`);
    return 0;
  }
  stderr.write(`Unknown command "${first}". Run azure-artifacts-auth --help.\n`);
  return 2;
}
