// Stand-in for the HTML email templates, imported by the snippet as './templates.js'.
/**
 * @param {string} body
 * @param {{ unsubscribeLink: string }} options
 * @returns {string}
 */
export function renderHtml(body, options) {
  return `<p>${body}</p><footer><a href="${options.unsubscribeLink}">Unsubscribe</a></footer>`;
}
