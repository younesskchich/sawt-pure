import { useEffect, useRef } from "react";
import type { T } from "../i18n";

interface Props {
  t: T;
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  { title: "how.s1t", body: "how.s1b" },
  { title: "how.s2t", body: "how.s2b" },
  { title: "how.s3t", body: "how.s3b" },
  { title: "how.s4t", body: "how.s4b" },
];

export default function HowItWorks({ t, open, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="presentation">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        data-testid="how-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("how.title")}
        className="sp-rise relative z-10 w-full max-w-lg rounded-t-3xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-2xl sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("how.title")}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-[var(--muted)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)]"
          >
            {t("how.close")}
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {STEPS.map((s) => (
            <li key={s.title} className="flex gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
              <div>
                <p className="text-sm font-medium">{t(s.title)}</p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--muted)]">{t(s.body)}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--card-2)] p-3 text-[12px] text-[var(--muted)]">
          {t("how.note")}
        </p>
      </div>
    </div>
  );
}
