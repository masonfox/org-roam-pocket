// Bundles the API (and the workspace indexer it imports) into one ESM file for
// the container image: dist/server.mjs, run with plain `node`.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url));

await build({
  entryPoints: [at('src/main.ts')],
  outfile: at('dist/server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  // CommonJS dependencies (Fastify) call require(): give the ESM bundle one.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  legalComments: 'none',
  logLevel: 'info',
});
