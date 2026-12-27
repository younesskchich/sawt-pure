import type { T } from "../i18n";

function Switch({ on, onClick, disabled }: { on: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      disabled={disabled}
      className={[
        "relative h-6 w-11 shrink-0 rounded-full border transition disabled:opacity-50",
        on ? "border-transparent bg-[var(--accent)]" : "border-[var(--line)] bg-[var(--card-2)]",
      ].join(" ")}
    >
      <span
        className={[
          "absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-[inset-inline-start]",
          on ? "start-[1.375rem]" : "start-0.5",
        ].join(" ")}
        style={{ height: 18, width: 18 }}
      />
    </button>
  );
}

interface Props {
  t: T;
  enhance: boolean;
  preserve: boolean;
  disabled?: boolean;
  onEnhance: (v: boolean) => void;
  onPreserve: (v: boolean) => void;
}

export default function OptionsPanel({ t, enhance, preserve, disabled, onEnhance, onPreserve }: Props) {
  return (
    <div className="rounded-3xl border border-[var(--line)] bg-[var(--card)] p-4 sm:p-5">
      <p className="mb-3 text-[13px] font-semibold text-[var(--muted)]">{t("opts.title")}</p>
      <div className="divide-y divide-[var(--line)]">
        <div className="flex items-start gap-3 py-3 first:pt-0">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t("opts.enhance")}</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--muted)]">{t("opts.enhanceDesc")}</p>
          </div>
          <Switch on={enhance} onClick={() => onEnhance(!enhance)} disabled={disabled} />
        </div>
        <div className="flex items-start gap-3 py-3 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t("opts.preserve")}</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--muted)]">{t("opts.preserveDesc")}</p>
          </div>
          <Switch on={preserve} onClick={() => onPreserve(!preserve)} disabled={disabled} />
        </div>
      </div>
    </div>
  );
}
