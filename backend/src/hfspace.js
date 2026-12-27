import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import { config } from "./config.js";
import { MediaError } from "./media.js";

/**
 * Client for a Gradio Space that does the whole job (video in, video out).
 *
 * The Space this was written against is a gr.Blocks app with one event:
 *   run.click(process, inputs=[video_in, file_out? no: video_in, enhance],
 *             outputs=[video_out, file_out, status])
 * so the call is: upload the video, POST /gradio_api/call/process with
 * [{path, meta:{_type:"gradio.FileData"}}, enhance], then read the SSE stream
 * for the completion event. Gradio 4.x and 5.x serve that under
 * /gradio_api/call/...; older builds serve /call/..., so both are tried.
 *
 * A private Space needs a Hugging Face token with read access; a public one
 * needs nothing. Nothing here is guessed at runtime: if the protocol does not
 * answer as documented, the job fails with space_unavailable instead of
 * pretending it worked.
 */

export function spaceUrl() {
  if (config.hfSpaceUrl) return config.hfSpaceUrl.replace(/\/+$/, "");
  const [owner, name] = config.hfSpaceId.split("/");
  const host = `${owner}-${name}`.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-");
  return `https://${host}.hf.space`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function headers(extra = {}) {
  const h = { ...extra };
  if (config.hfToken) h.authorization = `Bearer ${config.hfToken}`;
  return h;
}

let prefix = null; // "/gradio_api" or "" once we know which one answers

async function resolvePrefix() {
  if (prefix !== null) return prefix;
  for (const candidate of ["/gradio_api", ""]) {
    try {
      const res = await fetch(`${spaceUrl()}${candidate}/info`, { headers: headers({ accept: "application/json" }) });
      if (res.ok || res.status === 401 || res.status === 403) {
        prefix = candidate;
        return prefix;
      }
    } catch {
      /* try the next shape */
    }
  }
  prefix = "/gradio_api";
  return prefix;
}

async function request(pathname, init = {}, { wakeSeconds = 0, signal } = {}) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    if (signal?.aborted) throw new MediaError("cancelled");
    let res;
    try {
      res = await fetch(`${spaceUrl()}${pathname}`, { ...init, headers: headers(init.headers), signal });
    } catch (err) {
      if (signal?.aborted) throw new MediaError("cancelled");
      lastError = err;
      res = null;
    }
    if (res && res.status !== 503 && res.status !== 502 && res.status !== 504) return res;
    if (!res) lastError = lastError || new Error("network");
    if (res && res.status === 503) lastError = new Error("space is starting");
    if (Date.now() - started > wakeSeconds * 1000) {
      throw new MediaError(
        "space_unavailable",
        `the Space did not answer within ${wakeSeconds}s (${lastError?.message || "HTTP 503"})`
      );
    }
    await sleep(4000); // a sleeping ZeroGPU Space takes ~30 s to wake
  }
}

async function uploadFile(filePath, signal) {
  const p = await resolvePrefix();
  const blob = await fs.openAsBlob(filePath, { type: "video/mp4" });
  const form = new FormData();
  form.append("files", blob, path.basename(filePath));
  const res = await request(`${p}/upload?upload_id=${crypto.randomUUID()}`, { method: "POST", body: form }, { wakeSeconds: config.hfSpaceWakeSeconds, signal });
  if (!res.ok) {
    throw new MediaError("space_unavailable", `upload failed: HTTP ${res.status}`);
  }
  const body = await res.json();
  const serverPath = Array.isArray(body) ? body[0] : body?.files?.[0];
  if (!serverPath) throw new MediaError("space_unavailable", "the Space returned no path for the upload");
  return serverPath;
}

async function startCall(data, signal) {
  const p = await resolvePrefix();
  const res = await request(
    `${p}/call/${config.hfSpaceApiName}`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) },
    { wakeSeconds: config.hfSpaceWakeSeconds, signal }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new MediaError("space_unavailable", `call failed: HTTP ${res.status} ${text.slice(0, 200)}`);
  }
  const body = await res.json();
  if (!body?.event_id) throw new MediaError("space_unavailable", "the Space returned no event_id");
  return body.event_id;
}

async function readResult(eventId, { signal, onTick }) {
  const p = await resolvePrefix();
  const res = await request(
    `${p}/call/${config.hfSpaceApiName}/${eventId}`,
    { headers: { accept: "text/event-stream" } },
    { wakeSeconds: 30, signal }
  );
  if (!res.ok || !res.body) throw new MediaError("space_unavailable", `result stream failed: HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split;
    while ((split = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      const lines = block.split("\n");
      const event = lines.find((l) => l.startsWith("event:"))?.slice(6).trim();
      const dataLine = lines.find((l) => l.startsWith("data:"))?.slice(5).trim();
      if (event === "heartbeat" || event === "generating") {
        onTick?.(event);
        continue;
      }
      if (event === "error") {
        throw new MediaError("separation_failed", (dataLine || "the Space reported an error").slice(0, 300));
      }
      if (event === "complete") {
        if (!dataLine) throw new MediaError("space_unavailable", "empty completion payload");
        return JSON.parse(dataLine);
      }
      if (event === "process_completed" || (!event && dataLine?.startsWith("["))) {
        return JSON.parse(dataLine);
      }
    }
  }
  throw new MediaError("space_unavailable", "the result stream ended without a result");
}

function fileFromOutput(value) {
  if (!value) return null;
  const v = value.video || value.file || value;
  if (typeof v === "string") return v;
  if (v?.url) return v.url;
  if (v?.path) return `${spaceUrl()}${prefix || "/gradio_api"}/file=${encodeURIComponent(v.path)}`;
  return null;
}

async function download(url, dest, signal) {
  const res = await request(new URL(url).pathname + new URL(url).search, {}, { wakeSeconds: 30, signal });
  if (!res.ok || !res.body) throw new MediaError("space_unavailable", `download failed: HTTP ${res.status}`);
  await streamPipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest), { signal });
}

/**
 * Send the original video to the Space and bring back its finished MP4.
 * Returns the local path plus what the Space said about the video stream.
 */
export async function processWithSpace({ videoPath, outPath, enhance, signal, onStage }) {
  if (!config.hfSpaceId && !config.hfSpaceUrl) {
    throw new MediaError("space_unavailable", "HF_SPACE_ID / HF_SPACE_URL is not set");
  }
  onStage?.("upload", 10);
  const uploaded = await uploadFile(videoPath, signal);
  onStage?.("call", 30);
  const eventId = await startCall(
    [{ path: uploaded, meta: { _type: "gradio.FileData" }, orig_name: path.basename(videoPath) }, !!enhance],
    signal
  );
  onStage?.("wait", 45);
  const outputs = await readResult(eventId, {
    signal,
    onTick: () => onStage?.("wait", 60),
  });
  const url = fileFromOutput(Array.isArray(outputs) ? outputs[0] : outputs?.[0]) || fileFromOutput(Array.isArray(outputs) ? outputs[1] : outputs?.[1]);
  if (!url) throw new MediaError("separation_failed", "the Space returned no video file");
  onStage?.("download", 80);
  await download(url, outPath, signal);
  const note = Array.isArray(outputs) ? String(outputs[2] || "") : "";
  const videoMode = /تعاود ترميز|re-?encoded/i.test(note) ? "transcode" : /copy|بلا إعادة ترميز/i.test(note) ? "copy" : null;
  return { outPath, videoMode, note: note.slice(0, 400), provider: `hfspace:${config.hfSpaceId}` };
}
