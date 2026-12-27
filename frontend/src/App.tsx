import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar from "./components/TopBar";
import Hero from "./components/Hero";
import UploadZone from "./components/UploadZone";
import OptionsPanel from "./components/OptionsPanel";
import Stepper from "./components/Stepper";
import ResultView from "./components/ResultView";
import HowItWorks from "./components/HowItWorks";
import Footer from "./components/Footer";
import { makeT, type Lang } from "./i18n";
import { checkKey, detectBackend, fetchServerConfig, getKey, runReal, setKey } from "./lib/api";
import { runMock } from "./lib/mock";
import { ApiError, type Progress, type Result } from "./lib/types";
import { looksLikeVideo, readVideoMeta, type VideoMeta } from "./lib/format";

type Phase = "idle" | "processing" | "done" | "error";
type Theme = "dark" | "light";

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_SECONDS = 180;

const KNOWN_ERRORS = new Set([
  "type", "size", "duration", "no_audio", "unsupported_format", "corrupt",
  "queue_full", "rate_limited", "separation_failed", "timeout", "cancelled",
  "network", "no_token", "generic",
]);

export default function App() {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("sp.lang") as Lang) || "ar");
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("sp.theme") as Theme) || "dark");
  const [howOpen, setHowOpen] = useState(false);

  const [phase, setPhase] = useState<Phase>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [reading, setReading] = useState(false);
  const [enhance, setEnhance] = useState(true);
  const [preserve, setPreserve] = useState(true);
  const [progress, setProgress] = useState<Progress>({ progress: 0, stage: 1, stagesDone: [] });
  const [result, setResult] = useState<Result | null>(null);
  const [errorCode, setErrorCode] = useState<string>("generic");
  const [backend, setBackend] = useState<boolean | null>(null);
  const [needKey, setNeedKey] = useState(false);
  const [keyValue, setKeyValue] = useState("");
  const [keyError, setKeyError] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const t = useMemo(() => makeT(lang), [lang]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    localStorage.setItem("sp.lang", lang);
  }, [lang]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    localStorage.setItem("sp.theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0F172A" : "#F6F8FB");
  }, [theme]);

  useEffect(() => {
    let alive = true;
    detectBackend().then(async (ok) => {
      if (!alive) return;
      setBackend(ok);
      if (!ok) return;
      const cfg = await fetchServerConfig();
      if (alive && cfg?.auth_required && !getKey()) setNeedKey(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const errText = useCallback(
    (code: string) => {
      const key = KNOWN_ERRORS.has(code) ? `err.${code}` : "err.generic";
      return t(key);
    },
    [t]
  );

  const clearResult = useCallback(() => {
    setResult((prev) => {
      if (prev?.mock && prev.originalUrl.startsWith("blob:")) URL.revokeObjectURL(prev.originalUrl);
      return null;
    });
  }, []);

  const pick = useCallback(
    async (f: File) => {
      setErrorCode("");
      if (!looksLikeVideo(f)) {
        setPhase("error");
        setErrorCode("type");
        return;
      }
      if (f.size > MAX_BYTES) {
        setPhase("error");
        setErrorCode("size");
        return;
      }
      clearResult();
      setFile(f);
      setMeta(null);
      setReading(true);
      try {
        const m = await readVideoMeta(f);
        if (m.duration > MAX_SECONDS + 0.5) {
          setReading(false);
          setFile(null);
          setPhase("error");
          setErrorCode("duration");
          return;
        }
        setMeta(m);
        setPhase("idle");
      } catch {
        setReading(false);
        setFile(null);
        setPhase("error");
        setErrorCode("corrupt");
      } finally {
        setReading(false);
      }
    },
    [clearResult]
  );

  const clear = useCallback(() => {
    clearResult();
    setFile(null);
    setMeta(null);
    setPhase("idle");
    setErrorCode("");
    setProgress({ progress: 0, stage: 1, stagesDone: [] });
  }, [clearResult]);

  const start = useCallback(async () => {
    if (!file) return;
    const ctl = new AbortController();
    abortRef.current = ctl;
    setProgress({ progress: 0, stage: 1, stagesDone: [], etaSeconds: null });
    setPhase("processing");
    setErrorCode("");
    try {
      const run = backend
        ? runReal(file, { enhance, preserve }, setProgress, ctl.signal)
        : runMock(file, { enhance, preserve }, setProgress, ctl.signal, meta?.duration ?? 20);
      const r = await run;
      setResult(r);
      setPhase("done");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "generic";
      if (code === "cancelled") {
        setPhase("idle");
        setProgress({ progress: 0, stage: 1, stagesDone: [] });
      } else {
        setErrorCode(code);
        setPhase("error");
      }
    } finally {
      abortRef.current = null;
    }
  }, [backend, enhance, file, meta, preserve]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const busy = phase === "processing";

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg)] text-[var(--text)]">
      <TopBar
        t={t}
        theme={theme}
        onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
        onToggleLang={() => setLang(lang === "ar" ? "en" : "ar")}
        onHowItWorks={() => setHowOpen(true)}
      />

      <main id="main" className="flex-1">
        <Hero t={t} />

        <section className="mx-auto w-full max-w-3xl px-4 pb-2">
          {backend && needKey && (
            <form
              className="mb-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await checkKey(keyValue.trim());
                if (!ok) {
                  setKeyError(true);
                  return;
                }
                setKey(keyValue.trim());
                setKeyError(false);
                setNeedKey(false);
              }}
            >
              <p className="text-sm font-semibold">{t("key.title")}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--muted)]">{t("key.desc")}</p>
              <div className="mt-3 flex gap-2">
                <input
                  type="password"
                  value={keyValue}
                  onChange={(e) => setKeyValue(e.target.value)}
                  placeholder={t("key.placeholder")}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--card-2)] px-3 py-2 text-sm outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)]"
                >
                  {t("key.submit")}
                </button>
              </div>
              {keyError && <p className="mt-2 text-[12px] text-[var(--danger)]">{t("key.wrong")}</p>}
            </form>
          )}

          {backend === false && phase !== "done" && (
            <div className="mb-3 rounded-2xl border border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] px-3 py-2.5">
              <p className="text-[12px] leading-relaxed text-[var(--text)]/85">
                <span className="font-semibold text-[var(--warn)]">{t("res.mockTitle")}</span>
                {" — "}
                {t("res.mockBody")}
              </p>
            </div>
          )}

          <div className="space-y-3">
            {phase === "idle" && (
              <>
                <UploadZone
                  t={t}
                  file={file}
                  meta={meta}
                  reading={reading}
                  onPick={pick}
                  onClear={clear}
                />
                <OptionsPanel
                  t={t}
                  enhance={enhance}
                  preserve={preserve}
                  onEnhance={setEnhance}
                  onPreserve={setPreserve}
                />
                <button
                  type="button"
                  data-testid="process-btn"
                  onClick={start}
                  disabled={!file || reading || needKey}
                  className="w-full rounded-2xl bg-[var(--accent)] px-5 py-3.5 text-[15px] font-semibold text-[var(--accent-ink)] transition hover:brightness-110 active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t("cta.process")}
                </button>
              </>
            )}

            {phase === "processing" && (
              <div className="sp-rise space-y-3">
                <Stepper t={t} progress={progress} />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="cancel-btn"
                    onClick={cancel}
                    className="flex-1 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3 text-sm font-medium text-[var(--danger)] transition hover:bg-[var(--card-2)]"
                  >
                    {t("cta.cancel")}
                  </button>
                </div>
                <p className="text-center text-[11px] text-[var(--muted)]">{t("proc.hint")}</p>
              </div>
            )}

            {phase === "done" && result && <ResultView t={t} result={result} onReset={clear} />}

            {phase === "error" && (
              <div className="sp-rise rounded-3xl border border-[color-mix(in_oklab,var(--danger)_45%,transparent)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)] p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[color-mix(in_oklab,var(--danger)_18%,transparent)] text-[var(--danger)]">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M12 8v5m0 3.5v.5" />
                      <circle cx="12" cy="12" r="9" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{t("err.title")}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-[var(--text)]/85">{errText(errorCode)}</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => (file ? start() : clear())}
                    className="flex-1 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition hover:brightness-110"
                  >
                    {file ? t("cta.retry") : t("cta.again")}
                  </button>
                  <button
                    type="button"
                    onClick={clear}
                    className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--card)] px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--card-2)]"
                  >
                    {t("cta.again")}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { t: "feat.1t", b: "feat.1b" },
              { t: "feat.2t", b: "feat.2b" },
              { t: "feat.3t", b: "feat.3b" },
            ].map((f) => (
              <div key={f.t} className="rounded-2xl border border-[var(--line)] bg-[var(--card)]/70 p-3.5">
                <p className="text-[13px] font-semibold">{t(f.t)}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--muted)]">{t(f.b)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <Footer t={t} />
      <HowItWorks t={t} open={howOpen} onClose={() => setHowOpen(false)} />
    </div>
  );
}
