import fs from 'node:fs/promises';
import path from 'node:path';
import { validateNugetFeedUrl } from './urls.js';
import { runTool as defaultRunTool } from './run.js';
import { redact } from './redact.js';

const USERNAME = 'azure-artifacts-auth';
const EMPTY_CONFIG = '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n</configuration>\n';

function output(result, secrets) {
  const text = [result.stdout, result.stderr].map((s) => s.trim()).filter(Boolean).join('\n');
  return redact(text, secrets);
}

/**
 * Write feed credentials into a NuGet config through `dotnet nuget`.
 * A given `configFile` is kept owner-only (0600, directory 0700 when created). Without one,
 * dotnet owns the user-level config and its permissions are left alone.
 * @param {{ configFile?: string, feeds: { name: string, url: string }[], token: string, runTool?: Function }} options
 * @returns {Promise<void>}
 */
export async function configureNuget({ configFile, feeds, token, runTool = defaultRunTool }) {
  // Validate every feed first, so a bad one never leaves a half-written config.
  for (const feed of feeds) {
    if (typeof feed.name !== 'string' || feed.name.trim() === '') {
      throw new Error('A NuGet feed needs a non-empty name.');
    }
    validateNugetFeedUrl(feed.url);
  }
  if (configFile) {
    try {
      await fs.access(configFile);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      await fs.mkdir(path.dirname(configFile), { recursive: true, mode: 0o700 });
      await fs.writeFile(configFile, EMPTY_CONFIG, { encoding: 'utf8', mode: 0o600 });
    }
  }
  const secrets = [token];
  const tail = [
    '--username', USERNAME, '--password', token, '--store-password-in-clear-text',
    ...(configFile ? ['--configfile', configFile] : []),
  ];
  // The file holds the token in clear text. Tighten it before dotnet writes, and again after,
  // even when a feed fails, because dotnet may rewrite it with default modes.
  const restrict = configFile && process.platform !== 'win32';
  if (restrict) await fs.chmod(configFile, 0o600);
  try {
    for (const { name, url } of feeds) {
      const add = await runTool('dotnet', ['nuget', 'add', 'source', url, '--name', name, ...tail]);
      if (add.code === 0) continue;
      const update = await runTool('dotnet', ['nuget', 'update', 'source', name, '--source', url, ...tail]);
      if (update.code === 0) continue;
      throw new Error(
        `dotnet nuget could not set up the feed "${name}".\n`
        + `dotnet nuget add source failed: ${output(add, secrets)}\n`
        + `dotnet nuget update source failed: ${output(update, secrets)}`,
      );
    }
  } finally {
    if (restrict) await fs.chmod(configFile, 0o600).catch(() => {});
  }
}
