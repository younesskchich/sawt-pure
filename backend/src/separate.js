import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import { config } from "./config.js";
import { MediaError } from "./media.js";

let clientPromise = null;

async function getClient() {
  if (!config.replicateToken) {
    throw new MediaError("no_token", "REPLICATE_API_TOKEN is not set on the server");
  }
  if (!clientPromise) {
    clientPromise = import("replicate").then(
      ({ default: Replicate }) =>
        new Replicate({ auth: config.replicateToken, userAgent: "sawtpure/1.0" })
    );
  }
  return clientPromise;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function downloadTo(url, dest, signal) {
  const res = await fetch(url, { signal, redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new MediaError("separation_failed", `download failed: HTTP ${res.status}`);
  }
  await streamPipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest), { signal });
}

function pickUrl(output, keys) {
  if (!output) return null;
  if (typeof output === "string") return output;
  if (Array.isArray(output)) {
    const first = output.find((o) => typeof o === "string" || typeof o?.url === "function" || typeof o?.url === "string");
    if (!first) return null;
    return typeof first === "string" ? first : typeof first.url === "function" ? first.url() : first.url;
  }
  for (const key of keys) {
    const v = output[key];
    if (!v) continue;
    if (typeof v === "string") return v;
    if (typeof v?.url === "function") return v.url();
    if (typeof v?.url === "string") return v.url;
  }
  return null;
}

/**
 * Isolate the vocals stem.
 *
 * Replicate path (the production one): the extracted WAV is uploaded with the
 * Replicate Files API, the pinned Demucs version is run in two-stem mode with
 * stem=vocals, and only the returned vocals audio is downloaded. The music
 * stem is downloaded too, but only to measure how loud it was next to the
 * voice (that drives the "residual artefacts" notice); it is deleted with the
 * rest of the job.
 *
 * SEPARATOR=mock skips separation entirely. It exists so the whole FFmpeg path
 * can be tested without spending a cent, and the API reports it as "mock".
 */
export async function separate({ wavPath, outDir, signal, onPrediction }) {
  const vocalsPath = path.join(outDir, "vocals.wav");
  const otherPath = path.join(outDir, "other.wav");

  if (config.separator === "mock") {
    await fsp.copyFile(wavPath, vocalsPath);
    return { vocalsPath, otherPath: null, provider: "mock" };
  }
  if (config.separator !== "replicate") {
    throw new MediaError("internal", `unknown SEPARATOR "${config.separator}"`);
  }

  const replicate = await getClient();
  const blob = await fs.openAsBlob(wavPath, { type: "audio/wav" });
  let uploaded = null;
  try {
    uploaded = await replicate.files.create(blob, { job: path.basename(outDir) });
    const inputUrl = uploaded?.urls?.get;
    if (!inputUrl) throw new MediaError("separation_failed", "Replicate did not return a file URL");

    const input = {
      audio: inputUrl,
      model_name: config.demucsModel,
      stem: "vocals",
      shifts: config.demucsShifts,
      overlap: 0.25,
      clip_mode: "rescale",
      output_format: "wav",
      float32: false,
    };

    const version = config.replicateVersion;
    const created = version.includes("/")
      ? await replicate.predictions.create({ model: version, input })
      : await replicate.predictions.create({ version, input });

    let prediction = created;
    for (;;) {
      if (signal?.aborted) {
        try {
          await replicate.predictions.cancel(prediction.id);
        } catch {
          /* cancel is best effort */
        }
        throw new MediaError("cancelled");
      }
      if (["succeeded", "failed", "canceled"].includes(prediction.status)) break;
      await sleep(1500);
      prediction = await replicate.predictions.get(prediction.id);
      onPrediction?.(prediction);
    }

    if (prediction.status !== "succeeded") {
      const detail = prediction.error || prediction.status;
      throw new MediaError("separation_failed", String(detail).slice(0, 300));
    }

    const vocalsUrl = pickUrl(prediction.output, ["vocals", "no_stem"]);
    if (!vocalsUrl) throw new MediaError("separation_failed", "no vocals in the model output");
    await downloadTo(vocalsUrl, vocalsPath, signal);

    const otherUrl = pickUrl(prediction.output, ["other", "no_vocals", "accompaniment"]);
    let other = null;
    if (otherUrl) {
      try {
        await downloadTo(otherUrl, otherPath, signal);
        other = otherPath;
      } catch {
        other = null; // the notice is optional, the result is not
      }
    }
    return { vocalsPath, otherPath: other, provider: `replicate:${config.replicateModel}` };
  } finally {
    if (uploaded?.id) {
      try {
        await replicate.files.delete(uploaded.id);
      } catch {
        /* files expire on their own after 24h */
      }
    }
  }
}
