// Stand-in for the email provider client, imported by the snippet as './transport.js'.
// It records every message it is given and answers with an id numbered from the last reset.
/** @type {Array<Record<string, unknown>>} */
export const sent = [];

export const transport = {
  /**
   * @param {Record<string, unknown>} message
   * @returns {Promise<{ messageId: string, accepted: unknown[] }>}
   */
  async send(message) {
    sent.push(structuredClone(message));
    return { messageId: `msg-${sent.length}`, accepted: [message.to] };
  },
};
