import { ApiError, type OnProgress, type ProcessOptions, type Result } from "./types";

const HEALTH_TIMEOUT_MS = 2500;
const KEY_STORAGE = "sp.key";

export function getKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setKey(key: string): void {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* private mode: the key lives for this session only */
  }
}

function withKey(url: string): string {
  const key = getKey();
  if (!key) return url;
  return `${url}${url.includes("?") ? "&" : "?"}k=${encodeURIComponent(key)}`;
}

export async function checkKey(key: string): Promise<boolean> {
  try {
    // Any guarded route answers 401 for a wrong key and 404 for a right one.
    const res = await fetch("/api/media/__probe__/original", { headers: { "x-app-key": key } });
    return res.status !== 401;
  } catch {
    return false;
  }
}

export async function fetchServerConfig(): Promise<{ auth_required: boolean } | null> {
  try {
    const res = await fetch("/api/config", { headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as { auth_required: boolean };
  } catch {
    return null;
  }
}

export async function detectBackend(): Promise<boolean> {
  if (typeof location === "undefined") return false;
  if (location.protocol === "file:") return false;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch("/api/health", { signal: ctl.signal, headers: { accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean; separator?: string };
    return body?.ok === true;
  } catch {
    return false;
  }
}

interface StatusBody {
  state: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  stage: number;
  stages_done: number[];
  eta_seconds?: number | null;
  error?: { code?: string; message?: string } | null;
  result?: {
    original?: string;
    clean?: string;
    download?: string;
    size?: number | null;
    duration?: number | null;
    video_mode?: "copy" | "transcode" | null;
    residual?: boolean;
    filename?: string;
    separator?: string | null;
  } | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runReal(
  file: File,
  opts: ProcessOptions,
  onProgress: OnProgress,
  signal: AbortSignal
): Promise<Result> {
  const qs = new URLSearchParams({
    filename: file.name,
    enhance: opts.enhance ? "1" : "0",
    preserve: opts.preserve ? "1" : "0",
  });

  let jobId = "";
  try {
    const res = await fetch(`/api/process?${qs.toString()}`, {
      method: "POST",
      body: file,
      signal,
      headers: {
        "content-type": file.type || "application/octet-stream",
        "x-sawtpure-upload": "1",
        ...(getKey() ? { "x-app-key": getKey() } : {}),
      },
    });
    if (!res.ok) {
      const body = await safeJson(res);
      throw new ApiError(body?.error?.code || `http_${res.status}`, body?.error?.message);
    }
    const body = (await res.json()) as { job_id?: string };
    if (!body.job_id) throw new ApiError("internal", "no job id");
    jobId = body.job_id;
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw new ApiError("cancelled");
    if (err instanceof ApiError) throw err;
    throw new ApiError("network");
  }

  // Poll the job. The server also exposes SSE; polling keeps this simple and
  // survives proxies that buffer event streams on mobile networks.
  for (;;) {
    if (signal.aborted) {
      await cancelJob(jobId);
      throw new ApiError("cancelled");
    }
    await sleep(700);
    let st: StatusBody;
    try {
      const res = await fetch(`/api/status/${jobId}`, { signal, headers: { accept: "application/json", ...(getKey() ? { "x-app-key": getKey() } : {}) } });
      if (!res.ok) throw new ApiError(`http_${res.status}`);
      st = (await res.json()) as StatusBody;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        await cancelJob(jobId);
        throw new ApiError("cancelled");
      }
      throw err instanceof ApiError ? err : new ApiError("network");
    }

    onProgress({
      progress: Math.max(0, Math.min(100, st.progress ?? 0)),
      stage: (Math.max(1, Math.min(4, st.stage ?? 1)) as 1 | 2 | 3 | 4),
      stagesDone: Array.isArray(st.stages_done) ? st.stages_done : [],
      etaSeconds: st.eta_seconds ?? null,
    });

    if (st.state === "done") {
      const r = st.result || {};
      return {
        originalUrl: withKey(r.original || `/api/media/${jobId}/original`),
        cleanUrl: withKey(r.clean || `/api/media/${jobId}/clean`),
        downloadUrl: withKey(r.download || `/api/download/${jobId}`),
        downloadName: r.filename || "sawtpure-clean.mp4",
        sizeBytes: r.size ?? null,
        durationSeconds: r.duration ?? null,
        videoMode: r.video_mode ?? null,
        residual: !!r.residual,
        mock: false,
        testMode: r.separator === "mock",
        jobId,
      };
    }
    if (st.state === "cancelled") throw new ApiError("cancelled");
    if (st.state === "error") {
      throw new ApiError(st.error?.code || "internal", st.error?.message);
    }
  }
}

export async function cancelJob(jobId: string): Promise<void> {
  if (!jobId) return;
  try {
    await fetch(`/api/job/${jobId}`, {
      method: "DELETE",
      keepalive: true,
      headers: getKey() ? { "x-app-key": getKey() } : undefined,
    });
  } catch {
    /* the job will be swept by the TTL cleaner anyway */
  }
}

async function safeJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}
