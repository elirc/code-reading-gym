// Stand-in for the account service client, imported by the snippet as './accounts.js'.
// The test replaces it with vi.mock and answers each lookup by hand.
/**
 * @param {string} id
 * @returns {Promise<{ plan: string, country: string } | undefined>}
 */
export async function lookupAccount(id) {
  void id;
  return undefined;
}
