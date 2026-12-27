import { spawn } from "node:child_process";

export class MediaError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
    this.name = "MediaError";
  }
}

export function run(bin, args, { signal, timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timer = null;

    const onAbort = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };

    if (signal) {
      if (signal.aborted) onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
    }
    if (timeoutMs > 0) {
      timer = setTimeout(onAbort, timeoutMs);
    }

    child.stdout.on("data", (d) => {
      stdout += d.toString();
      if (stdout.length > 4_000_000) stdout = stdout.slice(-2_000_000);
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 400_000) stderr = stderr.slice(-200_000);
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(new MediaError("ffmpeg_missing", `${bin}: ${err.message}`));
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      if (signal?.aborted) return reject(new MediaError("cancelled"));
      if (code !== 0) {
        const tail = stderr.trim().split("\n").slice(-4).join(" | ");
        return reject(new MediaError("ffmpeg_failed", `${bin} exited ${code}: ${tail}`));
      }
      resolve({ stdout, stderr });
    });
  });
}

export async function probe(file) {
  let parsed;
  try {
    const { stdout } = await run(
      "ffprobe",
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
      { timeoutMs: 60_000 }
    );
    parsed = JSON.parse(stdout);
  } catch (err) {
    if (err instanceof MediaError && err.code === "ffmpeg_missing") throw err;
    throw new MediaError("corrupt", "ffprobe could not read the file");
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const video = streams.find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  const audio = streams.find((s) => s.codec_type === "audio");
  const duration = Number(parsed.format?.duration ?? video?.duration ?? audio?.duration ?? 0);
  return {
    duration: Number.isFinite(duration) ? duration : 0,
    hasVideo: !!video,
    hasAudio: !!audio,
    width: Number(video?.width || 0),
    height: Number(video?.height || 0),
    vcodec: video?.codec_name || "",
    acodec: audio?.codec_name || "",
    pixFmt: video?.pix_fmt || "",
    formatName: parsed.format?.format_name || "",
  };
}

// A source can keep its video stream bit-for-bit when it is H.264/HEVC, 8-bit,
// 4:2:0 and has even dimensions. Everything else is re-encoded so Instagram
// accepts it.
export function videoModeFor(info) {
  const even = info.width % 2 === 0 && info.height % 2 === 0;
  const codecOk = ["h264", "hevc"].includes(info.vcodec);
  const pixOk = ["yuv420p", "yuvj420p"].includes(info.pixFmt);
  return codecOk && pixOk && even ? "copy" : "transcode";
}

export async function extractAudio(input, outWav, signal) {
  await run(
    "ffmpeg",
    ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", outWav],
    { signal, timeoutMs: 5 * 60 * 1000 }
  );
}

export async function remux({ video, audio, out, mode, polish, signal, crf = 18 }) {
  const audioFilter = [polish ? "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11" : null, "apad"]
    .filter(Boolean)
    .join(",");
  const args = [
    "-y", "-hide_banner", "-loglevel", "error",
    "-i", video,
    "-i", audio,
    "-map", "0:v:0", "-map", "1:a:0",
  ];
  if (mode === "copy") {
    args.push("-c:v", "copy");
  } else {
    args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-pix_fmt", "yuv420p");
  }
  args.push("-af", audioFilter, "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2");
  args.push("-movflags", "+faststart", "-shortest", out);
  await run("ffmpeg", args, { signal, timeoutMs: 10 * 60 * 1000 });
}

// Mean loudness of a file in dBFS, used to judge whether the music stem is loud
// enough next to the voice that residue is likely. Returns null when unknown.
export async function meanVolumeDb(file) {
  try {
    const { stderr } = await run(
      "ffmpeg",
      ["-hide_banner", "-nostats", "-i", file, "-af", "volumedetect", "-f", "null", "-"],
      { timeoutMs: 120_000 }
    );
    const m = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(stderr);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

export function ffmpegAvailable() {
  return run("ffmpeg", ["-version"], { timeoutMs: 15_000 })
    .then(({ stdout }) => /ffmpeg version/i.test(stdout))
    .catch(() => false);
}
