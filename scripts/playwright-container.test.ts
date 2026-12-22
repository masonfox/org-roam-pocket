/**
 * ci-pipeline spec, "Browser jobs use the pinned image": the pull is retried.
 * `docker`, `timeout` and `sleep` are stubs; nothing is pulled.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'playwright-container.sh');

function pull(failures: number) {
  const dir = mkdtempSync(join(tmpdir(), 'pw-pull-'));
  const stub = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub('docker', `echo "$@" >> "${dir}/calls"; [ "$(wc -l < "${dir}/calls")" -gt ${failures} ]`);
  stub('timeout', 'shift 2; exec "$@"');
  stub('sleep', 'exit 0');
  const run = spawnSync('bash', [SCRIPT, 'pull'], {
    env: { PATH: `${dir}:${process.env.PATH}`, PLAYWRIGHT_IMAGE: 'example/image:1' },
  });
  const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n');
  rmSync(dir, { recursive: true });
  return { status: run.status, calls };
}

const posix = it.skipIf(process.platform === 'win32');

posix('succeeds on the third attempt', () => {
  const { status, calls } = pull(2);
  expect(status).toBe(0);
  expect(calls).toEqual(Array(3).fill('pull example/image:1'));
});

posix('run downloads nothing and uses the runner user and Node', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pw-run-'));
  writeFileSync(join(dir, 'docker'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\n`);
  chmodSync(join(dir, 'docker'), 0o755);
  const run = spawnSync('bash', [SCRIPT, 'run', 'npm', 'run', 'e2e'], {
    cwd: dir,
    env: { PATH: `${dir}:${process.env.PATH}`, PLAYWRIGHT_IMAGE: 'example/image:1' },
  });
  const args = readFileSync(join(dir, 'args'), 'utf8').trim().split('\n');
  rmSync(dir, { recursive: true });
  expect(run.status).toBe(0);
  expect(args).toContain('--pull=never');
  expect(args).toContain('--network=host');
  expect(args).toContain('--user');
  expect(args.some((a) => a.endsWith(':/opt/node:ro'))).toBe(true);
  expect(args.some((a) => a.startsWith('PATH=/opt/node/bin:'))).toBe(true);
  expect(args.slice(-4)).toEqual(['example/image:1', 'npm', 'run', 'e2e']);
});

posix('every attempt timing out still fits the 8-minute pull step', () => {
  const script = readFileSync(SCRIPT, 'utf8');
  const [, kill, limit] = /timeout --kill-after=(\d+) (\d+) docker pull/u.exec(script)!;
  const pause = Number(/then sleep (\d+)/u.exec(script)![1]);
  expect(3 * (Number(limit) + Number(kill)) + 2 * pause).toBeLessThan(8 * 60);
});

posix('gives up after three failures', () => {
  const { status, calls } = pull(9);
  expect(status).toBe(1);
  expect(calls).toHaveLength(3);
});
