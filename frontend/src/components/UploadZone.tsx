import { useRef, useState } from "react";
import type { T } from "../i18n";
import { formatBytes, formatDuration } from "../lib/format";
import type { VideoMeta } from "../lib/format";

interface Props {
  t: T;
  file: File | null;
  meta: VideoMeta | null;
  reading: boolean;
  disabled?: boolean;
  onPick: (file: File) => void;
  onClear: () => void;
}

export default function UploadZone({ t, file, meta, reading, disabled, onPick, onClear }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);

  const open = () => inputRef.current?.click();

  const take = (files: FileList | null) => {
    const f = files && files[0];
    if (f) onPick(f);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (disabled) return;
        take(e.dataTransfer.files);
      }}
      className={[
        "relative rounded-3xl border-2 border-dashed p-5 transition sm:p-7",
        over
          ? "border-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_10%,var(--card))]"
          : "border-[var(--line)] bg-[var(--card)]",
      ].join(" ")}
    >
      <input
        ref={inputRef}
        data-testid="file-input"
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
        className="sr-only"
        onChange={(e) => {
          take(e.target.files);
          e.currentTarget.value = "";
        }}
      />

      {!file && (
        <div className="flex flex-col items-center gap-3 py-6 text-center sm:py-10">
          <span className="grid h-14 w-14 place-items-center rounded-2xl border border-[var(--line)] bg-[var(--card-2)] text-[var(--accent)]">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
              <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
          </span>
          <div>
            <p className="text-[17px] font-semibold">{t("upload.title")}</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("upload.sub")}</p>
          </div>
          <button
            type="button"
            onClick={open}
            disabled={disabled}
            className="mt-1 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50"
          >
            {t("upload.choose")}
          </button>
          <p className="text-[11px] text-[var(--muted)]">{t("upload.hint")}</p>
        </div>
      )}

      {file && (
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[var(--line)] bg-[var(--card-2)] text-[var(--accent)]">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2.5" y="5" width="19" height="14" rx="3" />
              <path d="M10 9.5l5 2.5-5 2.5z" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" title={file.name}>{file.name}</p>
            <p className="mt-0.5 text-[12px] text-[var(--muted)]">
              {reading ? (
                t("upload.reading")
              ) : (
                <>
                  {formatBytes(file.size)}
                  {meta ? ` · ${formatDuration(meta.duration)}` : ""}
                  {meta && meta.width ? ` · ${meta.width}×${meta.height}` : ""}
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={open}
              disabled={disabled}
              className="rounded-lg px-2.5 py-1.5 text-[12px] text-[var(--muted)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)] disabled:opacity-50"
            >
              {t("upload.replace")}
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={disabled}
              className="rounded-lg px-2.5 py-1.5 text-[12px] text-[var(--danger)] transition hover:bg-[var(--card-2)] disabled:opacity-50"
            >
              {t("upload.remove")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
