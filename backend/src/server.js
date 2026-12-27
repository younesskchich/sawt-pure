import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import busboy from "busboy";
import { config, limits } from "./config.js";
import { MediaError, ffmpegAvailable } from "./media.js";
import { store } from "./jobs.js";
import { spaceUrl } from "./hfspace.js";
import { runJob } from "./pipeline.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

store.setRunner(runJob);
store.startSweeper();
fsp.mkdir(config.tempDir, { recursive: true }).catch(() => {});

// Jobs live in memory only, so anything left in TEMP_DIR at boot belongs to a
// previous process and can never be served again.
fsp
  .readdir(config.tempDir, { withFileTypes: true })
  .then((entries) =>
    Promise.all(
      entries
        .filter((e) => e.isDirectory())
        .map((e) => fsp.rm(path.join(config.tempDir, e.name), { recursive: true, force: true }))
    )
  )
  .catch(() => {});

/* ---------- rate limiting (in memory, per IP) ---------- */

function windowLimiter({ windowMs, max, name }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) {
      const keep = arr.filter((t) => now - t < windowMs);
      if (keep.length) hits.set(k, keep);
      else hits.delete(k);
    }
  }, Math.min(windowMs, 60_000)).unref?.();

  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      res.set("retry-after", String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: { code: "rate_limited", message: `${name} limit reached` } });
    }
    arr.push(now);
    hits.set(key, arr);
    next();
  };
}

const apiLimiter = windowLimiter({ windowMs: 60_000, max: config.rateRequestsPerMinute, name: "request" });
const uploadLimiter = windowLimiter({ windowMs: 3_600_000, max: config.rateUploadsPerHour, name: "upload" });

/* ---------- optional passphrase ---------- */

function keyFrom(req) {
  return (
    req.get("x-app-key") ||
    req.query.k ||
    (req.headers.cookie || "")
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("sp_key="))
      ?.slice("sp_key=".length) ||
    ""
  );
}

function requireKey(req, res, next) {
  if (!config.appPassword) return next();
  if (keyFrom(req) === config.appPassword) return next();
  res.status(401).json({ error: { code: "unauthorized", message: "access key required" } });
}

/* ---------- helpers ---------- */

const json = (res, code, body) => res.status(code).json(body);
const fail = (res, code, message) => json(res, code, { error: { code, message } });

const CODE_STATUS = {
  too_large: 413,
  unsupported_format: 415,
  no_audio: 422,
  duration_too_long: 422,
  corrupt: 422,
  queue_full: 429,
  rate_limited: 429,
  unauthorized: 401,
  no_token: 503,
  separation_failed: 502,
  cancelled: 409,
};

function sendError(res, err, req) {
  const code = err?.code && typeof err.code === "string" ? err.code : "internal";
  const status = CODE_STATUS[code] || 500;
  if (status >= 500) console.error("[sawtpure]", code, err?.message);
  if (code === "too_large") {
    // The body is still arriving; answer first, then drop the connection.
    res.setHeader("connection", "close");
    res.on("finish", () => {
      try {
        req?.destroy();
      } catch {}
    });
  }
  res.status(status).json({ error: { code, message: String(err?.message || code).slice(0, 300) } });
}

function streamToFile(req, dest, maxBytes) {
  return new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(dest);
    let total = 0;
    let settled = false;
    const done = (err, size) => {
      if (settled) return;
      settled = true;
      if (err) {
        ws.destroy();
        reject(err);
      } else resolve(size);
    };
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.unpipe(ws);
        done(new MediaError("too_large", `more than ${config.maxUploadMb} MB`));
      }
    });
    req.on("aborted", () => done(new MediaError("cancelled")));
    req.on("error", (err) => done(new MediaError("internal", err.message)));
    ws.on("error", (err) => done(new MediaError("internal", err.message)));
    ws.on("finish", () => done(null, total));
    req.pipe(ws);
  });
}

function streamMultipart(req, dest, maxBytes) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let ws = null;
    let size = 0;
    let bb;
    const done = (err) => {
      if (settled) return;
      settled = true;
      if (err) {
        try {
          ws?.destroy();
        } catch {}
        reject(err);
      } else resolve(size);
    };
    try {
      bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: maxBytes } });
    } catch (err) {
      return reject(new MediaError("internal", `multipart parse: ${err.message}`));
    }
    bb.on("file", (_name, file) => {
      ws = fs.createWriteStream(dest);
      file.on("limit", () => {
        req.unpipe();
        done(new MediaError("too_large", `more than ${config.maxUploadMb} MB`));
      });
      file.on("data", (d) => {
        size += d.length;
      });
      file.on("error", (err) => done(new MediaError("internal", err.message)));
      ws.on("error", (err) => done(new MediaError("internal", err.message)));
      ws.on("finish", () => done(null));
      file.pipe(ws);
    });
    bb.on("error", (err) => done(new MediaError("internal", `multipart: ${err.message}`)));
    req.on("aborted", () => done(new MediaError("cancelled")));
    bb.on("close", () => {
      if (!ws) done(new MediaError("unsupported_format", "no file part in the request"));
    });
    req.pipe(bb);
  });
}

function serveFile(req, res, file, { download, filename, contentType } = {}) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return fail(res, 404, "gone");
  }
  const type = contentType || (file.endsWith(".mp4") ? "video/mp4" : "application/octet-stream");
  res.setHeader("content-type", type);
  res.setHeader("accept-ranges", "bytes");
  res.setHeader("cache-control", "private, max-age=0, no-store");
  if (download) {
    res.setHeader("content-disposition", `attachment; filename="${filename || path.basename(file)}"`);
  }
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Number(m[2]) : stat.size - 1;
      if (start >= stat.size || end >= stat.size || start > end) {
        res.setHeader("content-range", `bytes */${stat.size}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader("content-range", `bytes ${start}-${end}/${stat.size}`);
      res.setHeader("content-length", String(end - start + 1));
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
  }
  res.setHeader("content-length", String(stat.size));
  return fs.createReadStream(file).pipe(res);
}

/* ---------- API ---------- */

app.get("/api/health", async (_req, res) => {
  const ffmpeg = await ffmpegAvailable();
  json(res, 200, {
    ok: ffmpeg,
    ffmpeg,
    separator: config.separator,
    token_configured:
      config.separator === "mock"
        ? true
        : config.separator === "hfspace"
          ? !!config.hfSpaceId || !!config.hfSpaceUrl
          : !!config.replicateToken,
    hfspace: config.separator === "hfspace" ? { space: config.hfSpaceId, url: spaceUrl(), token: !!config.hfToken } : null,
    queue: store.queue.length,
    running: store.running,
  });
});

app.get("/api/config", (_req, res) => {
  json(res, 200, {
    max_upload_mb: config.maxUploadMb,
    max_duration_seconds: limits.maxDurationSeconds,
    job_ttl_seconds: config.jobTtlSeconds,
    separator: config.separator,
    auth_required: !!config.appPassword,
    accepts: ["mp4", "mov", "webm"],
  });
});

app.post("/api/process", apiLimiter, requireKey, uploadLimiter, async (req, res) => {
  const filename = String(req.query.filename || "video.mp4");
  const enhance = req.query.enhance === "1" || req.query.enhance === "true";
  const preserve = req.query.preserve !== "0" && req.query.preserve !== "false";

  const job = store.create({ filename, enhance, preserve });
  try {
    const type = String(req.headers["content-type"] || "");
    if (type.includes("multipart/form-data")) {
      await streamMultipart(req, job.inputPath, limits.maxUploadBytes);
    } else {
      await streamToFile(req, job.inputPath, limits.maxUploadBytes);
    }
    const stat = await fsp.stat(job.inputPath);
    if (!stat.size) throw new MediaError("unsupported_format", "empty upload");
    store.enqueue(job);
    json(res, 202, { job_id: job.id, status: store.publicView(job) });
  } catch (err) {
    store.destroy(job);
    sendError(res, err, req);
  }
});

app.get("/api/status/:id", (req, res) => {
  const job = store.get(req.params.id);
  if (!job) return fail(res, 404, "unknown or expired job");
  json(res, 200, store.publicView(job));
});

app.get("/api/events/:id", (req, res) => {
  const job = store.get(req.params.id);
  if (!job) return fail(res, 404, "unknown or expired job");
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  const send = (view) => res.write(`data: ${JSON.stringify(view)}\n\n`);
  send(store.publicView(job));
  const off = store.subscribe(job.id, (view) => {
    send(view);
    if (["done", "error", "cancelled"].includes(view.state)) {
      off();
      res.end();
    }
  });
  const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
  req.on("close", () => {
    clearInterval(ping);
    off();
  });
});

app.get("/api/media/:id/:kind", requireKey, (req, res) => {
  const job = store.get(req.params.id);
  if (!job) return fail(res, 404, "unknown or expired job");
  if (req.params.kind === "original") return serveFile(req, res, job.inputPath);
  if (req.params.kind === "clean" && job.state === "done") return serveFile(req, res, job.outputPath);
  fail(res, 404, "not available");
});

app.get("/api/download/:id", requireKey, (req, res) => {
  const job = store.get(req.params.id);
  if (!job) return fail(res, 404, "unknown or expired job");
  if (job.state !== "done") return fail(res, 409, "the job is not finished");
  store.markDownloaded(job.id);
  serveFile(req, res, job.outputPath, {
    download: true,
    filename: job.result?.filename || "sawtpure-clean.mp4",
  });
});

app.delete("/api/job/:id", requireKey, (req, res) => {
  const ok = store.cancel(req.params.id);
  if (!ok) return fail(res, 404, "unknown job");
  json(res, 200, { cancelled: true });
});

/* ---------- built UI ---------- */

const uiDir = path.resolve(__dirname, "../../frontend/dist");
if (fs.existsSync(uiDir)) {
  app.use(express.static(uiDir, { index: "index.html", maxAge: "1h" }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(uiDir, "index.html"));
  });
}

app.use((err, req, res, _next) => {
  sendError(res, err, req);
});

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(
    `[sawtpure] listening on :${config.port} · separator=${config.separator} · ` +
      `limits=${config.maxUploadMb}MB/${config.maxDurationSeconds}s · ttl=${config.jobTtlSeconds}s`
  );
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
