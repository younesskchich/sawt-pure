import type { T } from "../i18n";

export default function Footer({ t }: { t: T }) {
  return (
    <footer className="mt-10 border-t border-[var(--line)] px-4 py-6">
      <div className="mx-auto flex max-w-5xl flex-col items-center gap-2 text-center">
        <p className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3Z" />
            <path d="M9 12.5l2 2 4-4.5" />
          </svg>
          {t("footer.privacy")}
        </p>
        <p className="text-[11px] text-[var(--muted)]">{t("footer.credit")}</p>
        <p className="text-[11px] text-[var(--muted)]">© 2026 {t("brand")}</p>
      </div>
    </footer>
  );
}
