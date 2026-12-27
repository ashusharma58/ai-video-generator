# NamasteVideo.ai: Phase 0 pipeline

Turns a storyboard into a narrated 1080 × 1920 explainer, and revises one scene at a time. Written from the PRD (sections 6 to 8). It is a local prototype with no accounts, dashboard or publishing.

## What is real and what is a stand-in

| Part | State |
|---|---|
| Scene contract, validation, timing, captions, rendering, output checks, revisions | Real |
| The three storyboards in `storyboards/` | Stand-in: written by Claude, not by Gemini |
| Narration in the sample videos | Stand-in: an open-source voice (Kokoro), not ElevenLabs |
| `src/pipeline/plan.ts` (Gemini) and the ElevenLabs part of `src/pipeline/voice.ts` | Written from the current docs, never run against the live services |

Every video made with a stand-in says so on screen and in its `report.json`.

## Run it

Needs Node 22+, ffmpeg, and Chrome (or let Remotion download its own).

```sh
npm install
npm test && npm run typecheck
npm run pipeline -- make --board storyboards/upi.json --out my-video --voice elevenlabs
npm run pipeline -- revise --from my-video --out my-video-2 --scene request --request "Make the labels larger"
npm run pipeline -- plan --id tides --topic "Why are there two high tides a day?"
```

Finished files go to `runs/<name>/`: `video.mp4`, `storyboard.json`, `timeline.json` and `report.json`. A run is never overwritten.

Settings, read from the environment or an uncommitted `.env.local`:

- `GEMINI_API_KEY`, optional `GEMINI_MODEL` (default `gemini-3.8-flash`)
- `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_FEMALE`, `ELEVENLABS_VOICE_MALE`, optional `ELEVENLABS_MODEL` (default `eleven_multilingual_v2`)
- Optional `BROWSER_EXECUTABLE`
- For the stand-in voice only: `STANDIN_PYTHON` (with `kokoro-onnx`, `onnx`, `soundfile`) and `STANDIN_MODELS` (folder with `kokoro-v1.0.onnx` and `voices-v1.0.bin`)

## How it fits together

- `src/contract.ts`: the scene contract and the eight motion patterns. Model output is only ever parsed, never executed.
- `src/speech-text.ts`: spoken forms ("U P I") and each word's measured time. Missing or inconsistent timing stops the run.
- `src/timeline.ts`: ties each movement and caption to the words it belongs to, and enforces 60 to 90 seconds.
- `src/video/`: the drawing code. Each scene is rendered as its own clip.
- `src/pipeline/`: planning, voice, rendering, checks, revisions, and the command line.
- `tools/check_sync.py`: transcribes a finished video with a separate speech recogniser to check words and timing.

The app's video worker (`../web/worker`) uses this same code. Recordings and scene clips are cached by content, so a revision re-records only changed words and redraws only changed scenes. A revision that changes spoken words is refused until it is approved with `--approve-story`.

## Results, 26 December 2026

Measured on a 4-core cloud machine without a graphics card, using the stand-in script and voice.

| Video | Length | Full render | Words timed within 200 ms | One-scene revision | Revision render |
|---|---|---|---|---|---|
| How UPI works (process) | 77.1 s | 223 s | 98% | Larger labels, picture only | 42 s |
| Simple or compound interest (comparison) | 77.4 s | 226 s | 94% | Caption spelling only | 37 s |
| Do air coolers sell mangoes? (concept) | 71.7 s | 208 s | 97% | New narration, approved first | 37 s |

The render times exclude making the stand-in recordings, which were already cached. The timing column compares planned caption times with what a separate speech recogniser heard, for the words it matched (about 94% to 99% of each script; the rest are mostly spelling or number-format differences). Files are 3.5 to 3.7 MB, and all six passed the output checks.

### Phase 0 exit gate: not passed yet

| Requirement | State |
|---|---|
| One process, one comparison, one concept, 60 to 90 seconds | Done with stand-ins |
| Feasible minimal animation vocabulary | Eight patterns working |
| Narration timing and captions | Pass on the stand-in voice; repeat with ElevenLabs |
| One scene-specific revision for each | Done |
| Latency and resource usage | Rendering measured; Gemini and ElevenLabs not measured |
| Scripts from Gemini | Waiting for a key |
| Both Indian English ElevenLabs voices | Waiting for a key, then a listening test |
| Useful to real viewers | Needs people to watch them |

The Reels safe areas in `src/video/theme.ts` are estimates. Check them on real phones.
