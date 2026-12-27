import type { T } from "../i18n";
import type { Progress } from "../lib/types";

const STAGES = [1, 2, 3, 4] as const;

function Check() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 12.5l5 5 10-11" />
    </svg>
  );
}

export default function Stepper({ t, progress }: { t: T; progress: Progress }) {
  const active = progress.stage;
  return (
    <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-4 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold">{t("proc.title")}</p>
        <p className="text-[12px] tabular-nums text-[var(--muted)]">{Math.round(progress.progress)}%</p>
      </div>

      <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-[var(--card-2)]">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500 ease-out"
          style={{ width: `${Math.max(3, progress.progress)}%` }}
        />
      </div>
      {progress.etaSeconds != null && progress.progress < 100 && (
        <p className="mt-2 text-[11px] text-[var(--muted)]">{t("proc.eta", { s: Math.max(0, Math.round(progress.etaSeconds)) })}</p>
      )}

      <ol className="mt-5 space-y-1">
        {STAGES.map((n) => {
          const isDone = progress.stagesDone.includes(n) || progress.progress >= 100;
          const isActive = !isDone && n === active;
          return (
            <li
              key={n}
              className={[
                "flex items-start gap-3 rounded-2xl px-2 py-2.5 transition",
                isActive ? "bg-[var(--card-2)]" : "",
              ].join(" ")}
            >
              <span
                className={[
                  "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold transition",
                  isDone
                    ? "border-transparent bg-[var(--accent)] text-[var(--accent-ink)]"
                    : isActive
                      ? "sp-pulse border-[var(--accent)] text-[var(--accent)]"
                      : "border-[var(--line)] text-[var(--muted)]",
                ].join(" ")}
              >
                {isDone ? (
                  <Check />
                ) : isActive ? (
                  <svg viewBox="0 0 24 24" className="sp-spin h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                    <path d="M12 3a9 9 0 1 0 9 9" />
                  </svg>
                ) : (
                  n
                )}
              </span>
              <div className="min-w-0">
                <p className={["text-sm", isDone || isActive ? "font-medium" : "text-[var(--muted)]"].join(" ")}>
                  {t(`stage.${n}`)}
                </p>
                {(isActive || isDone) && (
                  <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--muted)]">{t(`stage.${n}.desc`)}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
