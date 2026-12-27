import "dotenv/config";

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export const config = {
  port: num(process.env.PORT, 8000),
  tempDir: process.env.TEMP_DIR || "./data/jobs",
  maxUploadMb: num(process.env.MAX_UPLOAD_MB, 100),
  maxDurationSeconds: num(process.env.MAX_DURATION_SECONDS, 180),
  jobTtlSeconds: num(process.env.JOB_TTL_SECONDS, 1800),
  downloadGraceSeconds: num(process.env.DOWNLOAD_GRACE_SECONDS, 120),
  workers: Math.max(1, num(process.env.WORKERS, 1)),
  maxQueue: Math.max(1, num(process.env.MAX_QUEUE, 3)),

  // "replicate" (hosted Demucs) or "mock" (no separation, for local testing only)
  separator: (process.env.SEPARATOR || "replicate").toLowerCase(),
  replicateToken: process.env.REPLICATE_API_TOKEN || "",
  replicateModel: process.env.REPLICATE_MODEL || "cjwbw/demucs",
  replicateVersion:
    process.env.REPLICATE_VERSION ||
    "25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953",
  demucsModel: process.env.DEMUCS_MODEL || "htdemucs",
  demucsShifts: num(process.env.DEMUCS_SHIFTS, 1),

  rateUploadsPerHour: num(process.env.RATE_UPLOADS_PER_HOUR, 10),
  rateRequestsPerMinute: num(process.env.RATE_REQUESTS_PER_MINUTE, 120),

  appPassword: process.env.APP_PASSWORD || "",
};

export const limits = {
  maxUploadBytes: Math.round(config.maxUploadMb * 1024 * 1024),
  maxDurationSeconds: config.maxDurationSeconds,
};
