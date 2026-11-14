// Stand-in for the queue's persistence client, imported by the snippet as './jobStore.js'.
// Each test replaces `enqueue` with vi.spyOn; the default resolves at once.
export const jobStore = {
  /**
   * @param {unknown} job
   * @returns {Promise<void>}
   */
  async enqueue(job) {
    void job;
  },
};
