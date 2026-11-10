// Stub for the snippet's `./sessionStore` import: an in-memory session store.
import { randomBytes } from 'node:crypto';
import type { ProviderIdentity } from './identityProvider';

export const createdSessions = new Map<string, ProviderIdentity>();

export const sessions = {
  async create(identity: ProviderIdentity, _ttlSeconds: number): Promise<string> {
    const sessionId = randomBytes(32).toString('base64url');
    createdSessions.set(sessionId, identity);
    return sessionId;
  },
};
