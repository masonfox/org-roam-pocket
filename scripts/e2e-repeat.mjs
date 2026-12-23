/**
 * The "repeat one e2e test N times" workflow (.github/workflows/e2e-repeat.yml).
 * No dependencies: it runs with the runner's Node before `npm ci`.
 *
 *   node e2e-repeat.mjs validate   check the inputs (env INPUT_*), write step outputs
 *   node e2e-repeat.mjs prepare    in the checkout under test: the spec exists, and
 *                                  take the Playwright image from its ci.yml
 *   node e2e-repeat.mjs summary    write "N failed / M runs" to the job summary
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MAX_REPEAT = 500;
const SPEC = /^(?:apps\/web\/)?(e2e\/[A-Za-z0-9][A-Za-z0-9._-]*\.spec\.ts)$/u;
const IMAGE =
  /^ {2}PLAYWRIGHT_IMAGE: (mcr\.microsoft\.com\/playwright:v\d+\.\d+\.\d+-noble@sha256:[0-9a-f]{64})$/mu;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const oneLine = (name, value) => {
  // A line break would let a value add its own step outputs.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/u.test(value)) throw new Error(`${name} must be a single line`);
  return value;
};

/**
 * `project` and `grep` are literal text matched against the full test title.
 * The Playwright config declares no projects: the device names ("Pixel 7
 * Chromium") are describe titles, so both inputs become one --grep.
 */
export function validate({ spec = '', grep = '', project = '', repeat = '', ref = '' }) {
  const path = SPEC.exec(spec)?.[1];
  if (!path) {
    throw new Error(
      `spec must be a test file in apps/web/e2e (for example e2e/date-picker.spec.ts), got ${JSON.stringify(spec)}`,
    );
  }
  const count = repeat === '' ? 50 : Number(repeat);
  if (!/^([1-9]\d*)?$/u.test(repeat) || count > MAX_REPEAT) {
    throw new Error(
      `repeat must be a whole number from 1 to ${MAX_REPEAT}, got ${JSON.stringify(repeat)}`,
    );
  }
  // A fork's pull request head is reachable through refs/pull/*: not accepted.
  if (ref.startsWith('-') || /^(refs\/)?pull\//u.test(ref)) {
    throw new Error(`ref must be a branch, tag or commit of this repository, got ${ref}`);
  }
  oneLine('ref', ref);
  const texts = [oneLine('project', project), oneLine('grep', grep)].filter(Boolean);
  const pattern =
    texts.length > 1
      ? texts.map((t) => `(?=.*${escapeRegex(t)})`).join('')
      : texts.map(escapeRegex).join('');
  return {
    // Playwright reads the file argument as a regular expression.
    spec: `/${escapeRegex(path)}$`,
    path,
    repeat: String(count),
    pattern,
  };
}

export function imageFrom(ciYml) {
  const image = IMAGE.exec(ciYml)?.[1];
  if (!image) throw new Error('no digest-pinned PLAYWRIGHT_IMAGE in .github/workflows/ci.yml');
  return image;
}

const cell = (s) => s.replace(/[|\\`<>[\]]/gu, '\\$&').replace(/\s+/gu, ' ');

/** `report` is Playwright's JSON report, or null when the run wrote none. */
export function summarize(report) {
  if (!report) {
    return '## No result\n\nPlaywright wrote no report: the run stopped before the tests finished. See the job log.\n';
  }
  const { expected = 0, unexpected = 0, flaky = 0, skipped = 0 } = report.stats;
  const failed = unexpected + flaky;
  // In the headline: a run cut short must not read as a clean one.
  const notRun = skipped ? ` (${skipped} skipped or not run)` : '';
  const lines = [`## ${failed} failed / ${expected + failed} runs${notRun}`, ''];
  const errors = (report.errors ?? []).map(
    (e) =>
      String(e.message ?? e)
        // eslint-disable-next-line no-control-regex
        .replace(/\u001b\[[0-9;]*m/gu, '')
        .split('\n')[0],
  );
  if (errors.length) lines.push('Errors outside tests:', ...errors.map((e) => `- ${cell(e)}`), '');

  const byTitle = new Map();
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      const title = [...titles, spec.title].join(' › ');
      for (const t of spec.tests ?? []) {
        if (t.status === 'skipped') continue;
        const row = byTitle.get(title) ?? { failed: 0, runs: 0 };
        row.runs += 1;
        if (t.status !== 'expected') row.failed += 1;
        byTitle.set(title, row);
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  // The top-level suite is the file: its title is left out.
  for (const file of report.suites ?? []) walk(file, []);
  if (byTitle.size) {
    lines.push('| Test | Failed | Runs |', '|---|---|---|');
    for (const [title, row] of byTitle)
      lines.push(`| ${cell(title)} | ${row.failed} | ${row.runs} |`);
  }
  return `${lines.join('\n')}\n`;
}

const append = (variable, text) => appendFileSync(process.env[variable], text);
const outputs = (values) =>
  append(
    'GITHUB_OUTPUT',
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );

function main(command) {
  const env = process.env;
  if (command === 'validate') {
    outputs(
      validate({
        spec: env.INPUT_SPEC,
        grep: env.INPUT_GREP,
        project: env.INPUT_PROJECT,
        repeat: env.INPUT_REPEAT,
        ref: env.INPUT_REF,
      }),
    );
  } else if (command === 'prepare') {
    const file = `apps/web/${env.SPEC_PATH}`;
    if (!existsSync(file)) throw new Error(`${file} does not exist at this ref`);
    outputs({ image: imageFrom(readFileSync('.github/workflows/ci.yml', 'utf8')) });
  } else if (command === 'summary') {
    let report = null;
    try {
      report = JSON.parse(readFileSync(env.REPORT, 'utf8'));
    } catch {
      // Missing or cut short: said so in the summary.
    }
    const text = `${summarize(report)}\n${env.CONTEXT ?? ''}\n`;
    console.log(text);
    append('GITHUB_STEP_SUMMARY', text);
  } else {
    throw new Error('usage: e2e-repeat.mjs validate | prepare | summary');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv[2]);
  } catch (error) {
    console.log(
      `::error::${String(error.message).replace(/%/gu, '%25').replace(/\r?\n/gu, '%0A')}`,
    );
    process.exit(1);
  }
}
