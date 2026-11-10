// Stub for the snippet's `./identityProvider` import: an in-memory stand-in for the OAuth client.
// No network. `exchangeCode` accepts exactly one code and checks the PKCE verifier it is handed.
import { createHash } from 'node:crypto';

export interface ProviderIdentity {
  subject: string;
  email: string;
}

export const VALID_CODE = 'code-from-provider';

let lastChallenge: string | undefined;

export const identityProvider = {
  authorizeUrl(params: { state: string; redirectUri: string; codeChallenge: string }): string {
    lastChallenge = params.codeChallenge;
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: 'ledgerly-web',
      redirect_uri: params.redirectUri,
      state: params.state,
      code_challenge: params.codeChallenge,
      code_challenge_method: 'S256',
    });
    return `https://id.provider.example/authorize?${query.toString()}`;
  },

  async exchangeCode(params: { code: string; codeVerifier: string; redirectUri: string }): Promise<ProviderIdentity> {
    const challenge = createHash('sha256').update(params.codeVerifier).digest('base64url');
    if (params.code !== VALID_CODE || challenge !== lastChallenge) {
      throw new Error('invalid_grant');
    }
    return { subject: 'user-1842', email: 'dana@ledgerly.example' };
  },
};
