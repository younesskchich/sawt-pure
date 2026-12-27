import type { T } from "../i18n";

export default function Hero({ t }: { t: T }) {
  return (
    <section className="relative overflow-hidden px-4 pb-2 pt-10 sm:pt-14">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-32 mx-auto h-64 w-[42rem] max-w-full rounded-full bg-[var(--accent)] opacity-[0.12] blur-[90px]"
      />
      <div className="relative mx-auto max-w-3xl text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-[12px] text-[var(--muted)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          {t("hero.badge")}
        </span>
        <h1 className="mt-5 text-[26px] font-bold leading-[1.25] tracking-tight sm:text-4xl sm:leading-[1.2]">
          {t("hero.title")}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-[var(--muted)] sm:text-base">
          {t("hero.sub")}
        </p>
        <ul className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-[12px] text-[var(--muted)]">
          {["limits.size", "limits.duration", "limits.formats"].map((k) => (
            <li key={k} className="rounded-lg border border-[var(--line)] bg-[var(--card)]/60 px-2.5 py-1">
              {t(k)}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
