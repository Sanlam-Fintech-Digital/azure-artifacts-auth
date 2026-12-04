import { readFileSync } from 'node:fs';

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

/**
 * @param {string[]} argv
 * @param {{ env?: object, stdout?: { write(s: string): unknown }, stderr?: { write(s: string): unknown },
 *   fetch?: typeof fetch, runTool?: Function, homedir?: () => string }} [io]
 * @returns {Promise<number>} The exit code.
 */
export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  // env, fetch, runTool and homedir are read from `io` once `login` exists (Task 7).

  const [first] = argv;
  if (first === undefined || first === '--help' || first === '-h') {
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
