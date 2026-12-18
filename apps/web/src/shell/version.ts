/** More > About's Version text (pocket-real-version): `0.1.3 (abc1234)`, or `0.1.3 (dev)`. */
export function versionLabel(version: string, commit: string): string {
  return `${version} (${commit})`;
}

/** This build's Version text, from the constants the build stamps in. */
export const BUILD_VERSION = versionLabel(__APP_VERSION__, __APP_COMMIT__);
