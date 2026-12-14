/**
 * Task 2.6: the pinned GitHub host keys in deploy/github_known_hosts must be
 * exactly the keys whose SHA256 fingerprints GitHub publishes
 * (docs.github.com, "GitHub's SSH key fingerprints"). The fingerprint is
 * recomputed here from each key blob, offline.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shellQuote, sshCommand } from '../src/git/exec';

const PUBLISHED: Record<string, string> = {
  'ssh-rsa': 'SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s',
  'ecdsa-sha2-nistp256': 'SHA256:p2QAMXNIC1TJYWeIOttrVc98/R1BUFWu3/LiyKgUfQM',
  'ssh-ed25519': 'SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU',
};

const fingerprint = (blob: string) =>
  `SHA256:${createHash('sha256').update(Buffer.from(blob, 'base64')).digest('base64').replace(/=+$/, '')}`;

describe('pinned GitHub host keys', () => {
  const lines = readFileSync(new URL('../../../deploy/github_known_hosts', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.startsWith('#'));

  it('holds exactly one key per published type, for github.com only', () => {
    const types = lines.map((l) => l.split(' ')[1]).sort();
    expect(types).toEqual(Object.keys(PUBLISHED).sort());
    for (const l of lines) expect(l.split(' ')[0]).toBe('github.com');
  });

  it.each(lines.map((l) => [l.split(' ')[1]!, l]))(
    '%s matches the published fingerprint',
    (type, line) => {
      const [, keyType, blob] = line.split(' ');
      // The key blob starts with its own type name, length-prefixed.
      const raw = Buffer.from(blob!, 'base64');
      expect(raw.subarray(4, 4 + raw.readUInt32BE(0)).toString()).toBe(keyType);
      expect(fingerprint(blob!)).toBe(PUBLISHED[type]);
    },
  );
});

describe('ssh command for the deploy key', () => {
  it('checks host keys strictly against the pinned file only and never prompts', () => {
    const cmd = sshCommand('/run/secrets/notes_deploy_key', '/etc/ssh/ssh_known_hosts');
    expect(cmd).toContain("-i '/run/secrets/notes_deploy_key'");
    expect(cmd).toContain('StrictHostKeyChecking=yes');
    expect(cmd).toContain("UserKnownHostsFile='/etc/ssh/ssh_known_hosts'");
    expect(cmd).toContain('GlobalKnownHostsFile=/dev/null');
    expect(cmd).toContain('BatchMode=yes');
    expect(cmd).toContain('IdentitiesOnly=yes');
  });
  it('gives up on a stalled connection', () => {
    const cmd = sshCommand('/run/secrets/notes_deploy_key', '/etc/ssh/ssh_known_hosts');
    expect(cmd).toContain('-o ConnectTimeout=20');
    expect(cmd).toContain('-o ServerAliveInterval=15');
    expect(cmd).toContain('-o ServerAliveCountMax=2');
  });
  it('quotes paths for the shell', () => {
    expect(shellQuote("a b'c")).toBe(`'a b'\\''c'`);
  });
});
