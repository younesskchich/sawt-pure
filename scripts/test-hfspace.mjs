// Checks SEPARATOR=hfspace end to end without touching the real Space:
// starts the stand-in Gradio server, then runs the normal pipeline test against it.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const space = spawn("node", ["scripts/mock-gradio-space.mjs"], { stdio: ["ignore", "pipe", "pipe"] });
space.stdout.on("data", (d) => console.log("[space]", d.toString().trim()));
space.stderr.on("data", (d) => console.log("[space err]", d.toString().trim()));
await delay(1200);

const test = spawn("node", ["scripts/test-pipeline.mjs", "testmedia/clip.mp4"], {
  stdio: "inherit",
  env: {
    ...process.env,
    SEPARATOR: "hfspace",
    HF_SPACE_URL: process.env.HF_SPACE_URL || "http://127.0.0.1:8200",
    PORT: process.env.PORT || "8135",
    TEMP_DIR: "/tmp/sawtpure-hf-test",
  },
});
test.on("exit", (code) => {
  space.kill("SIGKILL");
  process.exit(code ?? 0);
});
