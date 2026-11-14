// Stand-in for the portal's ticket service, imported by the snippet as './tickets'.
// A real ticket is random and single-use; this one is derived from the user so tests can read it.
export async function issueTicket(userId: string): Promise<string> {
  return `ST-${userId}`;
}
