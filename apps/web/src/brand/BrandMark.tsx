import mark from './mark-96.png';

/**
 * The org-roam-pocket mark: the unicorn in its pocket, on its own cream tile
 * (baked into the image), so the dark-brown outline stays legible in every
 * theme, dark included. The image is 96px for the 32px default (3x screens).
 * Decorative (empty alt): the sidebar title stays "Notes" (C37). Shown in the sidebar (wide
 * screens only; phones show no mark).
 */
export function BrandMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src={mark}
      alt=""
      width={size}
      height={size}
      data-brand-mark
      className={`shrink-0 rounded-md ${className}`}
    />
  );
}
