/**
 * deployment spec, "Publish pushes are retried". `docker`, `git` and `sleep`
 * are stubs; nothing is pushed.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'ghcr-push.sh');
const REF = 'ghcr.io/example/image:1';

function push(failures: number, git?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'ghcr-push-'));
  const stub = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub('docker', `echo "$@" >> "${dir}/calls"; [ "$(wc -l < "${dir}/calls")" -gt ${failures} ]`);
  stub('sleep', `echo "$1" >> "${dir}/sleeps"`);
  if (git !== undefined) stub('git', git.replaceAll('$DIR', dir));
  const run = spawnSync('bash', [SCRIPT, REF], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      ...(git === undefined ? {} : { REQUIRE_MAIN_HEAD: 'abc' }),
    },
  });
  const lines = (name: string) =>
    existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim().split('\n') : [];
  const result = {
    status: run.status,
    out: run.stdout,
    calls: lines('calls'),
    sleeps: lines('sleeps'),
  };
  rmSync(dir, { recursive: true });
  return result;
}

const posix = it.skipIf(process.platform === 'win32');

posix('pushes once when the first attempt succeeds', () => {
  const { status, calls, sleeps } = push(0);
  expect(status).toBe(0);
  expect(calls).toEqual([`push ${REF}`]);
  expect(sleeps).toEqual([]);
});

posix('succeeds on the third attempt, after 5s and 15s, logging each attempt', () => {
  const { status, out, calls, sleeps } = push(2);
  expect(status).toBe(0);
  expect(calls).toEqual(Array(3).fill(`push ${REF}`));
  expect(sleeps).toEqual(['5', '15']);
  for (const n of [1, 2, 3]) expect(out).toContain(`push attempt ${n} of 3: ${REF}`);
  expect(out).toContain(`::warning::push attempt 2 of 3 failed: ${REF}`);
  expect(out).toContain(`pushed ${REF} on attempt 3 of 3`);
});

posix('fails after three failures', () => {
  const { status, out, calls, sleeps } = push(9);
  expect(status).toBe(1);
  expect(calls).toHaveLength(3);
  expect(sleeps).toEqual(['5', '15']);
  expect(out).toContain(`::error::could not push ${REF}`);
});

posix('pushes while the required commit heads main', () => {
  const { status, calls } = push(0, `printf 'abc\\trefs/heads/main\\n'`);
  expect(status).toBe(0);
  expect(calls).toEqual([`push ${REF}`]);
});

posix('stops without pushing again when main moves between attempts', () => {
  const git = `if [ -e "$DIR/moved" ]; then h=def; else h=abc; : > "$DIR/moved"; fi
printf '%s\\trefs/heads/main\\n' "$h"`;
  const { status, out, calls } = push(9, git);
  expect(status).toBe(0);
  expect(calls).toHaveLength(1);
  expect(out).toContain('main is now at def, not abc');
});

posix('fails without pushing when the head of main cannot be read', () => {
  const { status, calls } = push(0, 'exit 128');
  expect(status).toBe(1);
  expect(calls).toEqual([]);
});
