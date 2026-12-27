export function formatBytes(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export function formatDuration(s: number | null | undefined): string {
  if (s == null || !isFinite(s)) return "—";
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

export const ALLOWED_EXT = ["mp4", "mov", "webm", "m4v"];
export const ALLOWED_MIME = ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"];

export function extOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name.toLowerCase());
  return m ? m[1] : "";
}

export function looksLikeVideo(file: File): boolean {
  if (ALLOWED_EXT.includes(extOf(file.name))) return true;
  return ALLOWED_MIME.includes(file.type);
}

export interface VideoMeta {
  duration: number;
  width: number;
  height: number;
}

export function readVideoMeta(file: File): Promise<VideoMeta> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      fn();
    };
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => {
      const duration = isFinite(v.duration) ? v.duration : 0;
      const meta = { duration, width: v.videoWidth, height: v.videoHeight };
      done(() => resolve(meta));
    };
    v.onerror = () => done(() => reject(new Error("corrupt")));
    v.src = url;
    // Some Android WebViews never fire either event for exotic containers.
    setTimeout(() => done(() => reject(new Error("corrupt"))), 12000);
  });
}
