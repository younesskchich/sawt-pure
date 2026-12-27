import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { config, limits } from "./config.js";

class JobStore {
  constructor() {
    this.jobs = new Map();
    this.queue = [];
    this.running = 0;
    this.listeners = new Map();
    this.runner = null;
    this.timer = null;
  }

  setRunner(fn) {
    this.runner = fn;
  }

  create({ filename, enhance, preserve }) {
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    const dir = path.join(config.tempDir, id);
    fs.mkdirSync(dir, { recursive: true });
    const safe = (filename || "video.mp4").replace(/[^\w.\-]+/g, "_").slice(-80) || "video.mp4";
    const job = {
      id,
      dir,
      filename: safe,
      inputPath: path.join(dir, `input${path.extname(safe) || ".mp4"}`),
      outputPath: path.join(dir, "clean.mp4"),
      enhance: !!enhance,
      preserve: preserve !== false,
      state: "queued",
      progress: 0,
      stage: 1,
      stagesDone: [],
      error: null,
      result: null,
      info: null,
      separator: null,
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      downloadedAt: null,
      controller: new AbortController(),
    };
    this.jobs.set(id, job);
    return job;
  }

  get(id) {
    return this.jobs.get(id) || null;
  }

  enqueue(job) {
    if (this.queue.length >= config.maxQueue) {
      this.destroy(job);
      const err = new Error("queue_full");
      err.code = "queue_full";
      throw err;
    }
    job.state = "queued";
    this.queue.push(job.id);
    this.pump();
  }

  update(id, patch) {
    const job = this.jobs.get(id);
    if (!job) return null;
    Object.assign(job, patch);
    this.emit(job);
    return job;
  }

  pump() {
    while (this.running < config.workers && this.queue.length > 0) {
      const id = this.queue.shift();
      const job = this.jobs.get(id);
      if (!job || job.state !== "queued") continue;
      this.running += 1;
      job.state = "running";
      job.startedAt = Date.now();
      this.emit(job);
      Promise.resolve()
        .then(() => this.runner?.(job, this))
        .catch((err) => {
          this.fail(job, err);
        })
        .finally(() => {
          this.running -= 1;
          this.pump();
        });
    }
  }

  fail(job, err) {
    const code = err?.code && typeof err.code === "string" ? err.code : "internal";
    if (code === "cancelled") {
      this.update(job.id, { state: "cancelled", progress: 0, error: { code: "cancelled" } });
    } else {
      const message = String(err?.message || err).slice(0, 400);
      this.update(job.id, {
        state: "error",
        error: { code, message },
        finishedAt: Date.now(),
      });
    }
    // Keep the folder only for successful jobs; a failed one has nothing to serve.
    this.scheduleCleanup(job.id, 60_000);
  }

  cancel(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (["done", "error", "cancelled"].includes(job.state)) {
      this.destroy(job);
      return true;
    }
    job.controller.abort();
    const qi = this.queue.indexOf(id);
    if (qi >= 0) this.queue.splice(qi, 1);
    this.update(id, { state: "cancelled", progress: 0, error: { code: "cancelled" }, finishedAt: Date.now() });
    this.scheduleCleanup(id, 5_000);
    return true;
  }

  markDownloaded(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.downloadedAt = Date.now();
    this.scheduleCleanup(id, config.downloadGraceSeconds * 1000);
  }

  scheduleCleanup(id, delayMs) {
    const t = setTimeout(() => this.destroy(this.jobs.get(id)), Math.max(1000, delayMs));
    if (typeof t.unref === "function") t.unref();
  }

  destroy(job) {
    if (!job) return;
    this.jobs.delete(job.id);
    this.emit(job);
    try {
      job.controller.abort();
    } catch {
      /* already settled */
    }
    fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  }

  // Finished jobs live for JOB_TTL_SECONDS (30 min by default), or
  // DOWNLOAD_GRACE_SECONDS after the download button is used.
  sweep() {
    const now = Date.now();
    for (const job of [...this.jobs.values()]) {
      if (job.state === "done") {
        const ref = job.downloadedAt || job.finishedAt || job.createdAt;
        const ttl = job.downloadedAt ? config.downloadGraceSeconds * 1000 : config.jobTtlSeconds * 1000;
        if (now - ref > ttl) this.destroy(job);
      } else if (job.state === "queued" && now - job.createdAt > 10 * 60_000) {
        this.destroy(job);
      } else if (job.state === "error" && job.finishedAt && now - job.finishedAt > 5 * 60_000) {
        this.destroy(job);
      }
    }
  }

  startSweeper() {
    if (this.timer) return;
    this.timer = setInterval(() => this.sweep(), 30_000);
    if (typeof this.timer.unref === "function") this.timer.unref();
  }

  subscribe(id, fn) {
    const set = this.listeners.get(id) || new Set();
    set.add(fn);
    this.listeners.set(id, set);
    return () => {
      set.delete(fn);
      if (set.size === 0) this.listeners.delete(id);
    };
  }

  emit(job) {
    const set = this.listeners.get(job.id);
    if (!set) return;
    const view = this.publicView(job);
    for (const fn of set) {
      try {
        fn(view);
      } catch {
        /* a dead SSE connection must not break the job */
      }
    }
  }

  publicView(job) {
    const elapsed = job.startedAt ? (Date.now() - job.startedAt) / 1000 : 0;
    const eta =
      job.state === "running" && job.progress > 4
        ? Math.max(1, Math.round((elapsed * (100 - job.progress)) / job.progress))
        : null;
    return {
      job_id: job.id,
      state: job.state,
      progress: Math.round(job.progress),
      stage: job.stage,
      stages_done: job.stagesDone,
      eta_seconds: eta,
      separator: job.separator,
      error: job.error,
      result:
        job.state === "done"
          ? {
              original: `/api/media/${job.id}/original`,
              clean: `/api/media/${job.id}/clean`,
              download: `/api/download/${job.id}`,
              size: job.result?.size ?? null,
              duration: job.result?.duration ?? null,
              video_mode: job.result?.videoMode ?? null,
              residual: !!job.result?.residual,
              filename: job.result?.filename ?? "sawtpure-clean.mp4",
              separator: job.separator || null,
            }
          : null,
      limits: { max_upload_mb: config.maxUploadMb, max_duration_seconds: limits.maxDurationSeconds },
    };
  }
}

export const store = new JobStore();
