import type { T } from "../i18n";

interface Props {
  t: T;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onHowItWorks: () => void;
}

function Mark() {
  return (
    <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_8px_24px_-8px_var(--glow)]">
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <path d="M4 12h1.5M8 8.5v7M12 5v14M16 8.5v7M20 12h-1.5" />
      </svg>
    </span>
  );
}

export default function TopBar({ t, theme, onToggleTheme, onToggleLang, onHowItWorks }: Props) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-2 px-4">
        <a href="#main" className="flex items-center gap-2.5 rounded-xl py-1 pe-2">
          <Mark />
          <span className="flex flex-col leading-none">
            <span className="text-[15px] font-semibold tracking-tight">{t("brand")}</span>
            <span className="mt-0.5 text-[11px] text-[var(--muted)]">{t("brand.latin")}</span>
          </span>
        </a>

        <div className="ms-auto flex items-center gap-1">
          <button
            type="button"
            data-testid="how"
            onClick={onHowItWorks}
            className="hidden rounded-xl px-3 py-2 text-sm text-[var(--muted)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)] sm:block"
          >
            {t("nav.how")}
          </button>
          <button
            type="button"
            data-testid="lang"
            onClick={onToggleLang}
            className="rounded-xl px-2.5 py-2 text-sm font-medium text-[var(--muted)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)]"
            aria-label={t("nav.lang")}
          >
            {t("nav.lang")}
          </button>
          <button
            type="button"
            data-testid="theme"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? t("nav.theme.toLight") : t("nav.theme.toDark")}
            className="grid h-9 w-9 place-items-center rounded-xl text-[var(--muted)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)]"
          >
            {theme === "dark" ? (
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <circle cx="12" cy="12" r="4.2" />
                <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
