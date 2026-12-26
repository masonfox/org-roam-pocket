import type { FamilyInfo } from '../src/styles/themes.generated.ts';

/** A tile's accessible name, as ThemeSwitcher builds it (specs cannot import the .tsx). */
export function familyLabel(f: FamilyInfo): string {
  if (f.halves.dark === undefined) return `${f.label} (light only)`;
  if (f.halves.light === undefined) return `${f.label} (dark only)`;
  return f.label;
}
