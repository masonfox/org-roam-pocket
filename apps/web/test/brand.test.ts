/**
 * Branding: the install files in apps/web/public (manifest, icons) and the
 * links in index.html agree with each other, and the icon files are the
 * sizes the manifest says. The icons carry no alpha channel (iOS fills a
 * transparent icon with black; the art sits on its own cream background).
 */
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const web = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const publicFile = (p: string) => web(`public${p}`);

interface Png {
  width: number;
  height: number;
  /** PNG colour type: 2 = RGB, 3 = palette, 6 = RGBA. */
  colorType: number;
  hasTransparency: boolean;
}

function readPng(path: string): Png {
  const b = readFileSync(path);
  expect(b.subarray(1, 4).toString('latin1'), path).toBe('PNG');
  const colorType = b.readUInt8(25);
  return {
    width: b.readUInt32BE(16),
    height: b.readUInt32BE(20),
    colorType,
    hasTransparency: colorType === 6 || colorType === 4 || b.includes('tRNS', 33, 'latin1'),
  };
}

interface Manifest {
  name: string;
  id: string;
  start_url: string;
  display: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
}
const manifest = JSON.parse(readFileSync(publicFile('/manifest.webmanifest'), 'utf8')) as Manifest;

describe('web app manifest', () => {
  it('is installable: name, start_url, standalone display', () => {
    expect(manifest.name).toBe('org-roam-pocket');
    expect(manifest.start_url).toBe('/');
    expect(manifest.id).toBe('/');
    expect(manifest.display).toBe('standalone');
  });

  it('lists 192 and 512 icons for "any" and a 512 maskable icon, and every file is that size', () => {
    const want = [
      ['any', 192],
      ['any', 512],
      ['maskable', 512],
    ] as const;
    expect(manifest.icons.map((i) => [i.purpose, i.sizes])).toEqual(
      want.map(([purpose, size]) => [purpose, `${size}x${size}`]),
    );
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      const png = readPng(publicFile(icon.src));
      const size = Number(icon.sizes.split('x')[0]);
      expect([png.width, png.height], icon.src).toEqual([size, size]);
      expect(png.hasTransparency, icon.src).toBe(false);
      expect(statSync(publicFile(icon.src)).size, icon.src).toBeLessThan(100_000);
    }
  });
});

describe('icons and page links', () => {
  const html = readFileSync(web('index.html'), 'utf8');

  it('links the favicon, the 180px apple-touch-icon and the manifest', () => {
    expect(html).toContain('<link rel="icon" href="/favicon.ico"');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png"');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
  });

  it('apple-touch-icon is 180x180 with no alpha', () => {
    const png = readPng(publicFile('/apple-touch-icon.png'));
    expect([png.width, png.height]).toEqual([180, 180]);
    expect(png.hasTransparency).toBe(false);
  });

  it('favicon.ico holds 16, 32 and 48px images', () => {
    const b = readFileSync(publicFile('/favicon.ico'));
    expect([b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)]).toEqual([0, 1, 3]);
    const sizes = [0, 1, 2].map((i) => b.readUInt8(6 + 16 * i));
    expect(sizes).toEqual([16, 32, 48]);
  });

  it('the in-app mark is a small image (the full-size logo is not bundled)', () => {
    const png = readPng(web('src/brand/mark-96.png'));
    expect([png.width, png.height]).toEqual([96, 96]);
    expect(statSync(web('src/brand/mark-96.png')).size).toBeLessThan(20_000);
  });
});
