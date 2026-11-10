// Stub for the snippet's `./pendingLogins` import: an in-memory, single-use store keyed by state.
export interface PendingLogin {
  codeVerifier: string;
  returnTo: string | undefined;
}

const store = new Map<string, PendingLogin>();

export const pendingLogins = {
  async save(state: string, login: PendingLogin, _ttlSeconds: number): Promise<void> {
    store.set(state, login);
  },

  /** Returns the pending login and deletes it, so a state value works once. */
  async take(state: string): Promise<PendingLogin | undefined> {
    const login = store.get(state);
    store.delete(state);
    return login;
  },
};
