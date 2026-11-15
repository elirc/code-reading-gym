// The job API client's types, as the snippet imports them.
export type JobStatus = 'queued' | 'running' | 'failed' | 'succeeded' | 'cancelled';

export interface Job {
  id: string;
  name: string;
  queue: string;
  status: JobStatus;
  attempt: number;
  maxAttempts: number;
  lastError: string | null;
}
