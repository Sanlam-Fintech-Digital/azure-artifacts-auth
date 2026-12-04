# azure-artifacts-auth

A CLI and library that signs a CI job in to Azure Artifacts with the job's own OIDC token and
configures npm and NuGet for the feeds it is given. Design:
`docs/superpowers/specs/2026-12-04-azure-artifacts-auth-design.md`. Plan:
`docs/superpowers/plans/2026-12-04-azure-artifacts-auth.md`.

## Hard rules

These hold for every change, however small. A change that breaks one is rejected in review.

- **No dependencies.** `package.json` has no `dependencies`, no `devDependencies`, no
  `peerDependencies` and no `optionalDependencies`. Use Node built-ins only (`node:test`,
  `node:util` `parseArgs`, `node:child_process`, global `fetch`). This package runs with
  `id-token: write` in other people's pipelines, so every dependency would be something they have
  to trust. Tools used only in CI (an action, an `npx` call in a workflow) are not dependencies of
  the package, but keep them few and pin them exactly.
- **Fully agnostic.** Nothing in this repo is specific to one organisation: no organisation, feed,
  project, tenant or app names, no client or tenant ids, no internal URLs, no email addresses, and
  no references to other internal repositories. Code has no default feeds; every feed comes from
  the caller. Examples, tests and docs use placeholders such as `contoso`, `<org>`, `<feed>` and
  `00000000-0000-0000-0000-000000000000`. Values a workflow in this repo needs come from repository
  or environment secrets (`secrets.*`), never from the workflow file and never from variables:
  Actions logs are public with the repository, GitHub prints variables in them, and it masks only
  secrets. Pass every feed detail to `.github/scripts/mask-feed-details.sh` before a tool can print
  part of it. Only a value that says nothing about an organisation, such as an on/off switch, may
  be a variable. The package name's scope is the one exception, because it is the publisher's
  name.
- **Never print a token.** Mask it on GitHub (`::add-mask::`) before anything else, and redact it
  from every error message, including the output of tools the CLI runs.
- **No shell.** Child processes are started with an argument array and no shell.
- **Node 22 or later.** Do not use anything newer without raising `engines.node`.

## Working here

- Plain ESM JavaScript (`"type": "module"`), with JSDoc types where they help. No build step: what
  is in `bin/` and `src/` is what is published.
- Tests use `node:test` and `node:assert/strict`, under `tests/`. Run `npm test`. Write the failing
  test first. Writer tests run the real `npm` and `dotnet` against temporary files; the `dotnet`
  tests skip when it is not installed.
- Never commit to `main`. Branch as `<type>/<short-description>` and land through a pull request.
- Commit messages are Conventional Commits. Never mark a change as breaking (`!` or a
  `BREAKING CHANGE:` footer) without the maintainers agreeing first; versions come from the commit
  types.
- Two-space indent, single quotes, semicolons, LF line endings.
