# azure-artifacts-auth: sign a CI job in to Azure Artifacts with one `npx` line

**Status:** approved for implementation, 2026-12-04. The repository starts **internal**; it is
reviewed before it is made public.
**Date:** 2026-12-04.

## What it is

A small Node CLI and library, `@sanlam-fintech-digital/azure-artifacts-auth`, command
`azure-artifacts-auth`. In a GitHub Actions job it exchanges the job's OIDC token for an Azure
DevOps access token over plain HTTP, then writes that token into npm config, NuGet config or both,
for the Azure Artifacts feeds the caller names. It needs no Azure CLI, no `azure/login` and no
`jq`, and it needs no standing credential, in the caller's repository or anywhere else: the
token comes from federated trust between the caller's GitHub organisation and an Entra app the
caller controls. The token itself, which lasts about an hour, is written into the npm and NuGet
config files named below.

It exists so that a workflow in any GitHub organisation or enterprise can sign in to Azure
Artifacts with one pinned `npx` line, before it installs anything else from those feeds.

## Constraints

- **No dependencies at all**, dev dependencies included. Node built-ins and global `fetch` only.
  The package runs with `id-token: write` in other people's pipelines, and with no build step the
  published code is exactly the reviewed source.
- **Fully agnostic.** No organisation-specific names, ids, URLs or defaults anywhere in the repo.
  Every feed comes from the caller. See `AGENTS.md`.
- **Node 24 or later.** `package.json` declares `"engines": { "node": ">=24" }`. npm only warns
  about that, so the command checks `process.versions.node` before loading anything else and fails
  with the version it found and the minimum. The minimum was 22 until 0.2.0; it was raised because
  Node 22 leaves LTS on 2027-04-30. It follows the oldest Node still in LTS, not the newest.
- **No standing credentials**, in the repo or its release.
- **`dotnet` is only needed when a NuGet feed is given.** `npm` is always present, because `npx`
  needs it.

## Command

```sh
npx -y @sanlam-fintech-digital/azure-artifacts-auth@<exact-version> login \
  --client-id "$CLIENT_ID" --tenant-id "$TENANT_ID" \
  --npm-feed https://pkgs.dev.azure.com/<org>/_packaging/<feed>/npm/registry/ \
  --nuget-feed <name>=https://pkgs.dev.azure.com/<org>/_packaging/<feed>/nuget/v3/index.json
```

If the job's `.npmrc` already maps the package's scope to a registry the job cannot read yet (for
example the Azure Artifacts feed this command is about to sign in to), add
`--<scope>:registry=https://registry.npmjs.org/` to the `npx` line. `--registry` alone does not
override a scope mapping.

### `login`

| Flag | Meaning |
|---|---|
| `--client-id <id>` | Entra app (client) id. Falls back to `AZURE_CLIENT_ID`, and says so. |
| `--tenant-id <id>` | Entra tenant id. Falls back to `AZURE_TENANT_ID`, and says so. |
| `--npm-feed <url>` | An npm registry URL. Repeatable. |
| `--nuget-feed <name>=<url>` | A NuGet source name and its v3 index URL. Repeatable. |
| `--npmrc <path>` | npm user config to write. Default `~/.npmrc`. |
| `--nuget-config <path>` | NuGet config to write. Default: the user-level NuGet config, so the token is not written into a workspace where it could be committed or uploaded. |
| `--npm-auth basic\|bearer` | How npm sends the token. Default `basic` (`username` and `_password`), which Azure Artifacts accepts for Entra access tokens and for PATs. `bearer` writes `_authToken`. |

- At least one feed is required. With none, the command fails and says so. There are no default
  feeds.
- Feed URLs must be `https` and must not contain credentials (a user name or password), a query
  or a fragment; no error for a bad URL repeats it, since any part of it may carry a secret.
  An npm feed URL without a trailing slash is given one, because npm finds no credentials for the
  registry otherwise.
- A missing value, an unknown flag or a malformed `--nuget-feed` is a usage error: exit code 2
  with a one-line message and a pointer to `--help`. Any other failure is exit code 1.
- `--help` and `--version` work without any environment.
- On GitHub Actions (`GITHUB_ACTIONS=true`) the command writes `::add-mask::<token>` to stdout
  before anything else, then `::add-mask::<base64 of the token>`, because npm's `_password` holds
  that form. It never prints the token, and every error message has the token replaced
  with `***`.
- On success it prints one line per feed configured, and nothing else.

## Token exchange

The provider sits behind one function, "give me an Azure DevOps token", so another CI system can
be added later without touching the writers. Only GitHub Actions is built now. When no supported
provider is detected the command fails and says that it only runs in GitHub Actions for now.

GitHub Actions:

1. Read `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`. If either is missing,
   fail and say the job needs `permissions: id-token: write`.
2. `GET <request url>&audience=api://AzureADTokenExchange` with
   `Authorization: Bearer <request token>`. The response is `{ "value": "<jwt>" }`.
3. `POST https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token`, form-encoded:
   `grant_type=client_credentials`, `client_id`,
   `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`,
   `client_assertion=<jwt>`, `scope=499b84ac-1321-427f-aa17-267ca6975798/.default` (the Azure
   DevOps resource). The response's `access_token` is the token.
4. On an Entra error, show its `error` and `error_description` (which carry the `AADSTS` code,
   for example `AADSTS70021`, no matching federated credential) together with the `sub`, `aud` and
   `iss` claims of the GitHub token, decoded without verifying it. That is what someone setting up
   a federated credential needs to see.

Every request times out after 30 seconds. Network failures and non-JSON responses are reported
with the URL's host and the HTTP status, and never with the path, the query or a request body; a
network failure adds its cause code (for example `ENOTFOUND`) or says that it timed out. The token lasts about an hour; there is no refresh.

## Writing the config

Neither writer edits a file's contents itself. Each hands the edit to the tool that owns the file.

### npm

For each feed, with `<nerf>` the URL without its scheme (`//pkgs.dev.azure.com/<org>/.../registry/`):

- `npm config set --location=user --userconfig <npmrc>` with, for `basic`, `<nerf>:username=azure-artifacts-auth`
  and `<nerf>:_password=<base64 of the token>`; for `bearer`, `<nerf>:_authToken=<token>`.
- `npm config delete --location=user --userconfig <npmrc>` of the other mode's keys, of `<nerf>:always-auth`, of
  `<nerf>:email`, and of `//<host>/:always-auth`. Deleting a key that is not there succeeds.
- **`always-auth` is never written.** It is deprecated, and npm 11 already warns that it will stop
  working. A top-level `always-auth` line is the user's own setting and is left alone, with a
  warning on stderr.
- A re-run replaces the entries instead of adding duplicates.

The library also exports a scope writer, `npm config set @<scope>:registry=<url>`, for callers that
set up registries for developers. The CLI does not use it.

### NuGet

For each feed:

- If `--nuget-config` names a file that does not exist, create it (and its directory) containing
  an empty `<configuration>` element, because `dotnet nuget add source` refuses a missing file.
  Without `--nuget-config`, `dotnet` uses its user-level config.
- `dotnet nuget add source <url> --name <name> --username azure-artifacts-auth --password <token>
  --store-password-in-clear-text [--configfile <path>]`. If that fails (it does when the name
  exists), run `dotnet nuget update source <name>` with the same values. If both fail, report both
  outputs, redacted. Clear text is needed because encrypted passwords only work on Windows.

### Both

- `npm` and `dotnet` run from a fresh empty temporary directory, removed afterwards. Both read
  config from their working directory upwards, and the job's working directory is usually the
  checkout: a project `.npmrc` with `location=project` would send the npm write there, and a
  `nuget.config` in the checkout that has credentials for the same source name, or a `<clear/>`,
  would make `dotnet nuget` write the token into it. A `--nuget-config` file is named with
  `--configfile`, so it needs no such directory.
- Child processes are started with an argument array and no shell. On Windows, npm is run as
  `<node> <npm-cli.js>`, because `npm.cmd` cannot be started without a shell. `<npm-cli.js>` is
  `npm_execpath` when that names `npm-cli.js`, the `npm-cli.js` next to it when it names
  `npx-cli.js`, and otherwise `<node dir>/node_modules/npm/bin/npm-cli.js`.
- The token is passed to these tools as an argument, so it is visible in the process list for the
  moment they run. That is the same as the tools' own documented usage.
- The writers take a token and do not care where it came from, so a PAT works too.

## Library

`import { getAzureDevOpsToken, configureNpm, setNpmScopeRegistry, configureNuget } from
'@sanlam-fintech-digital/azure-artifacts-auth'`. The signatures are in the plan.

## Repository and release

- Versioned with `@sanlam-fintech-digital/branch-semver` (a CI tool, not a dependency), pinned and
  run with `npx` from GitHub Packages with the plan job's own token, because it is not on npmjs.
  The repository needs read access to that package. Before this repository is made public,
  `branch-semver` must be readable from a public repository too, for example by publishing it to
  npmjs. Conventional commits decide the bump. The first release is `0.1.0`; `1.0.0` is a
  deliberate decision, taken when the package is approved to be public.
- **CI** on every pull request and on `main`: the tests on Linux and Windows, Node 24 and 26, and
  `npm pack --dry-run` to show what would be published.
- **Feed check** in CI, when the repository has the secrets for it: signs in with a read
  identity, then reads a named package from a real npm feed and restores a named package from a
  real NuGet feed. It is skipped, not failed, when the secrets are not set.
- **Release** from `main`, in a GitHub environment `publish`, signs in to Azure Artifacts with the
  build being released (no `azure/login`, no `az`) using a publish identity, then tags the commit
  with plain `git tag` and pushes the tag, then publishes one tarball to the Azure Artifacts feed
  and to GitHub Packages. The sign-in comes before the tag, so a failed sign-in or a missing
  secret pushes nothing, and the privileged job runs no `npx`: `branch-semver` only plans the
  version, in a job with read-only permissions. Each publish first checks whether the
  version is already there and, if so, only moves the dist-tag, so re-running the failed publish
  job, which reuses the plan job's outputs, converges. Re-running all jobs plans again, and so does
  a new run: on a commit that is already released, either publishes the next patch version, with
  the same source, **by design**: npm ignores build metadata when comparing versions, so a
  rebuild needed because something other than the source changed (a secret, a variable, the
  toolchain) must get a new patch number to be publishable. Do not make such a run reuse the
  existing version. The temporary npm configs are deleted whether the job passed or failed.
  Every release therefore proves the OIDC exchange and the npm writer against a real feed, with
  the code being released.
- **npmjs**: a later job publishes the same tarball, stable versions only, with trusted publishing
  (no npm token), in a GitHub environment `npmjs` with required reviewers. It only runs when the
  repository variable `NPMJS_PUBLISH_ENABLED` is `true`, which stays unset until the public review
  is done. Provenance is on when the repository is public and off otherwise, because npm can only
  attach provenance for a public repository.
- The workflows use only actions published by GitHub (`actions/*`), pinned to commit SHAs, so they
  keep working once the repository is public.

What the workflows read, none of it in the files. Feed details are secrets, not variables,
because Actions logs are public with the repository and GitHub masks only secrets in them. Before
any tool runs, `.github/scripts/mask-feed-details.sh` also masks the parts of those values that
tools print on their own: the organisation, project and feed names in other URLs, NuGet source
names, and package ids in lower case.

| Name | Kind | Used by |
|---|---|---|
| `AZURE_ARTIFACTS_READ_CLIENT_ID` | repository secret | feed check |
| `AZURE_ARTIFACTS_READ_TENANT_ID` | repository secret | feed check and release: the tenant of both the read and the publish identity |
| `AZURE_ARTIFACTS_PUBLISH_CLIENT_ID` | secret of the `publish` environment | release |
| `AZURE_ARTIFACTS_NPM_FEED_URL` | repository secret | feed check (npm) and release |
| `FEED_CHECK_NPM_PACKAGE` | repository secret | feed check: a package that exists on the npm feed |
| `FEED_CHECK_NUGET_FEEDS` | repository secret | feed check: `<name>=<url>` lines |
| `FEED_CHECK_NUGET_PACKAGE` | repository secret | feed check: a package that exists on those NuGet feeds |
| `NPMJS_PUBLISH_ENABLED` | repository variable | npmjs job |

Set up by hand, once, outside the repository:

- a federated credential on the publish identity for
  `repo:<owner>/azure-artifacts-auth:environment:publish`;
- deployment branches on the `publish` environment restricted to `main` and `release/*`, with
  `release/*` protected, because the subject `…:environment:publish` does not restrict the
  branch: any branch that may deploy to the environment gets the publish identity;
- reviewers on the `npmjs` environment;
- just before the repository is made public, deleting the logs of every earlier run, since a
  run from before the feed details were secrets printed them;
- the npmjs trusted publisher and "disallow tokens" setting when the package is first published
  there.

## Not built

- Any CI system other than GitHub Actions. (For Azure Pipelines, the native `npmAuthenticate` and
  `NuGetAuthenticate` tasks already do this.)
- Interactive or developer sign-in, PATs, token refresh, sovereign clouds.
- Writing `@scope:registry=` lines from the CLI.
