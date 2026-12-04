import { exchangeFederatedToken } from './entra.js';
import { AuthError } from './errors.js';
import { decodeJwtClaims, getGitHubOidcToken } from './github-oidc.js';

export const AZURE_DEVOPS_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';

/**
 * Give me an Azure DevOps access token for this CI job.
 * @param {{ clientId: string, tenantId: string, env?: Record<string, string | undefined>, fetch?: typeof globalThis.fetch }} options
 * @returns {Promise<string>}
 */
export async function getAzureDevOpsToken({
  clientId,
  tenantId,
  env = process.env,
  fetch = globalThis.fetch,
}) {
  if (env.GITHUB_ACTIONS !== 'true') {
    throw new AuthError(
      'No supported CI system found. azure-artifacts-auth signs in from GitHub Actions only.',
    );
  }
  const assertion = await getGitHubOidcToken({ env, fetch });
  try {
    return await exchangeFederatedToken({
      tenantId,
      clientId,
      assertion,
      scope: AZURE_DEVOPS_SCOPE,
      fetch,
    });
  } catch (error) {
    if (error instanceof AuthError && error.message.startsWith('Entra rejected the sign-in')) {
      const { sub, aud, iss } = decodeJwtClaims(assertion);
      throw new AuthError(`${error.message} The GitHub token had sub=${sub}, aud=${aud}, iss=${iss}.`);
    }
    throw error;
  }
}
