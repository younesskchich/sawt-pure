# صوت نقي · SawtPure

Remove the background music from a short video and keep the human voice and the original picture. Upload a Reel or Story, get the same video back with a clean voice and an untouched video stream, ready to post.

![SawtPure on a phone](docs/shots/01-idle-mobile-ar-dark.png)

## Cost and hosting, in one place

Read this first, because nothing here is free except the hosting and the preview.

- **Free: hosting.** The app is a Node service with FFmpeg in the image, and it fits a free container: Render's free web service (512 MB RAM, 0.1 CPU, Docker, no card, sleeps after 15 idle minutes) or Koyeb's free instance (512 MB, one per organisation). Both are enough because the heavy model does not run here.
- **Not free: the separation step.** It runs on Replicate, which bills per GPU second and needs a card on the account. On a T4 that is about $0.000225 per second, and a 30-second clip uses a few seconds of GPU, so it is a fraction of a cent per video. There is no free tier that covers this, so the real pipeline costs money per video.
- **Free today, for a whole video: your ZeroGPU Space.** `huggingface.co/spaces/Younesggs20/voiceonly` runs Demucs on free GPU quota (about 5 minutes a day, roughly 20+ short clips). Set `SEPARATOR=hfspace` and this backend sends the video there and brings back the finished MP4, so the whole job costs nothing. It takes a video and returns a video, so in that mode it replaces the local pipeline instead of plugging in as a separator; see [the hfspace section](#the-free-path-separatorhfspace).
- **Free: the UI.** `SawtPure-1.0.html` is one self-contained file that opens offline in a browser and walks the whole flow. It does not process anything: the result tab plays your own file and the download is the original renamed `-preview.mp4`. The app says so on screen.

## What it does

- Drag-and-drop upload for `.mp4`, `.mov`, `.webm`, up to **100 MB** and **3 minutes**.
- Four stages with real progress: extract audio, separate vocals from music, re-merge with the clean voice, ready.
- Result with an **Original / Clean** toggle that keeps the playhead where it was when you switch.
- Download as MP4 with `Content-Disposition`, or start another video.
- Two options: **Enhance voice clarity** (`highpass=f=80,loudnorm`) and **Preserve video quality** (copy the video stream instead of re-encoding it).
- Arabic RTL by default, English toggle, dark mode by default, mobile-first.

## How it works

```
upload ─► ffprobe: real video? has audio? length? codec?
       ─► ffmpeg  -map 0:a:0 -ac 2 -ar 44100 -c:a pcm_s16le        (audio.wav)
       ─► Replicate: replicate.files.create(audio.wav) → predictions.create
          cjwbw/demucs, stem=vocals, model_name=htdemucs, output_format=wav
       ─► download only the vocals URL (the music stem is measured, then dropped)
       ─► ffmpeg  -map 0:v:0 -c:v copy -c:a aac -b:a 192k
                  -af "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,apad"
                  -movflags +faststart -shortest                        (clean.mp4)
```

The video stream is copied, never re-encoded, whenever the source is H.264/HEVC, 8-bit, 4:2:0 and has even dimensions. VP9, AV1, 10-bit and odd-sized sources are re-encoded to H.264 `yuv420p` because Instagram rejects them; the API reports `video_mode: copy | transcode`.

## Run it locally

You need **Node 20+** and **FFmpeg** on `PATH`.

```bash
# 1. check FFmpeg
ffmpeg -version && ffprobe -version

# 2. backend
cd backend && npm install

# 3. frontend (builds the UI the backend serves)
cd ../frontend && npm install && npm run build && cd ..

# 4. configuration
cp .env.example .env
# put your token in .env: REPLICATE_API_TOKEN=r8_...

# 5. run (API + built UI on one port)
cd backend && npm start
```

Open `http://localhost:8000`. If `APP_PASSWORD` is set in `.env`, the page asks for it once and keeps it in the browser.

For UI work: `cd frontend && npm run dev` (Vite on :5173, proxies `/api` to :8000).

To rebuild the single offline file: `cd frontend && SINGLE_FILE=1 npx vite build` → `dist-single/index.html`.

## Replicate: which model, and why the Files API

- Pinned version: `cjwbw/demucs` @ `25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953`, inputs `audio`, `model_name=htdemucs`, `stem=vocals`, `output_format=wav`. Do not float the version: the pipeline expects `{vocals, other}` back.
- **Why the Files API:** a model input is a URL, and a 3-minute 44.1 kHz stereo WAV is about 31 MB, so a data URL (only sane under ~256 KB) is out. The server uploads the WAV with `replicate.files.create` (100 MiB cap, files expire after 24 h), passes `urls.get` as `audio`, and deletes the upload when the prediction ends.
- The client is server-side only, as the docs say; the browser never talks to Replicate.
- If `REPLICATE_API_TOKEN` is missing, `/api/process` answers `503 no_token` and the UI shows "the server is running but has no Replicate key".

## The free path: `SEPARATOR=hfspace`

The Space is a Gradio app with one event: `process(video, enhance) -> (video, file, status)`. It does the whole job there (extract, Demucs on ZeroGPU, optional polish, remux), so with `SEPARATOR=hfspace` this backend becomes a thin, validated front end for it:

```
upload ─► ffprobe + our own limits (100 MB / 180 s / has audio)
       ─► POST {space}/gradio_api/upload                     (the original video)
       ─► POST {space}/gradio_api/call/process  [{path, meta}, enhance]
       ─► GET  {space}/gradio_api/call/process/{event_id}    (SSE until complete)
       ─► download the returned MP4 ─► ffprobe it ─► serve it with the same
          result, download and cleanup endpoints as the other modes
```

```bash
SEPARATOR=hfspace
HF_SPACE_ID=Younesggs20/voiceonly
HF_TOKEN=hf_...          # only because that Space is private; read access is enough
HF_SPACE_WAKE_SECONDS=120
HF_SPACE_TIMEOUT_SECONDS=600
```

What changes in this mode:

- The upload that leaves the server is the **video** (up to 100 MB), not the extracted WAV, and it goes to Hugging Face, not to Replicate.
- **`preserve video quality` is ignored**: the Space decides copy vs transcode on its own and reports which one it did, and that is what the result shows.
- **The measured residual-music notice cannot be produced**: no music stem comes back, so `residual` stays `false` rather than guessing. The Space's own note is passed through in the job status.
- Everything else is the same: local validation, job states, progress, cancel (which aborts our request; the Space job keeps running to the end), TTL cleanup, the download endpoint.

What breaks in practice, and how it is handled:

| situation | what happens |
| --- | --- |
| Space asleep (it sleeps after ~48 h idle) | the first request takes ~30 s; the client retries 503/502 for `HF_SPACE_WAKE_SECONDS` (120 s by default) before failing with `space_unavailable` |
| daily ZeroGPU quota spent | the Space falls back to CPU by itself (its code catches the GPU error and retries), so a 30 s clip takes roughly 35–60 s instead of 4–10 s |
| `@spaces.GPU(duration=180)` per-call cap | GPU work longer than 180 s fails there and retries on CPU; nothing to configure here |
| one job at a time, queue of 4 | a busy Space queues you; `HF_SPACE_TIMEOUT_SECONDS` (600 s) is the outer bound |
| file limits | the Space enforces its own 100 MB / 180 s, the same numbers this backend enforces, so nothing is sent that it will refuse |
| private Space without a token | every call returns 401 and the job fails with `space_unavailable`; the message says the token is missing |

## API

| method | path | what it does |
| --- | --- | --- |
| `POST` | `/api/process?filename=&enhance=0\|1&preserve=0\|1` | streamed upload (raw body or multipart), answers `202 {job_id}` |
| `GET` | `/api/status/:id` | state, progress 0–100, stage, `stages_done`, ETA, error, result |
| `GET` | `/api/events/:id` | the same over SSE |
| `GET` | `/api/media/:id/original` | the upload, for the "before" player (range requests supported) |
| `GET` | `/api/media/:id/clean` | the result, for the "after" player |
| `GET` | `/api/download/:id` | the MP4 as an attachment; starts the short cleanup clock |
| `DELETE` | `/api/job/:id` | cancel a queued or running job and delete its files |
| `GET` | `/api/config` | limits, separator, whether a key is required |
| `GET` | `/api/health` | FFmpeg present, separator, queue depth |

Error codes are stable and translated in the UI: `too_large`, `unsupported_format`, `no_audio`, `duration_too_long`, `corrupt`, `queue_full`, `rate_limited`, `unauthorized`, `no_token`, `separation_failed`, `cancelled`, `timeout`, `internal`.

## Limits, validation and privacy

- Type, size and duration are checked before the file is queued; FFprobe confirms there is a real video stream and an audio track.
- One heavy job at a time (`WORKERS=1`) and a queue of `MAX_QUEUE` (3), because each job holds an FFmpeg process and a 30 MB WAV.
- Uploads are rate limited per IP (`RATE_UPLOADS_PER_HOUR`, default 10) and the API per minute (`RATE_REQUESTS_PER_MINUTE`, default 120).
- Files are deleted `JOB_TTL_SECONDS` (30 min) after the job finishes, or `DOWNLOAD_GRACE_SECONDS` (2 min) after the download button is used. Whatever is left in `TEMP_DIR` when the server starts is deleted, because jobs only live in memory.
- The Replicate upload is deleted as soon as the prediction ends; the intermediate WAV and the music stem are deleted as soon as the result exists.
- `APP_PASSWORD` gates upload, download, media and cancel. Without it, anyone with the URL can spend your Replicate credit.

## Three modes: `replicate`, `hfspace`, `mock`

`SEPARATOR` picks one: **replicate** (hosted Demucs, paid, best control), **hfspace** (your ZeroGPU Space, free, whole job runs there), **mock** (no separation, for testing the FFmpeg path).

## Test mode: `SEPARATOR=mock`

Set `SEPARATOR=mock` to run the whole pipeline with no separation and no cost: the extracted audio is remuxed straight back under the video. Every other step (probe, validation, extraction, remux, progress, cleanup) is real, so it is the way to check the FFmpeg path and the UI against the real API without a Replicate account. The API reports `separator: "mock"`.

## Reproducing the checks

```bash
# whole pipeline, no browser, no cost
SEPARATOR=mock node scripts/test-pipeline.mjs testmedia/clip.mp4

# the hfspace path against a stand-in Gradio server (no Space, no token)
node scripts/test-hfspace.mjs

# what a failure looks like when the Space is unreachable
SEPARATOR=hfspace HF_SPACE_URL=http://127.0.0.1:8299 HF_SPACE_WAKE_SECONDS=5 \
  node scripts/test-pipeline.mjs testmedia/clip.mp4     # -> space_unavailable
```

`scripts/mock-gradio-space.mjs` is the stand-in: it speaks the same upload / call /
SSE / file endpoints as a Gradio Space, so the client code can be tested without
an account.

## Verified, not claimed

Measured in this build on a 6 s 720×1280 H.264 + AAC clip, `SEPARATOR=mock`, on one core:

| check | result |
| --- | --- |
| video stream MD5, input vs output | **identical** (`-c:v copy` confirmed) |
| audio in the result | AAC, 44.1 kHz, stereo, ~189 kbps |
| `moov` before `mdat` | yes (faststart) |
| duration / resolution | 6.000 s, 720×1280 preserved |
| no audio track | `no_audio` |
| corrupt file | `corrupt` |
| 200 s clip | `duration_too_long` |
| 2.4 MB upload against a 1 MB cap | HTTP 413 `too_large` |
| third concurrent job | `queue_full` |
| 11th upload in an hour | HTTP 429 `rate_limited` |
| cancel | job folder deleted |
| client-side checks | wrong type, >100 MB, >3 min, unreadable file each get their own message |

`SEPARATOR=hfspace` was tested against a stand-in server that speaks the same Gradio protocol (upload, `/gradio_api/call/process`, SSE completion, file download): the job ran end to end, `video_mode` was parsed from the Space's note, the returned file was probed and served through the normal download endpoint, and the job folder held only `input.mp4` and `clean.mp4`.

**Not verified, and this matters:**
- The Replicate call itself. There was no token in the build environment, so the adapter is written against the documented client API (`files.create`, `predictions.create/get/cancel`) but has never run against the live service. Treat the first real run as the test.
- The hfspace path against the real Space. It is private, so it answers 401 without a token and there was none here. What is known about it comes from its own source (`space/app.py` in the sawt-safi repo): Gradio 5.12, one event `process(video, enhance)` with outputs `(video, file, markdown)`, `show_api=False`, queue of 4, `@spaces.GPU(duration=180)`. The endpoint name is configurable with `HF_SPACE_API_NAME` in case the built app exposes a different one.
- The Dockerfile build (no Docker here).

## Docker

```bash
cp .env.example .env      # set REPLICATE_API_TOKEN and APP_PASSWORD
docker compose up -d --build
```

One image: `node:20-bookworm-slim` + FFmpeg + the built UI, 512 MB memory limit, healthcheck on `/api/health`. The Dockerfile is included but was **not built here** (no Docker in the build environment); the same commands were run natively (`npm ci`, `npm run build`, `npm start`) and pass.

## Deploy free

**Render** (no card): New → Web Service → Docker → connect the repo → plan **Free** → add the environment variables from `.env.example`. It sleeps after 15 idle minutes and wakes in about a minute.

**Koyeb** (no card): one free web service, 512 MB, Docker, scales to zero after an hour without traffic.

Hugging Face Docker and Gradio Spaces now require a paid plan (free accounts only get up to two ZeroGPU Gradio Spaces), so the Node app cannot live there.

## What it does not do

- No accounts: one optional shared key instead of users, no database, no job history.
- Separation is stem separation, not magic. When the music is loud or mixed into the speech, some residue stays; the result card says so, and that notice is triggered by a measurement (the music stem within 6 dB of the voice), not by a guess.
- No direct import from Instagram: download the video, then upload it.
- No mobile app: one responsive web UI.
- In `SEPARATOR=hfspace` mode the video leaves the server for Hugging Face, the preserve toggle is ignored, and the residual-music notice cannot be measured.
