#!/usr/bin/env node
// Checks the reference compose file (task 14.1; deployment spec, scenario "Compose file").
//   node scripts/compose-check.mjs [deploy/compose.yaml]
// Copies the compose file into a temporary directory next to `.env.example` as `.env`
// and a dummy secret file (nothing real), runs `docker compose config --format json`
// there and asserts on the resolved model:
//   - exactly one service, using the published GHCR image
//   - no published host port
//   - attached only to an external network (the tunnel's)
//   - restart: unless-stopped
//   - /data is a volume; the env file is `.env`; the deploy key is a compose secret
//     at /run/secrets/notes_deploy_key
// Needs Docker with the compose plugin. Plain Node, no dependencies (CI runs it
// in the docker-build job, which has no npm install).
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const composeFile = resolve(process.argv[2] ?? join(root, 'deploy', 'compose.yaml'));
const IMAGE = 'ghcr.io/masonfox/org-roam-pocket:latest';
const KEY_TARGET = '/run/secrets/notes_deploy_key';

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

const dir = mkdtempSync(join(tmpdir(), 'orp-compose-'));
let model;
try {
  copyFileSync(composeFile, join(dir, 'compose.yaml'));
  copyFileSync(join(root, '.env.example'), join(dir, '.env'));
  writeFileSync(join(dir, 'notes_deploy_key'), 'dummy, not a key\n', { mode: 0o600 });
  const out = execFileSync(
    'docker',
    ['compose', '-f', join(dir, 'compose.yaml'), 'config', '--format', 'json'],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  model = JSON.parse(out);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('docker compose config: ok');

const services = Object.entries(model.services ?? {});
check(services.length === 1, `expected one service, found ${services.length}`);
const [name, svc] = services[0] ?? ['', {}];

check(svc.image === IMAGE, `service ${name}: image is ${svc.image}, expected ${IMAGE}`);
check(
  !svc.ports || svc.ports.length === 0,
  `service ${name}: publishes host ports ${JSON.stringify(svc.ports)}`,
);
check(svc.network_mode === undefined, `service ${name}: sets network_mode ${svc.network_mode}`);
check(
  svc.restart === 'unless-stopped',
  `service ${name}: restart is ${svc.restart}, expected unless-stopped`,
);

const netNames = Object.keys(svc.networks ?? {});
check(netNames.length > 0, `service ${name}: attached to no network`);
for (const n of netNames) {
  check(model.networks?.[n]?.external === true, `network ${n} is not external (tunnel network)`);
}

const data = (svc.volumes ?? []).find((v) => v.target === '/data');
check(data?.type === 'volume', `service ${name}: /data is not a volume`);

const env = svc.environment ?? {};
check(
  typeof env.NOTES_REMOTE === 'string' && env.NOTES_REMOTE.length > 0,
  `service ${name}: NOTES_REMOTE not loaded from .env`,
);

const secret = (svc.secrets ?? []).find((s) => s.target === KEY_TARGET);
check(secret !== undefined, `service ${name}: no secret mounted at ${KEY_TARGET}`);
check(
  secret === undefined || typeof model.secrets?.[secret.source]?.file === 'string',
  `secret ${secret?.source}: not a file secret`,
);

if (failures.length > 0) {
  for (const f of failures) console.error(`compose-check: FAIL ${f}`);
  process.exit(1);
}
console.log(
  `compose-check: ok (one service, ${IMAGE}, no published port, external network ` +
    `${netNames.map((n) => model.networks[n].name).join(', ')}, restart unless-stopped, ` +
    `/data volume, .env, secret at ${KEY_TARGET})`,
);
