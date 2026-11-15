// Stand-in for the campaign service client, imported by the snippet as './campaigns.js'.
// The test replaces it with vi.mock and answers each lookup by hand.
/**
 * @param {string} id
 * @returns {Promise<{ name: string } | undefined>}
 */
export async function lookupCampaign(id) {
  void id;
  return undefined;
}
