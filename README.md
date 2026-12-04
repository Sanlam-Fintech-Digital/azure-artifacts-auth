# azure-artifacts-auth

Sign a GitHub Actions job in to Azure Artifacts over OIDC and configure npm and NuGet, with one
`npx` command. No dependencies.

The command asks GitHub for the job's OIDC token, exchanges it with Microsoft Entra for an Azure
DevOps access token, and writes that token into npm config, NuGet config or both, for the Azure
Artifacts feeds you name. It needs no Azure CLI, no `azure/login` and no `jq`, and there is no standing
credential to store or rotate: the token comes from a federated credential on an Entra app you
control, and it lasts about an hour. That short-lived token is written into the npm and NuGet config
files, so treat those files as secrets until the job ends (see [Security](#security)).

Run it before the job installs anything else from those feeds.

## Usage

```yaml
jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write # required: lets the job ask GitHub for its OIDC token
    steps:
      - uses: actions/checkout@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version: 24
      - name: Sign in to Azure Artifacts
        env:
          # Secrets, so GitHub masks them in the log (see "Setting up the Entra app").
          CLIENT_ID: ${{ secrets.AZURE_ARTIFACTS_CLIENT_ID }}
          TENANT_ID: ${{ secrets.AZURE_ARTIFACTS_TENANT_ID }}
        run: |
          npx -y @sanlam-fintech-digital/azure-artifacts-auth@<exact-version> login \
            --client-id "$CLIENT_ID" --tenant-id "$TENANT_ID" \
            --npm-feed https://pkgs.dev.azure.com/<org>/_packaging/<feed>/npm/registry/ \
            --nuget-feed <name>=https://pkgs.dev.azure.com/<org>/_packaging/<feed>/nuget/v3/index.json
      - run: npm ci
```

Pin an exact version. The job needs `permissions: id-token: write`; without it the command fails
and says so.

If the job's `.npmrc` already maps the package's scope to a registry the job cannot read yet (for
example the Azure Artifacts feed this command is about to sign in to), point the scope at a
registry it can read on the `npx` line. `--registry` alone does not override a scope mapping.

```sh
npx -y --@sanlam-fintech-digital:registry=https://registry.npmjs.org/ \
  @sanlam-fintech-digital/azure-artifacts-auth@<exact-version> login ...
```

Requirements: Node 22 or later, and `dotnet` only when a NuGet feed is given.

### `login`

| Flag | Meaning |
|---|---|
| `--client-id <id>` | Entra app (client) id. Falls back to `AZURE_CLIENT_ID`, and says so. |
| `--tenant-id <id>` | Entra tenant id. Falls back to `AZURE_TENANT_ID`, and says so. |
| `--npm-feed <url>` | An npm registry URL. Repeatable. |
| `--nuget-feed <name>=<url>` | A NuGet source name and its v3 index URL. Repeatable. |
| `--npmrc <path>` | npm user config to write. Default: `npm_config_userconfig` or `NPM_CONFIG_USERCONFIG` when set, otherwise `~/.npmrc`. |
| `--nuget-config <path>` | NuGet config to write. Default: the user-level NuGet config, so the token is not written into a workspace where it could be committed or uploaded. |
| `--npm-auth basic\|bearer` | How npm sends the token. Default `basic` (`username` and `_password`), which Azure Artifacts accepts for Entra access tokens and for PATs. `bearer` writes `_authToken`. |
| `-h`, `--help` | Show the help. |
| `--version` | Show the version. |

- At least one feed is required. There are no default feeds.
- Feed URLs must be `https` and must not contain a user name or password, a query or a fragment.
  The error for a bad URL does not repeat it. An npm feed URL without a trailing slash is given one, because
  npm finds no credentials for the registry otherwise.
- A re-run replaces the entries it wrote before instead of adding duplicates. `always-auth` is
  never written; a top-level `always-auth` line is left alone, with a warning.
- On success the command prints one line per feed configured, and nothing else.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Every feed was configured, or help or the version was shown. |
| `1` | The sign-in or a config write failed. The message says why. |
| `2` | Usage error: an unknown command, a missing value, an unknown flag or a malformed `--nuget-feed`. |

## Setting up the Entra app

Do this once for each identity, for example one that reads the feeds and one that publishes.

1. Create an app registration in Microsoft Entra ID. Its application (client) id and the
   directory (tenant) id are the `--client-id` and `--tenant-id` values. Keep them out of the workflow
   file. In a public repository, keep them and the feed URLs in secrets rather than variables:
   GitHub prints variables in the job log, which is public, and masks only secrets.
2. Under **Certificates & secrets > Federated credentials**, add a credential for GitHub Actions:
   - Issuer: `https://token.actions.githubusercontent.com`
   - Audience: `api://AzureADTokenExchange`
   - Subject: `repo:<owner>/<repo>:ref:refs/heads/<branch>` for a job on a branch,
     `repo:<owner>/<repo>:environment:<name>` for a job that runs in a GitHub environment, or
     `repo:<owner>/<repo>:pull_request` for a job on a pull request.

   No client secret is needed. An organisation can customise the subject format, for example to
   use owner and repository ids instead of names; when the sign-in fails, the command prints the
   `sub` the job sent, and that is the value to use.

   An environment subject does not restrict the branch: any branch allowed to deploy to the
   environment gets the identity. For an identity that publishes, restrict the environment's
   deployment branches (for example to `main` and `release/*`) and protect those branches.
3. Add the app to the Azure DevOps organisation (**Organization settings > Users**), then give it
   a role on each feed in **Feed settings > Permissions**: Feed Reader to read, Feed and Upstream
   Reader (Collaborator) to also save packages from upstream sources, Feed Publisher
   (Contributor) to publish.

When Entra rejects the sign-in, the error shows its `AADSTS` code (for example `AADSTS70021`, no
matching federated credential) together with the `sub`, `aud` and `iss` claims of the job's GitHub
token. Compare `sub` with the federated credential's subject.

## Security

- **Masking.** On GitHub Actions the command writes `::add-mask::<token>` before anything else,
  then the same for the token's base64 form, which npm's `_password` holds, so the runner hides
  both in every later log line.
- **Redaction.** The command never prints the token. Every error message, including the output of
  `npm` and `dotnet` when they fail, has the token replaced with `***`.
- **Token in process arguments.** The token is passed to `npm config` and `dotnet nuget` as an
  argument, so it is visible in the process list for the moment they run. That is the same as
  those tools' own documented usage.
- **NuGet stores it in clear text.** `dotnet nuget` is run with `--store-password-in-clear-text`,
  because encrypted passwords only work on Windows. By default the token goes into the user-level
  NuGet config, outside the workspace: `dotnet` is run from an empty temporary directory, so a
  `nuget.config` in the checkout cannot pull the token into itself. On Linux and macOS a config
  given with `--nuget-config` is kept owner-only (mode 0600, and 0700 for a directory the command
  creates); keep it outside the workspace too.
- **Credentials in a repository's own `nuget.config`.** At restore, NuGet reads the config files
  closest to the project first, so credentials for the same source name in a repository's
  `nuget.config` take precedence over the ones this command writes. Remove them from the
  repository's file and keep only the source there.
- **npm config.** With `basic`, the token is stored base64-encoded in `_password`, which is not
  encryption. Keep the npm config outside the workspace, as the default `~/.npmrc` is. `npm` is
  run with `--location=user` from an empty temporary directory, so neither a project `.npmrc` nor
  `npm_config_location=project` can send the token into the checkout.
- **No shell.** `npm` and `dotnet` are started with an argument array and no shell.
- The token lasts about an hour and is not refreshed.

## Library

```js
import {
  getAzureDevOpsToken,
  AZURE_DEVOPS_SCOPE,
  configureNpm,
  setNpmScopeRegistry,
  configureNuget,
  normaliseNpmFeedUrl,
  UsageError,
  AuthError,
} from '@sanlam-fintech-digital/azure-artifacts-auth';
```

```ts
getAzureDevOpsToken(options: {
  clientId: string;
  tenantId: string;
  env?: Record<string, string | undefined>; // default process.env
  fetch?: typeof fetch;                    // default globalThis.fetch
}): Promise<string>

AZURE_DEVOPS_SCOPE: '499b84ac-1321-427f-aa17-267ca6975798/.default'

configureNpm(options: {
  npmrc: string;
  feeds: string[];
  token: string;
  auth?: 'basic' | 'bearer'; // default 'basic'
  runTool?: Function;
}): Promise<{ warnings: string[] }>

setNpmScopeRegistry(options: {
  npmrc: string;
  scope: string; // with or without the leading @
  url: string;
  runTool?: Function;
}): Promise<void>

configureNuget(options: {
  configFile?: string; // default: the user-level NuGet config
  feeds: { name: string; url: string }[];
  token: string;
  runTool?: Function;
}): Promise<void>

normaliseNpmFeedUrl(url: string): string

class UsageError extends Error {} // bad arguments or feed URLs (the CLI's exit code 2)
class AuthError extends Error {}  // the sign-in failed (the CLI's exit code 1)
```

`getAzureDevOpsToken` only supports GitHub Actions for now and fails elsewhere. The writers take a
token and do not care where it came from, so a PAT works too. `setNpmScopeRegistry` writes
`@<scope>:registry=<url>`; the CLI does not use it.

## Development

```sh
npm test
```

The tests use `node:test` and need no install. The writer tests run the real `npm` and `dotnet`
against temporary files; the `dotnet` tests are skipped when it is not installed.
