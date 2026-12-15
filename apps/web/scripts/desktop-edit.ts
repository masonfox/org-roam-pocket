/**
 * The `desktop-edit` helper of review mode (batch 6 decision R1): appends an
 * org comment line to ONE tracked fixture file of the "Emacs" clone, commits
 * it as `#desktop: UPDATE <file>` and pushes it to the temporary bare remote,
 * for the stale-base check by hand.
 *
 * fixture-server.ts installs it as a git alias in the Emacs clone with the
 * clone, the bare remote and an empty config file baked in as absolute paths:
 *
 *   node desktop-edit.ts <clone> <bare> <empty-config> <file>
 *
 * Confinement, checked before anything is written:
 * - <clone> and <bare> are inside one `orp-remote-*` root directly inside the
 *   OS temp directory, and <empty-config> is in that root;
 * - <file> is a plain relative path with `/` separators (no absolute path,
 *   drive letter, backslash, `.` or `..` segment, pathspec magic or control
 *   character), names a tracked regular file (mode 100644, not a symlink) and
 *   resolves to itself inside the clone (no symlinked folder on the way);
 * - every nested git runs without inherited git configuration: all `GIT_*`
 *   variables (GIT_CONFIG_PARAMETERS, GIT_CONFIG_COUNT/KEY/VALUE, GIT_DIR...)
 *   are dropped, GIT_CONFIG_NOSYSTEM=1 and GIT_CONFIG_GLOBAL is the empty file;
 * - the clone's own config has no pushurl and no url.* rewrite, and git pulls
 *   from and pushes to the absolute bare path, never a remote name.
 *
 * Runs with plain `node` (type stripping): node: imports only.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, lstatSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BRANCH = 'main';
const ROOT_PREFIX = 'orp-remote-';

/** Thrown for anything the helper refuses; nothing has been written. */
export class Refused extends Error {}

/**
 * Why `file` is not acceptable as a fixture path, or null when its shape is
 * fine (whether it is tracked is checked against the clone afterwards).
 */
export function pathProblem(file: string): string | null {
  if (file === '') return 'empty path';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(file)) return 'control character in path';
  if (file.includes('\\')) return 'backslash in path (use /)';
  if (file.startsWith('/')) return 'absolute path';
  if (/^[A-Za-z]:/.test(file)) return 'drive letter in path';
  if (file.startsWith(':')) return 'pathspec magic';
  if (/[*?[\]]/.test(file)) return 'wildcard in path';
  for (const seg of file.split('/')) {
    if (seg === '' || seg === '.' || seg === '..') return `"${seg}" segment in path`;
  }
  return null;
}

/** The environment of every nested git: the host's minus all GIT_* variables. */
export function cleanEnv(emptyConfig: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^(GIT_|SSH_)/i.test(k)) env[k] = v;
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: emptyConfig,
    GIT_TERMINAL_PROMPT: '0',
    GIT_LITERAL_PATHSPECS: '1',
  };
}

const FIXED = [
  'protocol.allow=never',
  'protocol.file.allow=always',
  'core.hooksPath=.git/no-hooks',
  'commit.gpgSign=false',
  'core.autocrlf=false',
];

const inside = (parent: string, child: string) => {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && join(parent, rel) === child;
};

export interface Paths {
  clone: string;
  bare: string;
  emptyConfig: string;
}

/** Checks the baked-in paths; returns their real paths. */
export function checkPaths(p: Paths): Paths {
  const tmp = realpathSync.native(tmpdir());
  const clone = realpathSync.native(p.clone);
  const bare = realpathSync.native(p.bare);
  const emptyConfig = realpathSync.native(p.emptyConfig);
  const root = dirname(clone);
  if (dirname(root) !== tmp || !basename(root).startsWith(ROOT_PREFIX)) {
    throw new Refused('the clone is not inside a temporary orp-remote-* root');
  }
  if (!inside(root, bare)) throw new Refused('the bare remote is outside the temporary root');
  if (dirname(emptyConfig) !== root) throw new Refused('the config file is outside the root');
  if (!lstatSync(emptyConfig).isFile() || lstatSync(emptyConfig).size !== 0) {
    throw new Refused('the global config stand-in is not an empty file');
  }
  return { clone, bare, emptyConfig };
}

function makeGit(p: Paths) {
  const env = cleanEnv(p.emptyConfig);
  return (args: string[], okCodes = [0]) => {
    const r = spawnSync('git', [...FIXED.flatMap((c) => ['-c', c]), ...args], {
      cwd: p.clone,
      env,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.error) throw r.error;
    if (!okCodes.includes(r.status ?? -1)) {
      throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    }
    return { code: r.status ?? -1, stdout: r.stdout };
  };
}

/** Throws Refused unless `file` is a tracked regular file reached without symlinks. */
function checkFile(git: ReturnType<typeof makeGit>, clone: string, file: string): void {
  const problem = pathProblem(file);
  if (problem) throw new Refused(`${problem}: ${JSON.stringify(file)}`);
  const staged = git(['ls-files', '--stage', '-z', '--', file]).stdout.split('\0').filter(Boolean);
  const entry = staged.length === 1 ? /^(\d+) [0-9a-f]+ \d\t(.*)$/s.exec(staged[0] ?? '') : null;
  if (!entry || entry[2] !== file) throw new Refused(`not a tracked fixture file: ${file}`);
  if (entry[1] !== '100644') throw new Refused(`not a regular file (mode ${entry[1]}): ${file}`);
  const abs = join(clone, ...file.split('/'));
  let real: string;
  try {
    if (!lstatSync(abs).isFile()) throw new Refused(`not a regular file: ${file}`);
    real = realpathSync.native(abs);
  } catch (err) {
    if (err instanceof Refused) throw err;
    throw new Refused(`missing in the clone: ${file}`);
  }
  if (real !== abs) throw new Refused(`reached through a symlink: ${file}`);
}

/** Refuses when the clone's own config could send git somewhere else. */
function checkCloneConfig(git: ReturnType<typeof makeGit>): void {
  const rewrites = git(['config', '--local', '--get-regexp', '^url\\.'], [0, 1]);
  if (rewrites.code === 0) throw new Refused('the clone rewrites urls (url.*)');
  const pushurl = git(['config', '--local', '--get-regexp', '^remote\\..*\\.pushurl$'], [0, 1]);
  if (pushurl.code === 0) throw new Refused('the clone has a pushurl');
}

export function desktopEdit(paths: Paths, args: string[]): string {
  if (args.length !== 1) throw new Refused('expected exactly one fixture file, e.g. a/b.org');
  const [file] = args as [string];
  const p = checkPaths(paths);
  const git = makeGit(p);
  checkCloneConfig(git);
  checkFile(git, p.clone, file);
  git(['pull', '-q', '--rebase', p.bare, BRANCH]);
  checkFile(git, p.clone, file);
  appendFileSync(join(p.clone, ...file.split('/')), '\n# edited in the Emacs clone\n');
  git(['add', '--', file]);
  git(['commit', '-q', '-m', `#desktop: UPDATE ${file}`]);
  git(['push', '-q', p.bare, `HEAD:refs/heads/${BRANCH}`]);
  return git(['log', '--oneline', '-1']).stdout.trim();
}

/**
 * Whether this module is the script node was started with. Not
 * `import.meta.main`, which Node has only from 24.2 (package.json allows any
 * Node 24): the resolved `process.argv[1]` is compared with this file.
 */
function isEntryPoint(): boolean {
  const script = process.argv[1];
  if (!script) return false;
  const real = (path: string): string => {
    let out: string;
    try {
      out = realpathSync.native(path);
    } catch {
      out = resolve(path);
    }
    return process.platform === 'win32' ? out.toLowerCase() : out;
  };
  return real(script) === real(fileURLToPath(import.meta.url));
}

if (isEntryPoint()) {
  const [clone, bare, emptyConfig, ...rest] = process.argv.slice(2);
  try {
    if (!clone || !bare || !emptyConfig) throw new Refused('missing baked-in paths');
    console.log(desktopEdit({ clone, bare, emptyConfig }, rest));
  } catch (err) {
    console.error(`desktop-edit: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}
