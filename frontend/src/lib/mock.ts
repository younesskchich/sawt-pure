import { ApiError, type OnProgress, type ProcessOptions, type Result } from "./types";
import { baseName } from "./format";

// The preview engine. It never touches the media: it walks the same four
// stages with the same progress shape the real API returns, so the UI code
// path is identical. The result view says plainly that nothing was processed.
export async function runMock(
  file: File,
  _opts: ProcessOptions,
  onProgress: OnProgress,
  signal: AbortSignal,
  durationSeconds: number
): Promise<Result> {
  const dur = Math.max(1, Math.min(180, durationSeconds || 20));
  const total = Math.max(6, Math.min(22, 3 + dur * 0.5));
  const plan: Array<{ stage: 1 | 2 | 3 | 4; share: number }> = [
    { stage: 1, share: 0.18 },
    { stage: 2, share: 0.52 },
    { stage: 3, share: 0.22 },
    { stage: 4, share: 0.08 },
  ];
  const done: number[] = [];
  const started = Date.now();

  for (const step of plan) {
    const span = total * step.share;
    const t0 = Date.now();
    for (;;) {
      if (signal.aborted) throw new ApiError("cancelled");
      const local = Math.min(1, (Date.now() - t0) / (span * 1000));
      const global = plan
        .slice(0, plan.indexOf(step))
        .reduce((acc, s) => acc + s.share, 0);
      const progress = Math.round((global + local * step.share) * 100);
      const remaining = Math.max(0, total - (Date.now() - started) / 1000);
      onProgress({ progress, stage: step.stage, stagesDone: [...done], etaSeconds: Math.ceil(remaining) });
      if (local >= 1) break;
      await sleep(90);
    }
    done.push(step.stage);
  }

  onProgress({ progress: 100, stage: 4, stagesDone: [1, 2, 3, 4], etaSeconds: 0 });

  const url = URL.createObjectURL(file);
  return {
    originalUrl: url,
    cleanUrl: url,
    downloadUrl: url,
    downloadName: `${baseName(file.name)}-preview.mp4`,
    sizeBytes: file.size,
    durationSeconds: dur,
    videoMode: null,
    residual: false,
    mock: true,
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
