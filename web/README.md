# NamasteVideo.ai: the app

Next.js app for PRD phase 1, so far from sign-in to an approved storyboard.

## Run it on your computer

From the repository root:

```sh
npm install
cp web/.env.example web/.env.local     # then fill in BETTER_AUTH_SECRET: openssl rand -base64 32
cd web
npm run db                             # leave running; the first run downloads MongoDB
npm run access -- add you@example.com "Your Name"   # in a second terminal; prints a one-time password link
npm run dev                            # http://localhost:3000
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
| Voice samples, making videos, preview, download, Instagram | Not built |

## How it fits together

- `lib/projects.ts` and `lib/storyboards.ts`: every read and write, each limited to the signed-in owner.
- `lib/http.ts`: session check, same-site check, input validation and error replies for every endpoint.
- `lib/writer/`: the Gemini writer and the stand-in, behind one interface.
- `lib/story/narration.ts`: when narration is edited, keeps each movement tied to words that are still spoken, and reports the ones that lost theirs.
- `lib/client/autosave.ts` and `components/workspace/Workspace.tsx`: saving, retrying, conflicts between tabs, and unsaved text kept on the device.

A storyboard version is `planning`, `review-ready`, `approved`, `superseded` or `failed`. Approval pins one version; later edits happen on a copy. `approvedVersionId` on the project is what video generation should read. Writing runs after the response through Next's `after()`. Replace that with Inngest when video jobs arrive: `runJob(versionId)` can be repeated safely.

MongoDB has to be a replica set, because changes that touch several records use transactions. Atlas always is one.

## Tests

```sh
npm test                       # rules, autosave, ownership, versions, writers
npm run build && npm run e2e   # the whole flow in a browser; needs: npx playwright install chromium
```

Where MongoDB cannot be downloaded, point `MONGOMS_SYSTEM_BINARY` at an installed `mongod`.

## To put it online

Needs a MongoDB Atlas database and a Vercel project with `web` as its root directory, and the settings in `.env.example`. Set `BETTER_AUTH_URL` to the real address. Run `npm run access` from your computer with the hosted `MONGODB_URI`. Check that Remotion's licence covers your team size.
