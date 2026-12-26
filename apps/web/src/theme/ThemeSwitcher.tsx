import { SegmentedControl } from '../components/SegmentedControl';
import { Icon } from '../components/icons';
import { FAMILIES } from '../styles/themes.generated';
import { APPEARANCES, APPEARANCE_LABELS } from './theme';
import { useTheme } from './ThemeProvider';

const OPTIONS = APPEARANCES.map((value) => ({ value, label: APPEARANCE_LABELS[value] }));

/** One-line positioning under a tile. Modus is the high-contrast choice (theme-families slice 7). */
const CAPTIONS: Record<string, string> = { modus: 'High contrast' };

/** A family's name as the tiles show it: a one-half family (Sepia, OLED) says so. */
export function familyLabel(f: (typeof FAMILIES)[number]): string {
  if (f.halves.dark === undefined) return `${f.label} (light only)`;
  if (f.halves.light === undefined) return `${f.label} (dark only)`;
  return f.label;
}

/**
 * Appearance (System / Light / Dark) and the theme family tiles. Applies
 * immediately and is remembered on the device (app-shell spec, "Settings tab").
 * Each tile previews the half currently in effect: its preview element sets
 * `data-theme`, so it reads that theme's real tokens (no color literals). The
 * tiles are one native radio group: arrow keys, a name and a checked state come
 * from the platform; each tile is well over 44px, and the selected one carries a
 * checkmark and a 2px outline, not color alone. The mark sits on the preview's
 * corner so it never narrows the label (the grid is `.theme-tiles`, app.css).
 */
export function ThemeSwitcher({ showLabel = true }: { showLabel?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <AppearanceControl showLabel={showLabel} />
      <ThemeTiles />
    </div>
  );
}

/** System / Light / Dark on its own (the desktop page puts it in the section header). */
export function AppearanceControl({ showLabel = false }: { showLabel?: boolean }) {
  const { appearance, setAppearance } = useTheme();
  return (
    <SegmentedControl
      label="Appearance"
      showLabel={showLabel}
      name="appearance"
      options={OPTIONS}
      value={appearance}
      onChange={setAppearance}
    />
  );
}

/** The family tiles and their label. */
export function ThemeTiles() {
  const { family, previewTheme, setFamily } = useTheme();
  return (
    <div>
      <div id="theme-family-label" className="type-label mb-2 text-muted uppercase">
        Theme
      </div>
      <div role="radiogroup" aria-labelledby="theme-family-label" className="theme-tiles">
        {FAMILIES.map((f) => {
          const checked = f.id === family;
          const label = familyLabel(f);
          return (
            <label
              key={f.id}
              className={`relative flex h-full min-h-11 min-w-0 cursor-pointer flex-col gap-1.5 rounded-md border border-solid bg-raised px-0.5 py-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                checked
                  ? 'border-accent outline outline-2 -outline-offset-1 outline-accent'
                  : 'border-border'
              }`}
            >
              <input
                type="radio"
                className="absolute inset-0 m-0 cursor-pointer appearance-none opacity-0"
                name="theme-family"
                value={f.id}
                checked={checked}
                aria-label={label}
                aria-describedby={
                  CAPTIONS[f.id] === undefined ? undefined : `theme-caption-${f.id}`
                }
                onChange={() => setFamily(f.id)}
                // Keyboard only, so a tap never moves the page. WebKit counts a tile under
                // the tab bar as on screen; this applies its scroll margin (app.css).
                onKeyUp={(e) => e.currentTarget.scrollIntoView?.({ block: 'nearest' })}
              />
              <span
                aria-hidden="true"
                data-theme={previewTheme(f.id)}
                data-testid={`tile-preview-${f.id}`}
                className="mx-0.5 flex flex-col gap-1 rounded-sm border border-solid border-border bg-surface p-1.5"
              >
                <span className="block h-1.5 w-3/5 rounded-sm bg-ink" />
                <span className="block h-1.5 w-2/5 rounded-sm bg-muted" />
                <span className="block h-1.5 w-1/4 rounded-sm bg-accent" />
              </span>
              {checked ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-2.5 right-2.5 flex rounded-pill border border-solid border-border bg-raised p-0.5 text-ink"
                >
                  <Icon name="check" size={18} />
                </span>
              ) : null}
              <span className="type-ui text-center wrap-anywhere text-ink">{label}</span>
              {CAPTIONS[f.id] === undefined ? null : (
                <span
                  id={`theme-caption-${f.id}`}
                  className="type-label -mt-1 text-center wrap-anywhere text-muted"
                >
                  {CAPTIONS[f.id]}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
