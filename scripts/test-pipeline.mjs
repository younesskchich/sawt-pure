// End-to-end check of the running pipeline without a browser.
//   SEPARATOR=mock node scripts/test-pipeline.mjs testmedia/clip.mp4
//   SEPARATOR=hfspace HF_SPACE_URL=http://127.0.0.1:8200 node scripts/test-pipeline.mjs testmedia/clip.mp4
import { spawn } from "node:child_process";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const file = process.argv[2] || "testmedia/clip.mp4";
const port = process.env.PORT || "8134";
const api = `http://127.0.0.1:${port}`;
const log = (...a) => console.log("[test]", ...a);

const backend = spawn("node", ["backend/src/server.js"], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, PORT: port, TEMP_DIR: process.env.TEMP_DIR || "/tmp/sawtpure-test" },
});
backend.stdout.on("data", (d) => log("api:", d.toString().trim()));
backend.stderr.on("data", (d) => log("api err:", d.toString().trim()));

try {
  let health = null;
  for (let i = 0; i < 40 && !health; i++) {
    try {
      health = await (await fetch(`${api}/api/health`)).json();
    } catch {
      await delay(250);
    }
  }
  log("health:", JSON.stringify(health));

  const res = await fetch(`${api}/api/process?filename=${encodeURIComponent(file.split("/").pop())}&enhance=1&preserve=1`, {
    method: "POST",
    body: fs.readFileSync(file),
    headers: { "content-type": "video/mp4" },
  });
  const { job_id } = await res.json();
  let status;
  for (let i = 0; i < 120; i++) {
    await delay(400);
    status = await (await fetch(`${api}/api/status/${job_id}`)).json();
    if (["done", "error", "cancelled"].includes(status.state)) break;
  }
  log("final:", JSON.stringify({ state: status.state, progress: status.progress, stages: status.stages_done, separator: status.separator, error: status.error, result: status.result }));
  if (status.state === "done") {
    const dl = await fetch(`${api}${status.result.download}`);
    const bytes = Buffer.from(await dl.arrayBuffer());
    const out = "/tmp/sawtpure-result.mp4";
    fs.writeFileSync(out, bytes);
    log("downloaded", bytes.length, "bytes ->", out);
  }
} finally {
  backend.kill("SIGKILL");
  await delay(200);
}
