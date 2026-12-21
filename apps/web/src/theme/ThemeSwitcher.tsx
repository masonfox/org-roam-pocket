import { SegmentedControl } from '../components/SegmentedControl';
import { Icon } from '../components/icons';
import { FAMILIES } from '../styles/themes.generated';
import { APPEARANCES, APPEARANCE_LABELS } from './theme';
import { useTheme } from './ThemeProvider';

const OPTIONS = APPEARANCES.map((value) => ({ value, label: APPEARANCE_LABELS[value] }));

/** One-line positioning under a tile. Modus is the high-contrast choice (theme-families slice 7). */
const CAPTIONS: Record<string, string> = { modus: 'High contrast' };

/**
 * Appearance (System / Light / Dark) and the theme family tiles. Applies
 * immediately and is remembered on the device (app-shell spec, "Settings tab").
 * Each tile previews the half currently in effect: its preview element sets
 * `data-theme`, so it reads that theme's real tokens (no color literals). The
 * tiles are one native radio group: arrow keys, a name and a checked state come
 * from the platform; each tile is well over 44px, and the selected one carries a
 * checkmark and a 2px outline, not color alone.
 */
export function ThemeSwitcher({ showLabel = true }: { showLabel?: boolean }) {
  const { appearance, family, previewTheme, setAppearance, setFamily } = useTheme();
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        label="Appearance"
        showLabel={showLabel}
        name="appearance"
        options={OPTIONS}
        value={appearance}
        onChange={setAppearance}
      />
      <div>
        <div id="theme-family-label" className="type-label mb-2 text-muted uppercase">
          Theme
        </div>
        <div
          role="radiogroup"
          aria-labelledby="theme-family-label"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3"
        >
          {FAMILIES.map((f) => {
            const checked = f.id === family;
            // Only Sepia lacks a dark half, and says so.
            const label = f.halves.dark === undefined ? `${f.label} (light only)` : f.label;
            return (
              <label
                key={f.id}
                className={`relative flex min-h-11 cursor-pointer flex-col gap-2 rounded-md border border-solid bg-raised p-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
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
                />
                <span
                  aria-hidden="true"
                  data-theme={previewTheme(f.id)}
                  data-testid={`tile-preview-${f.id}`}
                  className="flex flex-col gap-1.5 rounded-sm border border-solid border-border bg-surface p-2"
                >
                  <span className="block h-2 w-3/4 rounded-sm bg-ink" />
                  <span className="block h-2 w-1/2 rounded-sm bg-muted" />
                  <span className="block h-2 w-1/3 rounded-sm bg-accent" />
                </span>
                <span className="type-ui flex min-h-6 items-center justify-between gap-2 text-ink">
                  <span>{label}</span>
                  {checked ? <Icon name="check" size={18} aria-hidden="true" /> : null}
                </span>
                {CAPTIONS[f.id] === undefined ? null : (
                  <span id={`theme-caption-${f.id}`} className="type-label -mt-1 text-muted">
                    {CAPTIONS[f.id]}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}
