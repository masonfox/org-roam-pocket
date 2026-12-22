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

posix('gives up after three failures', () => {
  const { status, calls } = pull(9);
  expect(status).toBe(1);
  expect(calls).toHaveLength(3);
});
