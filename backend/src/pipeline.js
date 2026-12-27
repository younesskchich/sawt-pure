import path from "node:path";
import fsp from "node:fs/promises";
import { config, limits } from "./config.js";
import { MediaError, extractAudio, meanVolumeDb, probe, remux, videoModeFor } from "./media.js";
import { separate } from "./separate.js";
import { processWithSpace } from "./hfspace.js";

const baseName = (name) => name.replace(/\.[^.]+$/, "");

// probe -> extract audio -> separate -> (polish) -> remux -> report
export async function runJob(job, store) {
  if (config.separator === "hfspace") return runJobViaSpace(job, store);
  const signal = job.controller.signal;
  const set = (patch) => store.update(job.id, patch);
  const started = Date.now();

  set({ stage: 1, progress: 4 });
  const info = await probe(job.inputPath);
  job.info = info;
  if (!info.hasVideo) throw new MediaError("unsupported_format", "the file has no video stream");
  if (!info.hasAudio) throw new MediaError("no_audio", "the file has no audio track");
  if (info.duration > limits.maxDurationSeconds + 1) {
    throw new MediaError("duration_too_long", `${info.duration.toFixed(1)}s > ${limits.maxDurationSeconds}s`);
  }
  if (info.duration < 0.2) throw new MediaError("corrupt", "the video has no duration");

  const wav = path.join(job.dir, "audio.wav");
  await extractAudio(job.inputPath, wav, signal);
  set({ stage: 1, progress: 25, stagesDone: [1] });

  // Separation is the only step whose duration we cannot see from here, so the
  // bar is animated and snapped when the process returns.
  let bar = 28;
  const tick = setInterval(() => {
    bar = Math.min(66, bar + 0.8);
    store.update(job.id, { stage: 2, progress: bar });
  }, 900);
  let sep;
  try {
    sep = await separate({ wavPath: wav, outDir: job.dir, signal });
  } finally {
    clearInterval(tick);
  }
  if (signal.aborted) throw new MediaError("cancelled");
  set({ stage: 2, progress: 70, stagesDone: [1, 2], separator: sep.provider });

  // Was the music loud next to the voice? That is what decides the honest
  // "residual artefacts" notice, and it is measured, not guessed.
  let residual = false;
  if (sep.otherPath) {
    const [vocalDb, musicDb] = await Promise.all([meanVolumeDb(sep.vocalsPath), meanVolumeDb(sep.otherPath)]);
    if (vocalDb != null && musicDb != null) residual = musicDb > vocalDb - 6;
  }

  set({ stage: 3, progress: 76 });
  const compatible = videoModeFor(info) === "copy";
  const mode = job.preserve ? (compatible ? "copy" : "transcode") : "transcode";
  await remux({
    video: job.inputPath,
    audio: sep.vocalsPath,
    out: job.outputPath,
    mode,
    crf: job.preserve ? 18 : 23,
    polish: job.enhance,
    signal,
  });
  if (signal.aborted) throw new MediaError("cancelled");

  const outInfo = await probe(job.outputPath);
  const stat = await fsp.stat(job.outputPath);
  if (!stat.size) throw new MediaError("internal", "the output file is empty");

  // Intermediates are not served; drop them as soon as the result exists.
  await Promise.all(
    [wav, sep.otherPath, sep.vocalsPath]
      .filter(Boolean)
      .map((f) => fsp.rm(f, { force: true }).catch(() => {}))
  );

  set({
    state: "done",
    stage: 4,
    progress: 100,
    stagesDone: [1, 2, 3, 4],
    finishedAt: Date.now(),
    result: {
      size: stat.size,
      duration: outInfo.duration,
      videoMode: mode,
      residual,
      filename: `${baseName(job.filename)}-clean.mp4`,
      elapsedSeconds: Math.round((Date.now() - started) / 1000),
    },
  });
}

/**
 * SEPARATOR=hfspace: the whole job runs on his own ZeroGPU Space (video in,
 * video out), so there is no local extraction, separation or remux. The local
 * probe and the local limits still apply, and the file that comes back is
 * probed again before it is offered as a result.
 *
 * Two consequences, both documented: the "preserve video quality" toggle is
 * ignored (the Space decides copy vs transcode itself, and reports it), and the
 * measured residual-music notice cannot be produced because no music stem comes
 * back. `residual` stays false rather than guessing.
 */
async function runJobViaSpace(job, store) {
  const signal = job.controller.signal;
  const set = (patch) => store.update(job.id, patch);
  const started = Date.now();

  set({ stage: 1, progress: 4 });
  const info = await probe(job.inputPath);
  job.info = info;
  if (!info.hasVideo) throw new MediaError("unsupported_format", "the file has no video stream");
  if (!info.hasAudio) throw new MediaError("no_audio", "the file has no audio track");
  if (info.duration > limits.maxDurationSeconds + 1) {
    throw new MediaError("duration_too_long", `${info.duration.toFixed(1)}s > ${limits.maxDurationSeconds}s`);
  }
  if (info.duration < 0.2) throw new MediaError("corrupt", "the video has no duration");
  set({ stage: 1, progress: 12, stagesDone: [1] });

  const res = await processWithSpace({
    videoPath: job.inputPath,
    outPath: job.outputPath,
    enhance: job.enhance,
    signal,
    onStage: (phase, progress) => {
      if (phase === "download") return set({ stage: 3, progress });
      return set({ stage: 2, progress });
    },
  });
  if (signal.aborted) throw new MediaError("cancelled");

  const outInfo = await probe(job.outputPath);
  const stat = await fsp.stat(job.outputPath);
  if (!stat.size) throw new MediaError("internal", "the Space returned an empty file");

  set({
    state: "done",
    stage: 4,
    progress: 100,
    stagesDone: [1, 2, 3, 4],
    finishedAt: Date.now(),
    separator: res.provider,
    result: {
      size: stat.size,
      duration: outInfo.duration,
      videoMode: res.videoMode,
      residual: false,
      filename: `${baseName(job.filename)}-clean.mp4`,
      elapsedSeconds: Math.round((Date.now() - started) / 1000),
    },
  });
}
