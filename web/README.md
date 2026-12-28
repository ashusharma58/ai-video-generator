# NamasteVideo.ai: the app

Next.js app for PRD phase 1, from sign-in to a finished video you can watch, change and download.

## Run it on your computer

Needs Node 22+, [ffmpeg](https://ffmpeg.org/download.html), and Python 3.10 to 3.13 for the stand-in voice. From the repository root:

```sh
npm install
cp web/.env.example web/.env.local     # then fill in BETTER_AUTH_SECRET: openssl rand -base64 32
cd web
npm run db                             # leave running; the first run downloads MongoDB
npm run access -- add you@example.com "Your Name"   # in a second terminal; prints a one-time password link
npm run dev                            # http://localhost:3000
npm run voice                          # once: installs the stand-in voice, about 1 GB
npm run worker                         # in a third terminal: makes the videos
```

`npm run access` is also how access is managed: `list`, `link <email>` for a forgotten password, and `remove <email>`. There is no public sign-up.

## What is real and what is a stand-in

| Part | State |
|---|---|
| Accounts, private workspaces, projects, autosave, versions, approval | Real |
| Scene previews | Real: drawn by the same code that renders the video |
| Scene and total lengths, and preview timing | Estimated from the words, within 3 seconds of the three Phase 0 videos |
| Storyboards, topic suggestions and requested changes without `GEMINI_API_KEY` | Stand-in, labelled on screen. Three sample topics return the Phase 0 samples. Anything else returns text that says it is a placeholder |
| The same with `GEMINI_API_KEY` | Written and tested with mocked replies, never run against the live service |
| Making videos, progress, cancelling, retries, preview, download, changes from the video | Real |
| Narration without the ElevenLabs settings | Stand-in: an open-source voice, labelled in the app and in the video itself |
| Narration with them | Written and tested with mocked replies, never run against the live service |
| Narrator samples | Real recordings of whichever voice is set up, made by the worker when it starts. Stand-in voices are labelled |
| Follow-up requests, questions back from the writer, warnings about notes, suggested scripts of the right length | Need `GEMINI_API_KEY`. Tested with mocked replies only |
| Finished files | A folder on this computer, or Cloudflare R2 once its settings are filled in. The R2 code was tested against a local S3 server, not against R2 |
| Instagram, scheduling | Not built |

## How it fits together

- `lib/projects.ts` and `lib/storyboards.ts`: every read and write, each limited to the signed-in owner.
- `lib/http.ts`: session check, same-site check, input validation and error replies for every endpoint.
- `lib/writer/`: the Gemini writer and the stand-in, behind one interface.
- `lib/story/narration.ts`: when narration is edited, keeps each movement tied to words that are still spoken, and reports the ones that lost theirs.
- `lib/story/talk.ts`: the conversation about a storyboard, read from its versions. The writer gets the last eight exchanges, so "a bit more" makes sense to it.
- `lib/story/words.ts`: fixes to one word's caption or pronunciation, without the writer. A caption that would show a different word needs an explicit choice.
- `lib/events.ts`: notes what happened (PRD section 12) in the `events` collection. Ids and short codes only, never a creator's words. They stay when a project is deleted.
- `lib/client/autosave.ts` and `components/workspace/Workspace.tsx`: saving, retrying, conflicts between tabs, and unsaved text kept on the device.

A storyboard version is `planning`, `review-ready`, `approved`, `superseded` or `failed`. Approval pins one version; later edits happen on a copy. `approvedVersionId` on the project is what video generation should read. Writing runs after the response through Next's `after()`, and `runJob(versionId)` can be repeated safely.

### Making a video

Approving a storyboard queues a job in the same transaction (`lib/videos.ts`). The worker (`worker/`) claims it, makes the video with the code in `../phase0-video-pipeline`, checks it, stores it, and only then offers it. Closing the browser, restarting the app or stopping the worker loses nothing.

- **One at a time:** a unique index allows one active job per project, so double clicks cannot start two.
- **Claims:** a worker holds a job for 60 seconds and renews that every 10. If it dies, another worker takes over, at most three attempts in all. A worker that lost its claim cannot change anything.
- **Reuse:** each recording and scene clip is stored as soon as it is finished, named by its content. Retries and revisions only make what changed.
- **Failures:** `worker/problems.ts` decides what the creator reads and whether trying again could help. Busy services are retried after a pause. Refused keys and videos outside 60 to 90 seconds are not.
- **Changes from the video:** pictures and caption spelling go straight to a new video. Anything that changes what is said comes back as a storyboard to approve. **Change the narrator** keeps the approved words, so it goes straight to a new video. Earlier videos stay.
- **Length:** a recording that misses 60 to 90 seconds by a little is fixed by the pauses between scenes. The speech is never sped up. Beyond that, the script has to change and be approved again.
- **Narrator samples:** `worker/samples.ts` records one line per narrator, again only when the voice settings or the line change. If a voice is refused, restart the worker after fixing its settings.
- **Files:** `lib/storage.ts` has the folder and the R2 versions. The app checks the owner on every request. With R2 it then hands out a link that lasts an hour.

The worker needs ffmpeg, Chrome and minutes of processor time, so it cannot run inside Vercel's web functions. The PRD's plan is Inngest starting it in Vercel Sandbox. That connection is not built, because it needs those accounts. The job rules above stay the same whichever machine runs the worker.

MongoDB has to be a replica set, because changes that touch several records use transactions. Atlas always is one.

## Tests

```sh
npm test                       # rules, autosave, ownership, versions, writers
npm run build && npm run e2e   # the whole flow in a browser; needs: npx playwright install chromium
                               # also makes two real videos if the stand-in voice is installed, about 6 minutes
```

Where MongoDB cannot be downloaded, point `MONGOMS_SYSTEM_BINARY` at an installed `mongod`.

## To put it online

Needs:

- a MongoDB Atlas database
- a Vercel project with `web` as its root directory
- a private Cloudflare R2 bucket and an access key limited to it
- an ElevenLabs plan that allows commercial use, and two Indian English voices chosen by listening
- a place for the worker to run: Vercel Sandbox started by Inngest, or any small server that runs `npm run worker`

Give the app and the worker the same settings from `.env.example`. Set `BETTER_AUTH_URL` to the real address. Run `npm run access` from your computer with the hosted `MONGODB_URI`. Check that Remotion's licence covers your team size.
