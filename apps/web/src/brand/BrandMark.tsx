import mark from './mark-96.png';

/** The app's name, the mark's text alternative. */
export const BRAND_NAME = 'org-roam-pocket';

/**
 * The org-roam-pocket mark: the unicorn in its pocket, on its own cream tile
 * (baked into the image), so the dark-brown outline stays legible in every
 * theme, dark included. The image is 96px for the 32px default (3x screens).
 * Shown in the sidebar (wide screens) and in More > About (phones have no
 * title bar).
 */
export function BrandMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={mark}
      alt={BRAND_NAME}
      width={size}
      height={size}
      data-brand-mark
      className={`shrink-0 rounded-md ${className}`}
    />
  );
}
