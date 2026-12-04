export const MINIMUM_NODE_MAJOR = 22;

/**
 * @param {string} version A Node version such as `22.0.0`.
 * @returns {string | null} A message when the version is too old, else null.
 */
export function nodeVersionProblem(version) {
  const major = Number.parseInt(version, 10);
  if (major >= MINIMUM_NODE_MAJOR) return null;
  return `azure-artifacts-auth needs Node ${MINIMUM_NODE_MAJOR} or later; this is Node ${version}.`;
}
