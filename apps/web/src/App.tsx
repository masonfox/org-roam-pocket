import { ThemeSwitcher } from './theme/ThemeSwitcher';

export function App() {
  return (
    <main data-ready className="mx-auto max-w-xl px-4 pt-safe">
      <h1 className="type-display mt-6 mb-6 text-ink">Settings</h1>
      <ThemeSwitcher />
    </main>
  );
}
