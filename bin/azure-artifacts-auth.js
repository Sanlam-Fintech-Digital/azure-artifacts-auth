#!/usr/bin/env node
import { nodeVersionProblem } from '../src/node-version.js';

const problem = nodeVersionProblem(process.versions.node);
if (problem) {
  process.stderr.write(`${problem}\n`);
  process.exitCode = 1;
} else {
  const { main } = await import('../src/cli.js');
  process.exitCode = await main(process.argv.slice(2));
}
