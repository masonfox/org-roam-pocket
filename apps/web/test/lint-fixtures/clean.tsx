// Lint fixture (never built): token-only styling must pass. A comment may say #fff.
export function Clean() {
  return (
    <a href="#main" className="bg-surface text-ink" style={{ color: 'var(--accent)' }}>
      Issue #12 and task #3.4 are not colors.
    </a>
  );
}
