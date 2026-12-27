export type Stage = 1 | 2 | 3 | 4;

export interface Progress {
  progress: number;
  stage: Stage;
  stagesDone: number[];
  etaSeconds?: number | null;
}

export interface ProcessOptions {
  enhance: boolean;
  preserve: boolean;
}

export interface Result {
  originalUrl: string;
  cleanUrl: string;
  downloadUrl: string;
  downloadName: string;
  sizeBytes: number | null;
  durationSeconds: number | null;
  videoMode: "copy" | "transcode" | null;
  residual: boolean;
  mock: boolean;
  testMode?: boolean;
  jobId?: string;
}

export type OnProgress = (p: Progress) => void;

export class ApiError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
    this.name = "ApiError";
  }
}
