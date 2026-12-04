import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Run a tool without a shell and collect its output. Resolves whatever the exit
 * code; rejects only when the process cannot start.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, env?: object }} [options]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function runTool(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(new Error(`\`${command}\` was not found. Is it installed and on PATH?`));
      } else {
        reject(err);
      }
    });
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * How to start npm without a shell. On Windows npm is a .cmd file, which cannot be spawned
 * without one, so run npm-cli.js with node instead: the npm that started this process when
 * `npm_execpath` names npm-cli.js (or npx-cli.js, whose sibling it is), otherwise the npm bundled
 * with node.
 * @param {string} [platform]
 * @param {string} [execPath]
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ command: string, prefixArgs: string[] }}
 */
export function npmInvocation(platform = process.platform, execPath = process.execPath, env = process.env) {
  if (platform !== 'win32') return { command: 'npm', prefixArgs: [] };
  const win = path.win32;
  const execpath = env.npm_execpath;
  let cli = win.join(win.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (execpath) {
    const name = win.basename(execpath).toLowerCase();
    if (name === 'npm-cli.js') cli = execpath;
    else if (name === 'npx-cli.js') cli = win.join(win.dirname(execpath), 'npm-cli.js');
  }
  return { command: execPath, prefixArgs: [cli] };
}

/**
 * Run `fn` with a fresh empty temporary directory, removed afterwards whatever happens. Tools
 * that read config from their working directory upwards (npm, dotnet) run there, so no config in
 * the caller's working directory, usually the checkout, can change where they write.
 * @template T
 * @param {(dir: string) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withEmptyDirectory(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'azure-artifacts-auth-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
