// Child-process helpers for the verify runner: no shell, argument arrays (safe with spaces in
// paths), a hard timeout that kills the whole process tree, and a small slot-aware worker pool.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';

export interface RunResult {
  /** Exit code; null when the process was killed or could not start. */
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Set when the process could not be spawned at all. */
  spawnError: string | null;
  ms: number;
}

const live = new Set<ChildProcess>();

export function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === 'win32') {
    // /T takes the whole tree (pytest/vitest workers included), /F forces it.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* already gone */ } }
  }
}

let hooked = false;
function hookExit(): void {
  if (hooked) return;
  hooked = true;
  const cleanup = () => { for (const c of live) killTree(c); live.clear(); };
  process.on('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) {
    process.on(sig, () => { cleanup(); process.exit(130); });
  }
  // If whoever launched the runner goes away (a cancelled session), stop instead of running on.
  const parent = process.ppid;
  const watch = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') { cleanup(); process.exit(143); }
    }
  }, 3000);
  watch.unref();
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd: string; env?: Record<string, string | undefined>; timeoutMs: number },
): Promise<RunResult> {
  hookExit();
  const started = Date.now();
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: { ...process.env, ...opts.env },
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32', // own process group on POSIX so the tree can be killed
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: '', timedOut: false, spawnError: (e as Error).message, ms: Date.now() - started });
      return;
    }
    live.add(child);
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    let settled = false;
    child.stdout?.on('data', (d: Buffer) => out.push(d));
    child.stderr?.on('data', (d: Buffer) => err.push(d));
    const finish = (code: number | null, spawnError: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      live.delete(child);
      resolve({
        code, timedOut, spawnError,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        ms: Date.now() - started,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // If the kill does not produce a close event (stuck pipes), settle anyway.
      setTimeout(() => finish(null, null), 5000).unref();
    }, opts.timeoutMs);
    child.on('error', (e) => finish(null, e.message));
    child.on('close', (code) => finish(code, null));
  });
}

/** Run `fn` over `items` with at most `limit` in flight. `slot` is a stable 0..limit-1 worker index. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, slot: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (slot: number) => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, slot);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, (_, slot) => worker(slot)));
  return results;
}

/** Last `n` non-empty lines of some tool output, for compact failure details. */
export function tail(text: string, n = 12): string {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  return lines.slice(-n).join('\n');
}
