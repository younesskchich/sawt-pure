// Test-only: a stand-in for the Gradio Space that speaks the same protocol.
import { createRequire } from "node:module";
const require = createRequire(new URL("../backend/package.json", import.meta.url));
const express = require("express");
const busboy = require("busboy");
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const app = express();
const DIR = "/tmp/mockspace";
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
const calls = new Map();

app.get("/gradio_api/info", (_req, res) => res.json({ named_endpoints: { "/process": {} } }));

app.post("/gradio_api/upload", (req, res) => {
  const bb = busboy({ headers: req.headers });
  bb.on("file", (_n, file, info) => {
    const dest = path.join(DIR, `up-${Date.now()}-${info.filename}`);
    const ws = fs.createWriteStream(dest);
    file.pipe(ws);
    ws.on("finish", () => res.json([dest]));
  });
  req.pipe(bb);
});

app.post("/gradio_api/call/process", express.json(), (req, res) => {
  const [video, enhance] = req.body.data;
  const id = `e${Date.now()}`;
  const out = path.join(DIR, `out-${id}.mp4`);
  // Stand-in work: remux so the file that comes back is provably a new file.
  const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-i", video.path, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out]);
  calls.set(id, { out, ok: r.status === 0, enhance, err: r.stderr?.toString().slice(0, 300) });
  res.json({ event_id: id });
});

app.get("/gradio_api/call/process/:id", (req, res) => {
  const c = calls.get(req.params.id);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  res.write("event: generating\ndata: null\n\n");
  setTimeout(() => {
    if (!c || !c.ok) {
      res.write(`event: error\ndata: ${JSON.stringify(c?.err || "no such event")}\n\n`);
      return res.end();
    }
    const outputs = [
      { video: { path: c.out, url: `http://127.0.0.1:8200/out/${path.basename(c.out)}` } },
      { path: c.out, url: `http://127.0.0.1:8200/out/${path.basename(c.out)}` },
      "### سالا ✅ / Done · 6.0s فيديو · معالجة 2s · ZeroGPU · نسخة بلا إعادة ترميز",
    ];
    res.write(`event: complete\ndata: ${JSON.stringify(outputs)}\n\n`);
    res.end();
  }, 600);
});

app.get("/out/:name", (req, res) => res.sendFile(path.join(DIR, path.basename(req.params.name))));
app.listen(8200, "127.0.0.1", () => console.log("mock space on 8200"));
