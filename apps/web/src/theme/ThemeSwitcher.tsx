import { SegmentedControl } from '../components/SegmentedControl';
import { THEME_LABELS, THEME_SETTINGS } from './theme';
import { useTheme } from './ThemeProvider';

const OPTIONS = THEME_SETTINGS.map((value) => ({ value, label: THEME_LABELS[value] }));

/** System / Light / Sepia / Dark. Applies immediately and is remembered on the device. */
export function ThemeSwitcher({ showLabel = true }: { showLabel?: boolean }) {
  const { setting, setSetting } = useTheme();
  return (
    <SegmentedControl
      label="Theme"
      showLabel={showLabel}
      name="theme"
      options={OPTIONS}
      value={setting}
      onChange={setSetting}
    />
  );
}
