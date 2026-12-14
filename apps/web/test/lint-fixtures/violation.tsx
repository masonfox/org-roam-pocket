// Lint fixture (never built): every color literal form the rule must reject.
// Kept out of `npm run lint` by the ignores in eslint.config.js and linted by
// apps/web/test/lint-colors.test.ts, which expects exactly these errors.
export function Violation() {
  return (
    <div className="bg-[#ff0000] text-ink" style={{ color: 'rgb(10 20 30)' }}>
      <span style={{ borderColor: `hsl(200 50% 40%)` }}>#abc</span>
    </div>
  );
}
