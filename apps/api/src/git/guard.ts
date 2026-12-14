/**
 * Forbidden-flag guard (task 2.3; design D4; `sync-and-conflict` "Fast-forward-only
 * writes"). {@link runGit} checks every argument vector here before starting
 * git, so no code path can force-push, delete or overwrite the remote branch,
 * or hard-reset onto the remote branch.
 *
 * Rejected:
 *   push   --force, -f (alone or bundled, e.g. -uf), --force-with-lease[=...],
 *          --force-if-includes, --mirror, --delete, -d, --prune, a `+refspec`,
 *          and a deleting refspec (`:dst`)
 *   reset  --hard (any target), and any mode whose target is the remote branch
 *          (`origin/...`, `refs/remotes/...`, `@{upstream}`, `@{u}`, `@{push}`)
 */
export class ForbiddenGitCommandError extends Error {
  constructor(reason: string) {
    super(`forbidden git command: ${reason}`);
    this.name = 'ForbiddenGitCommandError';
  }
}

/** Global options (before the subcommand) that take a separate value. */
const GLOBAL_WITH_VALUE = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace']);

/** Splits `args` into the subcommand and its own arguments. */
export function splitSubcommand(args: readonly string[]): { sub: string; rest: string[] } {
  let i = 0;
  while (i < args.length) {
    const a = args[i] ?? '';
    if (GLOBAL_WITH_VALUE.has(a)) {
      i += 2;
      continue;
    }
    if (a.startsWith('-')) {
      i += 1;
      continue;
    }
    return { sub: a, rest: args.slice(i + 1) };
  }
  return { sub: '', rest: [] };
}

const PUSH_LONG_FORBIDDEN = [
  '--force',
  '--force-with-lease',
  '--force-if-includes',
  '--mirror',
  '--delete',
  '--prune',
];
/** Short push options that force or delete (also inside a bundle like `-uf`). */
const PUSH_SHORT_FORBIDDEN = new Set(['f', 'd']);
/** Short push options that take a value (the rest of the bundle is that value). */
const PUSH_SHORT_WITH_VALUE = new Set(['o']);

function checkPush(rest: readonly string[]): void {
  let options = true;
  for (const a of rest) {
    if (options && a === '--') {
      options = false;
      continue;
    }
    if (options && a.startsWith('--')) {
      const name = a.split('=', 1)[0] ?? a;
      if (PUSH_LONG_FORBIDDEN.includes(name)) throw new ForbiddenGitCommandError(`push ${name}`);
      continue;
    }
    if (options && a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        if (PUSH_SHORT_WITH_VALUE.has(ch)) break;
        if (PUSH_SHORT_FORBIDDEN.has(ch)) throw new ForbiddenGitCommandError(`push -${ch}`);
      }
      continue;
    }
    if (a.startsWith('+')) throw new ForbiddenGitCommandError('push with a +refspec');
    if (a.startsWith(':')) throw new ForbiddenGitCommandError('push with a deleting refspec');
  }
}

const REMOTE_BRANCH_RE = /^(?:origin\/|refs\/remotes\/)|@\{(?:u|upstream|push)\}/i;

function checkReset(rest: readonly string[]): void {
  let options = true;
  for (const a of rest) {
    if (options && a === '--') {
      options = false;
      continue;
    }
    if (options && a === '--hard') throw new ForbiddenGitCommandError('reset --hard');
    if (options && a.startsWith('-')) continue;
    if (REMOTE_BRANCH_RE.test(a)) {
      throw new ForbiddenGitCommandError('reset onto the remote branch');
    }
  }
}

/** Throws {@link ForbiddenGitCommandError} when `args` would force or rewrite the remote branch. */
export function assertSafeGitArgs(args: readonly string[]): void {
  const { sub, rest } = splitSubcommand(args);
  if (sub === 'push') checkPush(rest);
  else if (sub === 'reset') checkReset(rest);
}
