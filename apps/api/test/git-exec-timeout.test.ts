/**
 * `runGit`'s time limit against a fake git process (the real-git smoke test is
 * in git-repo.test.ts): after the timeout kill, the promise waits for git's
 * 'exit' (not 'close', which a helper holding the pipes can delay forever),
 * and resolves after KILL_WAIT_MS (2 s) when 'exit' never comes.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GIT_TIMED_OUT, runGit } from '../src/git/exec';

/** A child process whose kill() does not make it exit. */
class FakeChild extends EventEmitter {
  pid: number | undefined = undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  stdin = null;
  stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  kill = vi.fn(() => true);
}

const children: FakeChild[] = [];

vi.mock('node:child_process', () => ({
  spawn: vi.fn(() => {
    const child = new FakeChild();
    children.push(child);
    return child;
  }),
}));

/** Starts a run with a 100 ms limit; `settled()` tells whether it resolved. */
function start() {
  let result: unknown;
  let done = false;
  void runGit(['status'], { cwd: '.', timeoutMs: 100 }).then((r) => {
    result = r;
    done = true;
  });
  const child = children.at(-1)!;
  return { child, settled: () => done, result: () => result };
}

beforeEach(() => {
  vi.useFakeTimers();
  children.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('runGit time limit (fake git)', () => {
  it('after the timeout, stays pending until git exits, then resolves as timed out', async () => {
    const run = start();
    await vi.advanceTimersByTimeAsync(100);
    // Killed: kill() on Windows (POSIX kills the process group; the fake has no pid).
    if (process.platform === 'win32') expect(run.child.kill).toHaveBeenCalled();
    expect(run.child.stdout.destroy).toHaveBeenCalled();
    expect(run.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(run.settled()).toBe(false);
    // 'exit' alone (no 'close'): resolved.
    run.child.signalCode = 'SIGKILL';
    run.child.emit('exit', null, 'SIGKILL');
    await vi.advanceTimersByTimeAsync(0);
    expect(run.settled()).toBe(true);
    expect(run.result()).toMatchObject({ code: -1, stderr: GIT_TIMED_OUT });
  });

  it('resolves after the 2 s cap when git never exits', async () => {
    const run = start();
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(1999);
    expect(run.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(run.settled()).toBe(true);
    expect(run.result()).toMatchObject({ code: -1, stderr: GIT_TIMED_OUT });
  });
});
