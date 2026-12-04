# azure-artifacts-auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A dependency-free Node CLI and library that signs a GitHub Actions job in to Azure Artifacts over OIDC and writes npm and NuGet config for the feeds it is given, plus the repo's CI and self-signing release.

**Architecture:** Small single-purpose ESM modules under `src/`: argument parsing, a token provider (GitHub OIDC → Entra), two writers that delegate every file edit to `npm config` and `dotnet nuget`, and a CLI that wires them together. `bin/` checks the Node version before loading anything. No build step; `bin/` and `src/` are published as is.

**Tech Stack:** Node 22+ built-ins only: `node:test`, `node:assert/strict`, `node:util` `parseArgs`, `node:child_process` `spawn`, `node:fs/promises`, global `fetch`. GitHub Actions for CI.

**Spec:** `docs/superpowers/specs/2026-12-04-azure-artifacts-auth-design.md`. Repo rules: `AGENTS.md`.

## Global Constraints

- `package.json` has no `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`.
- Nothing organisation-specific in any file: placeholders only (`contoso`, `<org>`, `<feed>`, `00000000-0000-0000-0000-000000000000`). No default feeds.
- `"engines": { "node": ">=22" }`; CI runs Node 22 and 24 on `ubuntu-latest` and `windows-latest`.
- The token never appears in stdout, stderr or an error message; `::add-mask::<token>` is the first stdout line on GitHub Actions.
- Child processes: `spawn(command, args, { shell: false })` only.
- Exit codes: 0 success, 1 failure, 2 usage error.
- Azure DevOps scope: `499b84ac-1321-427f-aa17-267ca6975798/.default`. OIDC audience: `api://AzureADTokenExchange`. Basic-auth username for npm and NuGet: `azure-artifacts-auth`.
- Two-space indent, single quotes, semicolons, LF. Conventional Commits; never `!` or `BREAKING CHANGE:`.

## Review Focus

1. **No `~/.npmrc` yet** (fresh runner): `configureNpm` must create the file, not fail. Test in Task 4.
2. **A tool echoes the token in its error output** (npm and dotnet both print failing arguments): the thrown message must show `***`, for the raw token and its base64. Tests in Tasks 3 and 5.
3. **`ACTIONS_ID_TOKEN_REQUEST_URL` already has a query string** (it does on real runners, `?api-version=2.0`): the audience must be added as a parameter, not concatenated with `?`. Test in Task 6.
4. **Entra or GitHub answers with HTML or an empty body** (outages, proxies): report host and HTTP status, not a JSON parse error. Test in Task 6.
5. **`--nuget-feed` whose URL contains `=`**: split on the first `=` only. Test in Task 2.

---

### Task 1: Package skeleton, Node check, help and version, CI tests

**Files:**
- Create: `package.json`, `.gitignore` (`node_modules/`, `*.tgz`), `.gitattributes` (`* text=auto eol=lf`), `bin/azure-artifacts-auth.js`, `src/node-version.js`, `src/errors.js`, `src/cli.js`, `.github/workflows/ci.yml`
- Test: `tests/node-version.test.js`, `tests/cli.test.js`

**Interfaces:**
- Produces:
  - `src/node-version.js`: `export const MINIMUM_NODE_MAJOR = 22;` `export function nodeVersionProblem(version: string): string | null` — `null` when the major is ≥ 22, else `azure-artifacts-auth needs Node 22 or later; this is Node <version>.`
  - `src/errors.js`: `export class UsageError extends Error {}`, `export class AuthError extends Error {}`.
  - `src/cli.js`: `export async function main(argv: string[], io?: { env?, stdout?, stderr?, fetch?, runTool?, homedir? }): Promise<number>`. `stdout`/`stderr` are objects with `write(string)`. Defaults are `process.env`, `process.stdout`, `process.stderr`, `globalThis.fetch`, `runTool` from Task 3, `os.homedir()`. This task handles `--help`/`-h`/no arguments (usage text to stdout, exit 0), `--version` (the `version` from `package.json`, read with `fs.readFileSync(new URL('../package.json', import.meta.url))`, exit 0), and anything else (`Unknown command "<x>". Run azure-artifacts-auth --help.` on stderr, exit 2). Task 7 adds `login`.

- [ ] **Step 1: Write the failing tests.** `tests/node-version.test.js`: `nodeVersionProblem('22.0.0') === null`, `nodeVersionProblem('24.19.0') === null`, `nodeVersionProblem('20.11.1')` equals `'azure-artifacts-auth needs Node 22 or later; this is Node 20.11.1.'`. `tests/cli.test.js` (capture writes into arrays): `main(['--version'])` returns 0 and writes the package version plus `\n`; `main(['--help'])` returns 0 and the output contains `login` and `--npm-feed`; `main(['frobnicate'])` returns 2 and stderr contains `Unknown command "frobnicate"`; spawning `node bin/azure-artifacts-auth.js --version` with `execFileSync` prints the version.
- [ ] **Step 2: Run** `node --test` — expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** `package.json`: `name` `@sanlam-fintech-digital/azure-artifacts-auth`, `version` `0.0.0`, `description` from the repo description, `type` `module`, `bin` `{ "azure-artifacts-auth": "bin/azure-artifacts-auth.js" }`, `exports` `{ ".": "./src/index.js" }`, `files` `["bin", "src", "README.md"]`, `engines` as above, `scripts` `{ "test": "node --test" }`, `license` `UNLICENSED`, `repository` the GitHub URL of this repo. `bin/azure-artifacts-auth.js`: shebang `#!/usr/bin/env node`, statically import only `src/node-version.js`, on a problem write it to stderr and set `process.exitCode = 1`; otherwise `await import('../src/cli.js')` and set `process.exitCode = await main(process.argv.slice(2))`. Usage text lists `login` and every flag in the spec's table.
- [ ] **Step 4: Run** `node --test` — expected: PASS.
- [ ] **Step 5: CI.** `.github/workflows/ci.yml`: on `pull_request` and `push` to `main`; `permissions: contents: read`; job `test` with matrix `os: [ubuntu-latest, windows-latest]`, `node: [22, 24]`: checkout, setup-node, `npm test`, then (ubuntu/24 only) `npm pack --dry-run`. Pin `actions/checkout` and `actions/setup-node` to the commit SHA of their latest major tag (`gh api repos/actions/checkout/git/ref/tags/<tag> --jq .object.sha`, dereferencing an annotated tag), with the tag in a trailing comment.
- [ ] **Step 6: Commit** `feat: add the package skeleton with a Node version check, help and version`.

### Task 2: Parse `login` arguments

**Files:**
- Create: `src/urls.js`, `src/args.js`
- Test: `tests/urls.test.js`, `tests/args.test.js`

**Interfaces:**
- Consumes: `UsageError` (Task 1).
- Produces:
  - `src/urls.js`: `export function normaliseNpmFeedUrl(url: string): string` — parses with `new URL`, requires `https:`, returns `href` with a trailing `/` added to the path if missing; throws `UsageError('npm feed URL must be an https URL: <url>')`. `export function validateNugetFeedUrl(url: string): string` — same `https` rule, returns the URL unchanged. `export function nerfDart(registryUrl: string): string` — `//<host><pathname>` of a normalised URL, e.g. `//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/`. `export function hostNerfDart(registryUrl: string): string` — `//<host>/`.
  - `src/args.js`: `export function parseLoginArgs(argv: string[], env: object, homedir: string): LoginOptions` where `LoginOptions = { clientId: string, tenantId: string, npmFeeds: string[], nugetFeeds: { name: string, url: string }[], npmrc: string, nugetConfig: string | undefined, npmAuth: 'basic' | 'bearer', notices: string[] }`. Uses `parseArgs` with `strict: true`, `--npm-feed` and `--nuget-feed` as `multiple: true`. `npmrc` default: `env.npm_config_userconfig || env.NPM_CONFIG_USERCONFIG || path.join(homedir, '.npmrc')`. `notices` holds `Using AZURE_CLIENT_ID from the environment.` / `Using AZURE_TENANT_ID from the environment.` when the fallback was used. All errors are `UsageError`.

- [ ] **Step 1: Write the failing tests.** `urls.test.js`: `normaliseNpmFeedUrl('https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry')` → `'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/'`; an already-slashed URL is unchanged; `'http://example.com/registry/'` and `'not a url'` throw `UsageError`; `nerfDart` and `hostNerfDart` of the normalised URL give `'//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/'` and `'//pkgs.dev.azure.com/'`. `args.test.js`: a full argv returns the expected `LoginOptions` (two `--npm-feed`, two `--nuget-feed`); `--nuget-feed 'contoso=https://example.com/index.json?x=1'` gives `{ name: 'contoso', url: 'https://example.com/index.json?x=1' }`; `--nuget-feed contoso` (no `=`) and `--nuget-feed =https://…` throw `UsageError` naming `--nuget-feed`; no feeds throws `UsageError` with `At least one --npm-feed or --nuget-feed is required.`; missing client id with no env throws naming `--client-id`; client id from `AZURE_CLIENT_ID` sets the notice; `--npm-auth token` throws naming `basic` and `bearer`; an unknown flag throws `UsageError`; `npmrc` defaults follow the order above.
- [ ] **Step 2: Run** `node --test tests/urls.test.js tests/args.test.js` — expected: FAIL.
- [ ] **Step 3: Implement** both files to the interfaces. Wrap `parseArgs` errors in `UsageError` with the original message.
- [ ] **Step 4: Run** the same — expected: PASS.
- [ ] **Step 5: Commit** `feat: parse login arguments and feed URLs`.

### Task 3: Run tools without a shell, and redact secrets

**Files:**
- Create: `src/redact.js`, `src/run.js`
- Test: `tests/redact.test.js`, `tests/run.test.js`

**Interfaces:**
- Produces:
  - `src/redact.js`: `export function redact(text: string, secrets: string[]): string` — replaces every occurrence of each non-empty secret, and of its base64 encoding, with `***`.
  - `src/run.js`: `export function runTool(command: string, args: string[], options?: { cwd?: string, env?: object }): Promise<{ code: number, stdout: string, stderr: string }>` — `spawn` with `shell: false`, collects output, resolves on exit whatever the code, rejects only when the process cannot start, with `` `<command>` was not found. Is it installed and on PATH? `` for `ENOENT`. `export function npmInvocation(platform = process.platform, execPath = process.execPath): { command: string, prefixArgs: string[] }` — `{ command: 'npm', prefixArgs: [] }` except on `win32`: `{ command: execPath, prefixArgs: [path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')] }`.

- [ ] **Step 1: Write the failing tests.** `redact('token abc and YWJj', ['abc'])` → `'token *** and ***'`; empty secrets are ignored. `runTool(process.execPath, ['-e', 'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)'])` → `{ code: 3, stdout: 'out', stderr: 'err' }`; `runTool('definitely-not-a-command-xyz', [])` rejects with `was not found`; an argument containing `"; echo hacked` is passed through literally (echo it back with `-e 'process.stdout.write(process.argv[1])'`). `npmInvocation('linux')` deep-equals `{ command: 'npm', prefixArgs: [] }`; `npmInvocation('win32', 'C:\\node\\node.exe')` has `command` `'C:\\node\\node.exe'` and a single `prefixArgs` entry ending in `npm-cli.js`.
- [ ] **Step 2: Run** — expected: FAIL.
- [ ] **Step 3: Implement** to the interfaces.
- [ ] **Step 4: Run** — expected: PASS.
- [ ] **Step 5: Commit** `feat: run tools without a shell and redact secrets from their output`.

### Task 4: npm writer

**Files:**
- Create: `src/npm-writer.js`
- Test: `tests/npm-writer.test.js`, `tests/fixtures/old-action.npmrc`

**Interfaces:**
- Consumes: `normaliseNpmFeedUrl`, `nerfDart`, `hostNerfDart` (Task 2); `runTool`, `npmInvocation`, `redact` (Task 3).
- Produces: `export async function configureNpm({ npmrc: string, feeds: string[], token: string, auth?: 'basic' | 'bearer', runTool? }): Promise<{ warnings: string[] }>` and `export async function setNpmScopeRegistry({ npmrc: string, scope: string, url: string, runTool? }): Promise<void>` (`scope` with or without the leading `@`; writes `@<scope>:registry=<normalised url>`). Both throw `Error` whose message is the failing npm command's name plus its redacted stderr.

Per feed, one `npm config set --userconfig <npmrc> <pairs…>` and one `npm config delete --userconfig <npmrc> <keys…>`, exactly as the spec's npm section lists. Before writing, if the file exists and matches `/^\s*always-auth\s*=/m`, add the warning `<npmrc> has a top-level always-auth setting, which npm no longer supports. Remove it.`; this read is the only time the writer looks inside the file.

- [ ] **Step 1: Write the failing tests** against the real `npm` and a temporary directory. `old-action.npmrc` is what the old action left: `//pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/:username=feed`, `…:_password=b2xk`, `…:email=someone@example.com`, `…:always-auth=true`. Tests: basic mode on a missing file creates it with `…:username=azure-artifacts-auth` and `…:_password` equal to base64 of the token (read the file and parse lines; strip optional quotes); starting from the fixture, no line containing `always-auth` or `:email=` survives and the old password is gone; bearer mode writes `…:_authToken=<token>` and removes `username`/`_password`; running basic twice leaves exactly one `username` line; a top-level `always-auth=true` line is kept and produces the warning; two feeds produce entries for both; an unrelated line (`registry=https://registry.npmjs.org/`) survives; a fake `runTool` returning `{ code: 1, stderr: 'bad key …:_password=<base64 token>' }` makes `configureNpm` reject with a message containing `***` and not the token or its base64; `setNpmScopeRegistry({ scope: 'contoso', url: 'https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry' })` writes `@contoso:registry=https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/`.
- [ ] **Step 2: Run** `node --test tests/npm-writer.test.js` — expected: FAIL.
- [ ] **Step 3: Implement** to the interface.
- [ ] **Step 4: Run** — expected: PASS (and `npm` prints no `always-auth` warning when run against the resulting file).
- [ ] **Step 5: Commit** `feat: write npm feed credentials through npm config, never always-auth`.

### Task 5: NuGet writer

**Files:**
- Create: `src/nuget-writer.js`
- Test: `tests/nuget-writer.test.js`

**Interfaces:**
- Consumes: `validateNugetFeedUrl` (Task 2); `runTool`, `redact` (Task 3).
- Produces: `export async function configureNuget({ configFile?: string, feeds: { name: string, url: string }[], token: string, runTool? }): Promise<void>`. When `configFile` is given and missing, create its directory and write `<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n</configuration>\n`. Per feed: `dotnet nuget add source <url> --name <name> --username azure-artifacts-auth --password <token> --store-password-in-clear-text` plus `--configfile <path>` when given; on a non-zero exit, `dotnet nuget update source <name> --source <url>` with the same credential flags; if that fails too, throw `Error` containing both commands' redacted output.

- [ ] **Step 1: Write the failing tests.** With the real `dotnet` (`{ skip: !hasDotnet }`, where `hasDotnet` comes from `runTool('dotnet', ['--version'])` resolving with code 0): a missing config file in a missing directory is created and then holds `<add key="contoso" value="https://pkgs.dev.azure.com/contoso/_packaging/feed/nuget/v3/index.json" />` and `ClearTextPassword` with the token; a second call with a new token leaves one `<add key="contoso"` and the new token; two feeds give two sources. With a fake `runTool` (always runs): add fails then update succeeds → resolves, and the update call has `--source <url>`; both fail with the token in their stderr → rejects, message contains `***`, not the token; with no `configFile`, no call includes `--configfile`.
- [ ] **Step 2: Run** `node --test tests/nuget-writer.test.js` — expected: FAIL.
- [ ] **Step 3: Implement** to the interface.
- [ ] **Step 4: Run** — expected: PASS.
- [ ] **Step 5: Commit** `feat: write NuGet feed credentials through dotnet nuget`.

### Task 6: Token exchange

**Files:**
- Create: `src/http.js`, `src/github-oidc.js`, `src/entra.js`, `src/token.js`
- Test: `tests/github-oidc.test.js`, `tests/entra.test.js`, `tests/token.test.js`

**Interfaces:**
- Consumes: `AuthError` (Task 1).
- Produces:
  - `src/http.js`: `export async function readJson(response: Response, what: string): Promise<object>` — parses the body as JSON; on a parse failure or empty body throws `AuthError('<what> returned HTTP <status> from <host> with a body that is not JSON.')`. Never includes the body.
  - `src/github-oidc.js`: `export async function getGitHubOidcToken({ env, fetch, audience = 'api://AzureADTokenExchange' }): Promise<string>` — missing `ACTIONS_ID_TOKEN_REQUEST_URL` or `ACTIONS_ID_TOKEN_REQUEST_TOKEN` → `AuthError('The GitHub OIDC token is not available. Give the job permissions: id-token: write.')`; adds `audience` with `URL.searchParams.set`; a non-2xx → `AuthError` with the status. `export function decodeJwtClaims(jwt: string): object` — base64url-decodes the payload, `{}` on anything malformed.
  - `src/entra.js`: `export async function exchangeFederatedToken({ tenantId, clientId, assertion, scope, fetch }): Promise<string>` — the POST in the spec; on an `error` field throws `AuthError('Entra rejected the sign-in: <error>: <first line of error_description>')`.
  - `src/token.js`: `export const AZURE_DEVOPS_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';` `export async function getAzureDevOpsToken({ clientId, tenantId, env = process.env, fetch = globalThis.fetch }): Promise<string>` — uses the GitHub provider when `env.GITHUB_ACTIONS === 'true'`, else throws `AuthError('No supported CI system found. azure-artifacts-auth signs in from GitHub Actions only.')`. When Entra rejects, rethrows with ` The GitHub token had sub=<sub>, aud=<aud>, iss=<iss>.` appended.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` that records requests and returns `new Response(...)`. GitHub: request URL `https://example.invalid/token?api-version=2.0` becomes `…?api-version=2.0&audience=api%3A%2F%2FAzureADTokenExchange`, with `authorization: Bearer <request token>`; returns `value`; missing env names `id-token: write`; a 500 with an HTML body throws naming `HTTP 500` and `example.invalid`, not the HTML. `decodeJwtClaims` of a hand-built `header.<base64url {"sub":"repo:contoso/app:ref:refs/heads/main"}>.sig` returns that `sub`; garbage returns `{}`. Entra: the POST goes to `https://login.microsoftonline.com/00000000-0000-0000-0000-000000000000/oauth2/v2.0/token` with `content-type: application/x-www-form-urlencoded` and the five form fields of the spec; `{ access_token }` is returned; `{ error: 'invalid_client', error_description: 'AADSTS70021: No matching federated identity record found…\r\nTrace ID: …' }` throws `Entra rejected the sign-in: invalid_client: AADSTS70021: No matching federated identity record found…`. Token: outside GitHub Actions throws the "GitHub Actions only" message; an Entra rejection message ends with the `sub`, `aud` and `iss` of the GitHub token; the success path returns the access token and asked Entra for `AZURE_DEVOPS_SCOPE`.
- [ ] **Step 2: Run** `node --test tests/github-oidc.test.js tests/entra.test.js tests/token.test.js` — expected: FAIL.
- [ ] **Step 3: Implement** to the interfaces.
- [ ] **Step 4: Run** — expected: PASS.
- [ ] **Step 5: Commit** `feat: exchange the GitHub OIDC token for an Azure DevOps token`.

### Task 7: `login` command and library entry point

**Files:**
- Create: `src/index.js`
- Modify: `src/cli.js`
- Test: `tests/login.test.js`, `tests/index.test.js`

**Interfaces:**
- Consumes: everything above.
- Produces: `src/index.js` re-exports `getAzureDevOpsToken`, `AZURE_DEVOPS_SCOPE`, `configureNpm`, `setNpmScopeRegistry`, `configureNuget`, `normaliseNpmFeedUrl`. `main(['login', …], io)`:
  1. `parseLoginArgs(argv, io.env, io.homedir)`; `UsageError` → stderr `<message> Run azure-artifacts-auth --help.`, return 2.
  2. Write each notice to stderr.
  3. `getAzureDevOpsToken({ clientId, tenantId, env, fetch })`.
  4. If `env.GITHUB_ACTIONS === 'true'`, write `::add-mask::<token>\n` to stdout before anything else is written to stdout.
  5. `configureNpm` when `npmFeeds` is non-empty, `configureNuget` when `nugetFeeds` is non-empty; warnings to stderr.
  6. stdout `Configured npm feed <url>` / `Configured NuGet feed <name> (<url>)` per feed; return 0.
  7. Any other error → stderr `azure-artifacts-auth: <redact(message, [token])>`, return 1.

- [ ] **Step 1: Write the failing tests.** Using a fake `fetch` for GitHub and Entra, `GITHUB_ACTIONS=true`, and a temp `--npmrc`: the first stdout line is `::add-mask::<token>`, then `Configured npm feed https://pkgs.dev.azure.com/contoso/_packaging/feed/npm/registry/`, the npmrc holds the credential, exit 0; nothing written to stdout or stderr contains the token except the mask line; an Entra rejection returns 1 with stderr starting `azure-artifacts-auth: Entra rejected the sign-in`; a usage error returns 2 and makes no fetch call; a fake `runTool` failing with the token in stderr returns 1 and stderr contains `***` but not the token; with only `--nuget-feed`, `configureNpm` is not called (pass a fake `runTool` and assert no `npm` invocation). `index.test.js`: every named export is a function (or a string for the scope).
- [ ] **Step 2: Run** `node --test tests/login.test.js tests/index.test.js` — expected: FAIL.
- [ ] **Step 3: Implement** to the interface.
- [ ] **Step 4: Run** `npm test` — expected: all PASS.
- [ ] **Step 5: Commit** `feat: add the login command and the library entry point`.

### Task 8: README, feed check, release

**Files:**
- Create: `README.md` (replace the generated one), `versioning.config.json`, `.github/workflows/release.yml`, `.github/scripts/publish-tarball.sh`
- Modify: `.github/workflows/ci.yml` (add the `feed-check` job)

**Interfaces:**
- Consumes: the CLI (`node bin/azure-artifacts-auth.js login …`).

- [ ] **Step 1: README.** What it does and why, the `npx` line with placeholders, the scope-override note, the flag table, required `permissions: id-token: write`, setting up the Entra app's federated credential (subject format `repo:<owner>/<repo>:ref:refs/heads/<branch>` or `…:environment:<name>`), exit codes, the security notes from the spec (masking, redaction, token in process arguments, NuGet clear text), the library API with signatures, and how to run the tests. Placeholders only.
- [ ] **Step 2: Feed check job** in `ci.yml`: `if: vars.AZURE_ARTIFACTS_READ_CLIENT_ID != '' && vars.AZURE_ARTIFACTS_NPM_FEED_URL != ''` (skipped otherwise), `permissions: { contents: read, id-token: write }`, Node 24. Run the CLI from the checkout with the read identity, `--npm-feed "$AZURE_ARTIFACTS_NPM_FEED_URL"`, one `--nuget-feed` per line of `FEED_CHECK_NUGET_FEEDS`, `--npmrc "$RUNNER_TEMP/check.npmrc"`, `--nuget-config "$RUNNER_TEMP/check/NuGet.config"`. Then `npm view "$FEED_CHECK_NPM_PACKAGE" version --registry "$AZURE_ARTIFACTS_NPM_FEED_URL" --userconfig "$RUNNER_TEMP/check.npmrc"` from `$RUNNER_TEMP`, and, when `FEED_CHECK_NUGET_PACKAGE` is set, `dotnet new classlib -o "$RUNNER_TEMP/check/proj"` followed by `dotnet add "$RUNNER_TEMP/check/proj" package "$FEED_CHECK_NUGET_PACKAGE"` (the config in `$RUNNER_TEMP/check` applies to the project below it). Values reach the shell through `env:`, never interpolated into `run:`.
- [ ] **Step 3: Versioning.** `versioning.config.json`: `{ "release": { "bumps": { "feat": "minor", "fix": "patch" } } }`.
- [ ] **Step 4: `publish-tarball.sh <tarball> <registry> <dist-tag>`**, run with `NPM_CONFIG_USERCONFIG` already pointing at a config that holds that registry's credential. Reads `name` and `version` with `tar -xzOf <tarball> package/package.json` and `node -p`; derives the scope from the name; works from an empty temporary directory so no project `.npmrc` interferes; if `npm view <name>@<version> version --registry <registry> --@<scope>:registry=<registry>` succeeds, runs `npm dist-tag add <name>@<version> <dist-tag>` with the same registry flags, otherwise `npm publish <tarball> --tag <dist-tag>` with them. `set -euo pipefail`.
- [ ] **Step 5: `release.yml`.** Trigger: `push` to `main` and `workflow_dispatch`. `concurrency: { group: release, cancel-in-progress: false }`. Jobs:
  - `plan` (`contents: read`): checkout with `fetch-depth: 0`, setup-node 24, `npm test`, then `npx -y --@sanlam-fintech-digital:registry=https://registry.npmjs.org/ @sanlam-fintech-digital/branch-semver@0.1.2 plan`, exposing `version`, `tag`, `distTag`, `shouldPublish` as job outputs.
  - `publish` (`needs: plan`, `if: needs.plan.outputs.shouldPublish == 'true'`, `environment: publish`, permissions `contents: write`, `packages: write`, `id-token: write`): checkout with tags, setup-node 24, `npm version <version> --no-git-tag-version --allow-same-version --ignore-scripts`, tag with `branch-semver tag <version>` (same `npx` form) and `git push origin <tag>`, `npm pack` into `$RUNNER_TEMP`; **sign in with this build**: `node bin/azure-artifacts-auth.js login --client-id "$AZURE_ARTIFACTS_PUBLISH_CLIENT_ID" --tenant-id "$AZURE_ARTIFACTS_READ_TENANT_ID" --npm-feed "$AZURE_ARTIFACTS_NPM_FEED_URL" --npmrc "$RUNNER_TEMP/azure.npmrc"`; `publish-tarball.sh` to the Azure feed with that config; write `$RUNNER_TEMP/github.npmrc` with `//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}` (literal, expanded by npm from `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`) and `publish-tarball.sh` to `https://npm.pkg.github.com`; upload the tarball as an artifact; an `if: always()` step deletes both npmrc files.
  - `npmjs` (`needs: [plan, publish]`, `if: needs.plan.outputs.distTag == 'latest' && vars.NPMJS_PUBLISH_ENABLED == 'true'`, `environment: npmjs`, permissions `contents: read`, `id-token: write`): setup-node 24, download the tarball, `npm publish <tarball> --access public --tag latest --registry https://registry.npmjs.org/` with `NPM_CONFIG_PROVENANCE: ${{ github.event.repository.visibility == 'public' }}`.
  Pin every action to a commit SHA as in Task 1. Pass every `vars.*` and step output to shells through `env:`.
- [ ] **Step 6: Check.** `npm test` passes; `npm pack --dry-run` lists only `bin/`, `src/`, `README.md`, `package.json`; `bash -n .github/scripts/publish-tarball.sh`; `grep -rniI 'sanlam' --exclude-dir=.git .` finds only the package name and `repository` URL in `package.json`, the package name in README install lines, and the two `npx` lines in `release.yml`; and every `pkgs.dev.azure.com` URL in the repo uses `contoso` or `<org>`.
- [ ] **Step 7: Commit** `ci: add the feed check and the self-signing release` and `docs: describe usage, setup and security in the README`.
