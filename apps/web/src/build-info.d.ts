/**
 * The build's identity, stamped at build time by apps/web/build-info.ts (Vite
 * `define`; the root vitest.config.ts defines the same for tests).
 */
/** The release version: the root package.json version, e.g. `x.y.z`. */
declare const __APP_VERSION__: string;
/** The short commit (7 lower-case hex characters), or `dev` when unknown. */
declare const __APP_COMMIT__: string;
