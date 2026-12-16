/**
 * The only place the app starts a `git` process. Every call goes through
 * {@link runGit}, which runs the system git with a fixed, isolated
 * environment: no user or system config (so hooks, signing, autocrlf and
 * aliases on the host cannot change behavior), no prompts, literal pathspecs.
 * Before anything starts, the full argument vector passes the forbidden-flag
 * guard (./guard.ts): a force push or a reset onto the remote branch rejects.
 */
import { spawn } from 'node:child_process';
import { assertSafeGitArgs } from './guard';

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout as bytes (blob contents read with `cat-file --batch`); absent on a timeout. */
  raw?: Buffer;
}

export interface GitEnvOptions {
  /** Value for GIT_SSH_COMMAND (deploy key, pinned host keys); omitted when undefined. */
  sshCommand?: string | undefined;
  /** Extra variables (author and committer identity). */
  extra?: Record<string, string>;
}

/** Config forced on every invocation (`git -c ...`), ahead of the subcommand. */
const FIXED_CONFIG = [
  'core.autocrlf=false',
  'core.eol=lf',
  'core.safecrlf=false',
  'core.quotePath=false',
  'commit.gpgSign=false',
  'tag.gpgSign=false',
  'rebase.autoStash=false',
  'pull.rebase=true',
  'advice.detachedHead=false',
  'init.defaultBranch=main',
  // A mirror remote would push every ref with force; never honor it.
  'remote.origin.mirror=false',
];

export function gitEnv(opts: GitEnvOptions = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  // Keep the host environment (PATH, HOME, SYSTEMROOT on Windows) minus any GIT_*
  // and SSH_* variables, which could redirect the repository or the credentials.
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^(GIT_|SSH_)/i.test(k)) env[k] = v;
  }
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_LITERAL_PATHSPECS: '1',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
    LANGUAGE: 'C',
  });
  if (opts.sshCommand !== undefined) env.GIT_SSH_COMMAND = opts.sshCommand;
  if (opts.extra) Object.assign(env, opts.extra);
  return env;
}

export interface RunOptions extends GitEnvOptions {
  cwd: string;
  /** Text written to git's stdin. */
  input?: string;
  /**
   * Kill git after this many milliseconds and resolve with code -1 and stderr
   * `git timed out` (classified as a network failure). No limit when omitted.
   */
  timeoutMs?: number | undefined;
  /** Test hook: leave stdin open (as a pipe) so git waits on it. */
  keepStdinOpen?: boolean;
}

/** stderr of a git run killed by {@link RunOptions.timeoutMs}. */
export const GIT_TIMED_OUT = 'git timed out';

/** After a timeout kill, how long to wait for git to exit before resolving anyway. */
const KILL_WAIT_MS = 2000;

/** Full argument vector passed to the git binary for `args`. */
export function gitArgv(args: readonly string[]): string[] {
  return [...FIXED_CONFIG.flatMap((c) => ['-c', c]), ...args];
}

/**
 * Runs `git <args>` and resolves with its exit code and output; never rejects on
 * a non-zero exit. Rejects with ForbiddenGitCommandError, without starting git,
 * when the guard refuses the arguments.
 */
export function runGit(args: readonly string[], opts: RunOptions): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const argv = gitArgv(args);
    assertSafeGitArgs(argv);
    const child = spawn('git', argv, {
      cwd: opts.cwd,
      env: gitEnv(opts),
      // stdin only when there is input: git may exit before reading an unused pipe.
      stdio: [opts.input === undefined && !opts.keepStdinOpen ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // POSIX: own process group, so a timeout also kills the transport helper
      // (git-remote-http, ssh) that git started.
      detached: process.platform !== 'win32',
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout?.on('data', (b: Buffer) => out.push(b));
    child.stderr?.on('data', (b: Buffer) => err.push(b));
    let settled = false;
    const timer =
      opts.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            if (settled) return;
            settled = true;
            if (process.platform === 'win32') {
              // Windows has no signals or process groups: kill() terminates git.
              child.kill();
            } else {
              try {
                if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
              } catch {
                child.kill('SIGKILL');
              }
            }
            // Do not wait for 'close': a helper that outlives git can hold the
            // stderr pipe open, and 'close' would then never fire.
            child.stdout?.destroy();
            child.stderr?.destroy();
            child.stdin?.destroy();
            const finish = () =>
              resolve({
                code: -1,
                stdout: Buffer.concat(out).toString('utf8'),
                stderr: GIT_TIMED_OUT,
              });
            // But wait for git itself to exit (at most KILL_WAIT_MS): killing is
            // asynchronous, and a caller that goes on to delete the folder git
            // ran in would otherwise race it (EPERM on Windows under load).
            if (child.exitCode !== null || child.signalCode !== null) return finish();
            const cap = setTimeout(finish, KILL_WAIT_MS);
            child.once('exit', () => {
              clearTimeout(cap);
              finish();
            });
          }, opts.timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(out);
      resolve({
        code: code ?? -1,
        stdout: raw.toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        raw,
      });
    });
    if (child.stdin && opts.keepStdinOpen) {
      child.stdin.on('error', () => undefined);
    } else if (child.stdin) {
      // A git that exits without reading all of stdin closes the pipe (EPIPE):
      // its exit code and stderr already say what happened.
      child.stdin.on('error', () => undefined);
      child.stdin.end(opts.input);
    }
  });
}

/** Single-quotes a value for the POSIX shell that git uses to run GIT_SSH_COMMAND. */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * GIT_SSH_COMMAND for the deploy key: only that key, host keys checked
 * strictly against the pinned known_hosts file, never interactive.
 */
export function sshCommand(keyFile: string, knownHostsFile: string): string {
  return [
    'ssh',
    '-i',
    shellQuote(keyFile),
    '-o',
    'IdentitiesOnly=yes',
    '-o',
    'IdentityAgent=none',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    `UserKnownHostsFile=${shellQuote(knownHostsFile)}`,
    '-o',
    'GlobalKnownHostsFile=/dev/null',
    '-o',
    'UpdateHostKeys=no',
    '-o',
    'ConnectTimeout=20',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=2',
  ].join(' ');
}
