export const GENERATED_FILES: { css: string; ts: string };
export const INPUT_FILES: { palettes: string; tokens: string };
export function generateThemes(input: { palettes: string; tokensCss: string }): {
  css: string;
  ts: string;
};
export function readInputs(root?: string): { palettes: string; tokensCss: string };
