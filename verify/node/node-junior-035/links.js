// Stand-in for the signed-link helper, imported by the snippet as './links.js'.
/**
 * @param {string} to
 * @returns {string}
 */
export function unsubscribeUrl(to) {
  return `https://parcelly.example/unsubscribe?u=${encodeURIComponent(to)}`;
}
