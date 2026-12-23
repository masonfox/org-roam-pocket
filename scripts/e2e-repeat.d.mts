export const MAX_REPEAT: number;
export function validate(inputs: {
  spec?: string;
  grep?: string;
  project?: string;
  repeat?: string;
  ref?: string;
}): { spec: string; path: string; repeat: string; pattern: string };
export function imageFrom(ciYml: string): string;
export function summarize(
  report: {
    stats: { expected?: number; unexpected?: number; flaky?: number; skipped?: number };
    errors?: { message?: string }[];
    suites?: unknown[];
  } | null,
): string;
