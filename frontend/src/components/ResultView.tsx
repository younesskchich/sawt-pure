import { useEffect, useRef, useState } from "react";
import type { T } from "../i18n";
import { formatBytes, formatDuration } from "../lib/format";
import type { Result } from "../lib/types";

interface Props {
  t: T;
  result: Result;
  onReset: () => void;
}

type Tab = "original" | "clean";

export default function ResultView({ t, result, onReset }: Props) {
  const [tab, setTab] = useState<Tab>("original");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const memory = useRef<{ time: number; playing: boolean }>({ time: 0, playing: false });
  const src = tab === "original" ? result.originalUrl : result.cleanUrl;

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const restore = () => {
      const { time, playing } = memory.current;
      if (time > 0 && isFinite(v.duration) && time < v.duration) {
        try {
          v.currentTime = time;
        } catch {
          /* seeking before the buffer is ready is harmless */
        }
      }
      if (playing) void v.play().catch(() => {});
    };
    v.addEventListener("loadedmetadata", restore, { once: true });
    return () => v.removeEventListener("loadedmetadata", restore);
  }, [src]);

  const switchTo = (next: Tab) => {
    const v = videoRef.current;
    if (v) memory.current = { time: v.currentTime, playing: !v.paused };
    setTab(next);
  };

  const chip = "rounded-lg border border-[var(--line)] bg-[var(--card-2)] px-2.5 py-1 text-[11px] text-[var(--muted)]";

  return (
    <div data-testid="result" className="sp-rise rounded-3xl border border-[var(--line)] bg-[var(--card)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[15px] font-semibold">{t("res.title")}</p>
        <span
          className={[
            "rounded-full px-2 py-0.5 text-[11px] font-medium",
            result.mock
              ? "bg-[color-mix(in_oklab,var(--warn)_22%,transparent)] text-[var(--warn)]"
              : "bg-[color-mix(in_oklab,var(--accent)_18%,transparent)] text-[var(--accent)]",
          ].join(" ")}
        >
          {result.mock ? t("badge.mock") : t("badge.live")}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-[var(--line)] bg-[var(--card-2)] p-1">
        {(["original", "clean"] as const).map((k) => (
          <button
            key={k}
            type="button"
            data-testid={`tab-${k}`}
            onClick={() => switchTo(k)}
            aria-pressed={tab === k}
            className={[
              "rounded-xl px-3 py-2 text-sm font-medium transition",
              tab === k
                ? "bg-[var(--card)] text-[var(--text)] shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--text)]",
            ].join(" ")}
          >
            {k === "original" ? t("res.original") : t("res.clean")}
          </button>
        ))}
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl border border-[var(--line)] bg-black">
        <video
          ref={videoRef}
          key={src}
          src={src}
          controls
          playsInline
          preload="metadata"
          className="mx-auto block max-h-[62vh] w-full bg-black object-contain"
        />
      </div>
      <p className="mt-2 text-[11px] text-[var(--muted)]">{t("res.compareHint")}</p>

      {result.mock && (
        <div className="mt-4 rounded-2xl border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] p-3">
          <p className="text-[13px] font-semibold text-[var(--warn)]">{t("res.mockTitle")}</p>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--text)]/80">{t("res.mockBody")}</p>
        </div>
      )}

      {result.residual && (
        <div className="mt-3 rounded-2xl border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] p-3">
          <p className="text-[12px] leading-relaxed text-[var(--text)]/85">{t("res.residual")}</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {result.sizeBytes != null && (
          <span className={chip}>
            {t("res.size")}: <span dir="ltr" className="inline-block">{formatBytes(result.sizeBytes)}</span>
          </span>
        )}
        {result.durationSeconds != null && (
          <span className={chip}>
            {t("res.duration")}: <span dir="ltr" className="inline-block">{formatDuration(result.durationSeconds)}</span>
          </span>
        )}
        {result.testMode && (
          <span className="rounded-lg border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)] px-2.5 py-1 text-[11px] text-[var(--warn)]">
            {t("res.testMode")}
          </span>
        )}
        {result.videoMode && (
          <span className={chip}>{result.videoMode === "copy" ? t("res.modeCopy") : t("res.modeTranscode")}</span>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <a
          data-testid="download"
          href={result.downloadUrl}
          download={result.downloadName}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition hover:brightness-110 active:scale-[0.99]"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5" />
            <path d="M4 19h16" />
          </svg>
          {result.mock ? t("cta.downloadMock") : t("cta.download")}
        </a>
        <button
          type="button"
          data-testid="reset"
          onClick={onReset}
          className="inline-flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card-2)] px-4 py-3 text-sm font-medium transition hover:brightness-110"
        >
          {t("cta.again")}
        </button>
      </div>
      {result.mock && <p className="mt-2 text-[11px] text-[var(--muted)]">{t("res.previewNote")}</p>}
    </div>
  );
}
