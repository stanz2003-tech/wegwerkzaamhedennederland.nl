# infra/ — workflows and the R2 uploader

Everything that runs *around* the code: GitHub Actions workflows (`.github/workflows/`),
the dependency-free uploader to Cloudflare R2, and this note. Owner-facing instructions in
Dutch live in the root `README.md` and `docs/handleiding.md`.

## Workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `Data` (`data.yml`) | dispatched by the `Wekker` about every 10 min; cron `7,37 * * * *` (twice an hour) as fallback; or **Run workflow** with the `force` checkbox | `npm ci` (pipeline workspace only) → `node pipeline/bin/run.js --out pipeline/out --cache pipeline/cache --geocode-max 400` (the cap is a ceiling, not a cost: the committed geocode cache holds 12,000+ cells, so a run does 0–40 new PDOK lookups at 80 ms each — a few seconds; 400 would be 32 s) → on exit 0 `node infra/upload-r2.mjs` uploads only changed files to R2, deferring the entity files on runs in which the planning feed was unchanged (see the uploader section) → commit `pipeline/cache/{geocode,bruggen-seen,etags}.json` back when changed (`[skip ci]`) → keepalive (see below) → step summary → job `volgende` dispatches the `Wekker` (also when the data job failed). Exit 2 (validation floor) or 1 fails the job **without uploading**; the last good data stays online. `pipeline/cache/last/` (parsed planning feed) is kept between runs with `actions/cache`, keyed on the NDW ETag. |
| `Wekker` (`wekker.yml`) | dispatched by every `Data` run | waits 8 min on the environment `wekker` (wait timer, no runner, no billable time) → `node infra/wekker/check.mjs` checks that the site answers and that `meta.json` (fetched past the CDN) is younger than 30 min, and only then pings `HEALTHCHECK_URL` → dispatches the next `Data` run. See "The wekker" below. |
| `Deploy` (`deploy.yml`) | push to `main` touching `web/**`, `pipeline/static/**`, `package*.json`; daily at 04:41 UTC (place and bridge pages without roadworks get noindex, and that follows the data: `web/scripts/lib/activity.mjs` reads `DATA_BASE`); or manual | Checks settings, `npm ci`, `npm run build -w @wegwerk/web` with `VITE_DATA_BASE=${{ vars.DATA_BASE }}`, creates the Pages project through the Cloudflare API if it does not exist yet, then `cloudflare/wrangler-action@v4` → `wrangler pages deploy web/dist --project-name=<CF_PAGES_PROJECT> --branch=main`. |
| `CI` (`ci.yml`) | every push and pull request (docs and cache commits ignored) | `npm test -w @wegwerk/pipeline`, `node --test "infra/test/**/*.test.mjs"`, `npm run typecheck -w @wegwerk/web`, fixture-data build, `web/dist` artifact (3 days). |

Concurrency groups prevent overlapping data runs (`cancel-in-progress: false`) and stale
deploys (`cancel-in-progress: true`).

### `defaults.run.shell: bash` in data.yml is load-bearing

GitHub's implicit shell is `bash -e {0}`; naming `bash` explicitly gets
`bash --noprofile --norc -eo pipefail {0}` (docs.github.com, workflow syntax). Two steps pipe
into `tee` so their output can go into the job summary, and without `pipefail` the step's exit
code is `tee`'s — always 0. A failing `upload-r2.mjs` would then have produced a green run
*and*, back then, a healthchecks.io ping while nothing was published. (The heartbeat has since
moved to the wekker's end-to-end check, see "The wekker" below.) Verified locally: the same script
piped into `tee` exits 0 under `bash -e` and 1 under `bash -eo pipefail`. The pipeline step is
unaffected because it reads `${PIPESTATUS[0]}` itself.

### The parsed-feed cache (`actions/cache`, `pipeline/cache/last/`)

`pipeline/cache/last/planning.ndjson` is the parsed planning feed — 52 MB after a real run.
The cache key is `pipeline-last-<hash of pipeline/cache/etags.json>`, and two rules keep it
honest:

- **Exact key only, no `restore-keys`.** A prefix match could restore a parse belonging to an
  older ETag while the committed `etags.json` claims it is current; NDW's `304 Not Modified`
  would then make the pipeline republish stale roadworks. A miss just means a full download
  and parse (measured 9,7 s), which is always correct.
- **The save key is recomputed after the run** (step `Cache key for this parse`) and compared
  with `steps.restore.outputs.cache-matched-key`. The pipeline rewrites `etags.json`, so using
  the restore step's `cache-hit` would have skipped saving exactly the parses that were new.

Action versions verified 2026-09-09 via the GitHub API (tags endpoint):
`actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`, `actions/upload-artifact@v7`,
`cloudflare/wrangler-action@v4` (installs Wrangler 4). Dependabot (`.github/dependabot.yml`)
opens one grouped PR per month for actions and for npm minor/patch updates; ignoring them is fine.

### The wekker

GitHub runs `schedule:` on a best-effort basis. On this repository a `1-59/5` cron (288 runs a
day) produced 19 runs between 13 and 16 September 2026, with gaps up to 5 h 53 min. The cadence
therefore comes from a chain: every `Data` run ends by dispatching `wekker.yml`, which waits on
an environment wait timer and dispatches the next `Data` run.

- **No personal token.** Both dispatches use the job's `GITHUB_TOKEN`. Events from that token
  normally start no workflows, but `workflow_dispatch` and `repository_dispatch` "always create
  workflow runs" (docs.github.com, "Triggering a workflow", checked 2026-09-23).
- **No runner while waiting.** The wait is the environment's *wait timer* (1–43,200 minutes;
  "Wait time will not count towards your billable time", docs.github.com, deployments and
  environments reference). It is configured in *Settings > Environments*, not in the file.
- **One chain, never orphaned.** What the wekker does after its wait is decided by
  `infra/wekker/next.mjs` (tested in `infra/wekker/test/next.test.mjs`). When a `Data` run is
  already queued or running, the wekker does not start a second one but sets itself again: that
  run's `volgende` job may already have skipped because this wekker was waiting, and doing nothing
  then left the chain dead for hours on 27 September 2026. The `volgende` job still skips when a
  wekker is waiting, so there is exactly one chain, also when an hourly fallback run fires.
- **No loop without a timer.** If the environment lost its timer, the wekker would fire at once
  and the chain would spin. It stops when it is itself younger than `MIN_OWN_AGE_SECONDS` (360 s)
  — it did not wait — warns, and lets the hourly fallback restart the chain later. (Before
  27 September this compared against the last `Data` run, which a fallback run in the middle of
  the wait made look recent.)
- **The heartbeat lives here.** `infra/wekker/check.mjs` pings healthchecks.io only when the
  site answers and `meta.json`, fetched with a cache-buster, is fresh. The old ping at the end of
  the data job only proved that a job went green.
- Every wekker run creates a GitHub *deployment* for the environment (about 144 a day). That is
  cosmetic; nothing depends on it.

`infra/test/workflows.test.mjs` pins these lines down, so an edit that would let the chain loop or
split fails CI.

### The watchdog (`infra/watchdog/`, Cloudflare Worker)

The chain still dies in ways no step inside GitHub can catch: a dispatch GitHub accepted and then
lost (4 November 2026, during an Actions outage), and a `Data` run that concluded `failure` with
both visible jobs green and its `volgende` job never created (run 42672553932, 9 November 2026).
On both evenings GitHub also dropped the `:07`/`:37` fallback crons, so the data stayed stale
until someone pressed **Run workflow** (9 Nov: stale from 18:17, restarted by hand at 19:30).
The watchdog does that press from outside GitHub: a Worker with a Cron Trigger every 5 minutes.

Each tick (`tick.mjs`) reads `meta.json` past the CDN (`?watchdog=<ms>`, `cache-control:
no-cache`) and the newest runs of `data.yml` and `wekker.yml` via the REST API, then
`decide.mjs` picks one action:

| Action | When |
|---|---|
| `unknown` | a run list could not be read (token, rate limit, network) — never act blind |
| `ok` | `generated` is at most 20 min old (meta.json unreadable: the chain was active within 20 min) |
| `wait` | stale, but a `Data` or `Wekker` run is queued/waiting/running — the chain lives, a failing pipeline is not fixed by another run (exception: only wekkers busy and no `Data` run created for 30 min means the chain spins without data → go on); or a run finished < 2 min ago (its successor may not be listed yet); or a restart from outside the chain (`workflow_dispatch` by anyone but `github-actions[bot]`: this watchdog or a manual run) happened < 20 min ago |
| `dispatch` | otherwise: first `POST .../actions/runs/{id}/cancel` for every stuck run (see below), then `POST /repos/stanz2003-tech/wegwerkzaamhedennederland.nl/actions/workflows/data.yml/dispatches` with `{"ref":"main"}` |

- **One chain.** The `wait` rules mirror the chain's own: whoever is busy sets the next link
  (`infra/wekker/next.mjs`, the `volgende` job). Even an unneeded restart cannot split the chain —
  `volgende` adds no wekker while one waits, and a wekker that finds a busy `Data` run sets itself
  again — which is why the fallback cron is safe; the watchdog's dispatch is the same kind of run.
  `test/one-chain.test.mjs` walks that case through `next.mjs` itself.
- **Stuck runs.** A run still unfinished 60 min after it was created is stuck, not alive (a healthy
  wekker takes ~13 min, a `Data` run ~2–20; on 4 Nov the slowest took 30). It does not count as
  busy, and it is cancelled right before the restart: a stuck wekker would make the new run's
  `volgende` defer to it, and a stuck `Data` run would hold the new one as *pending* in the
  `data` concurrency group, so the restart alone would not bring the chain back. A 409 (it
  finished meanwhile) counts as done.
- **A chain that spins.** On 25–26 November 2026 a dispatched `Data` run stayed `queued` for 25
  hours without a job. Every wekker read it as busy and set itself again, so a wekker was always
  waiting and the watchdog kept saying "de keten leeft" while data came only from the rare
  scheduled runs. Two fixes: the wekker ignores unfinished `Data` runs older than 45 min
  (`STALE_RUN_MINUTES` in `infra/wekker/next.mjs`), and the watchdog no longer counts busy
  wekkers as a living chain when no `Data` run was created for 30 min (`DATA_SILENT_MINUTES`).
  A failing pipeline still starts a `Data` run every ~11 min, so it stays `wait`. Note that
  **Cancel workflow** did not remove that ghost run (it stayed `queued` after a manual cancel).
- **The rate limit needs no storage.** The watchdog's own dispatches show up in the run list as
  `workflow_dispatch` runs by the token's owner, so "at most one restart per 20 min" is read
  from GitHub — it survives redeploys and also holds back after a manual **Run workflow**. The one
  exception: a dispatch GitHub accepts (204) but never turns into a run (4 Nov) leaves no trace,
  so the next tick, 5 min later, tries again. A run that never exists costs nothing; runs that
  show up late are capped by the `data` concurrency group (a newer pending run cancels an older
  pending one), so at most one runs and one waits.
- **Missing R2 secrets.** Then `preflight` skips the run and no `volgende` follows, so the
  watchdog restarts `Data` every 20 min, each run skipped in seconds. Harmless; the missing
  secrets are the thing to fix.
- **Thresholds.** Stale after 20 min (a healthy cycle is ~10), tick 5 min, a run ~2–4 min:
  20 + 5 + 4 ≤ the site's own 30-minute "gegevens niet actueel" mark (`STALE_AFTER_MINUTES` in
  `web/src/ui/topbar.ts`), so a dead chain is restarted before any page warns. A test reads that
  constant, so changing either side fails CI. The watchdog judges `generated`, not the NDW
  `publicationTime` the site also shows: a new run cannot make NDW publish.
- **Logs.** One JSON line per tick (`action`, `reason`, `ageMinutes`, `busy`, `stuck`,
  `lastRestartMinutes`, `cancelled`, `dispatch`, `errors`) in Workers Logs (`[observability]`): dashboard >
  Workers & Pages > `wegwerk-watchdog` > Logs, or `npx wrangler@4 tail` in `infra/watchdog/`.
  `console.warn` for a dispatch, `console.error` when something failed.
- **No public URL** (`workers_dev = false`, `preview_urls = false`, no `fetch` handler): a public
  URL would let anyone spend GitHub API calls on the owner's token.
- **Secrets** (Worker secrets, never in the repo): `GITHUB_TOKEN`, a fine-grained PAT for this
  repository only with *Actions: Read and write* (plus the automatic *Metadata: Read*);
  `HEALTHCHECK_URL` (optional), a separate healthchecks.io check for the watchdog itself — pinged
  every tick it could read GitHub and, when needed, dispatch; `/fail` when the token is missing,
  refused or expired. That is how an expiring token shows up before it matters. Repository, branch
  and meta.json URL are defaults in `tick.mjs` (overridable with vars `GITHUB_REPO`, `GITHUB_REF`,
  `DATA_META_URL`).
- **Cost.** Workers Free: 1 of 5 Cron Triggers, 288 invocations a day, 3–5 subrequests (at most
  20 with stuck runs to cancel) and a few ms CPU each (the 10 ms limit counts CPU, not waiting on the network). GitHub API: 2–3 calls a
  tick, ~36 an hour of the token's 5,000.

Owner steps (create the token, deploy, set the secrets) are in Dutch in `docs/handleiding.md`
§7.4; the commands, from `infra/watchdog/`:

```sh
npx wrangler@4 login                        # once, opens the browser
npx wrangler@4 deploy
npx wrangler@4 secret put GITHUB_TOKEN      # paste the PAT
npx wrangler@4 secret put HEALTHCHECK_URL   # optional
npx wrangler@4 tail                         # watch the next ticks live
```

Check without deploying anything:

```sh
node infra/watchdog/dry-run.mjs              # the decision against the live site and GitHub, now
node infra/watchdog/dry-run.mjs --now +90m   # ...if nothing at all happened for 90 minutes
node --test "infra/watchdog/test/**/*.test.mjs"
```

The dry run never dispatches or pings and needs no token (public repository; set `GITHUB_TOKEN`
to use one). Measured 2026-11-09 19:58 UTC: now → `ok` (data 9 min old, wekker waiting);
`+30m` → `wait` (stale, chain alive); `+90m` → `dispatch`. The tests include replays of the real
run history of both incidents (`test/fixtures/`): 9 Nov → restart at 18:40 instead of 19:30 by
hand; 4 Nov → restarts at 10:25 and 16:20 (real recovery 15:42 and 19:08), and `wait`, not
`dispatch`, while the slow outage runs of 15:45–16:17 were still busy; and no dispatch at any tick
while the chain ran, even with the data assumed hours old throughout. One real tick was also run
in the local Workers runtime (`wrangler dev --test-scheduled`, Wrangler 4.159.0) with a fake
token: it read the live `meta.json`, got 401 from GitHub, logged `unknown` with the token hint and
dispatched nothing; `wrangler deploy --dry-run` bundles it to 12 KiB.

### Wie sluit ons in (`infra/embeds/`, Cloudflare Worker)

Since 2026-12-21 every site may show a Wegwerk page inside its own page (`frame-ancestors *` in
`web/public/_headers`; Stan: companies and gemeenten may put it on their intranet, as Interval BV
did on its SharePoint on 18 Dec, and the list of who does is a list of companies to approach).

- **In a frame the page shows no ads and loads no consent dialog** (`web/src/ui/frame.ts`, asked by
  `pageShowsAds()` in `web/src/ui/ads.ts`). Ads in someone else's frame earn nothing and AdSense
  counts them as page views of a site that is not in the account. Exception: Google's own AdSense
  preview (`www.google.com` or `adsense.google.com` both around the frame and as the open page)
  keeps the ads. Not every `*.google.com`: on Google Sites anyone can frame any page.
- **One slim line above the top bar** invites the company to mail info@ for a version for its own
  area (`web/src/ui/embed-bar.ts`). On the map its height comes off the stage (`--embed-bar-h`).
- **The counter:** the framed page posts `{ host, page }` to `/api/ingesloten` on the www host
  (`navigator.sendBeacon`, the page never waits). `host` is the outermost site around the frame
  (`location.ancestorOrigins`, else the referrer), or `onbekend` when the browser does not say
  (Firefox after a click inside the frame). The Worker `wegwerk-ingesloten` keeps one row per UTC
  day, host and page with a count and the first and last time that day, in D1 database
  `wegwerk-ingesloten` (`schema.sql`). No IP address, cookie or reader detail. It accepts only
  bodies under 512 bytes from our own site (`Origin`) with a page shaped like ours; the Origin
  header can be faked outside a browser, so treat a host with a handful of counts as a hint, not
  proof. If the table ever fills with junk: a Cloudflare rate-limiting rule on `/api/ingesloten`.

Reading the list (laptop, logged in with wrangler), or in the dashboard: Storage & databases → D1 →
wegwerk-ingesloten → Console:

```bash
cd infra/embeds
npx wrangler@4 d1 execute wegwerk-ingesloten --remote --command \
  "SELECT host, SUM(hits) AS views, MIN(day) AS first, MAX(day) AS last FROM embeds GROUP BY host ORDER BY views DESC"
```

A SharePoint or Teams address carries the company's name (`intervalbv.sharepoint.com`).

Setup (done 2026-12-21; again only for a new account): `npx wrangler@4 d1 create wegwerk-ingesloten`,
put the id in `wrangler.toml`, `npx wrangler@4 d1 execute wegwerk-ingesloten --remote --file=schema.sql`,
`npx wrangler@4 deploy`. **A merge does not deploy this Worker**; a change in `infra/embeds/` is live
only after `npx wrangler@4 deploy` in that folder (Cloudflare login on Stan's laptop). Without the
Worker the pings get a 404 and nothing else breaks.

### Keepalive

GitHub disables scheduled workflows in public repositories after 60 days without repository
activity. Two mechanisms keep this one alive: the cache commits (whenever the NDW ETag or the
geocode cache changes, i.e. many times a day) and a `PUT /repos/{owner}/{repo}/actions/workflows/data.yml/enable`
call with the job's `GITHUB_TOKEN` (`permissions: actions: write`). The marketplace action
`gautamkrishnar/keepalive-workflow` was **not** used: on 2026-09-08 its repository returned
"Repository access blocked" (reason `tos`) from the GitHub API, and on 2026-09-09
`GET /repos/gautamkrishnar/keepalive-workflow` still answered HTTP 403 while the same
unauthenticated calls to `actions/*` succeeded — so a workflow referencing it would fail to
start. The API call is exactly what that action did in `use_api` mode.

The cache commits alone are not a guaranteed keepalive: pushes made with `GITHUB_TOKEN` do not
create workflow runs (docs.github.com, "Triggering a workflow": "events triggered by the
`GITHUB_TOKEN` will not create a new workflow run"), but they *are* repository activity, which
is what the 60-day rule looks at. The `enable` call — made on every run since the 03:xx UTC gate turned out never to fire — is the belt to that braces.

### Why the cache commit cannot loop

Three independent reasons, any one of which would be enough:

1. The push uses the job's `GITHUB_TOKEN`, and GitHub does not start workflow runs for events
   triggered by that token ("this prevents you from accidentally creating recursive workflow
   runs").
2. The commit message ends with `[skip ci]`, which GitHub honours for `push` and
   `pull_request` events (docs.github.com, "Skipping workflow runs").
3. `ci.yml` lists `pipeline/cache/**` under `paths-ignore`, and `deploy.yml` only triggers on
   `web/**`, `pipeline/static/**` and `package*.json` — the cache files match neither.

The step is `continue-on-error: true` and retries the push three times with a rebase in
between, so a lost race with another run never fails a publish that already succeeded.

## Secrets and variables

Repository **Settings > Secrets and variables > Actions**. Names are exact.

| Name | Kind | Used by | Value |
|---|---|---|---|
| `R2_ACCOUNT_ID` | secret | Data | Cloudflare account ID (R2 object storage > Account details) |
| `R2_ACCESS_KEY_ID` | secret | Data | R2 API token, permission *Object Read & Write*, scoped to the one bucket |
| `R2_SECRET_ACCESS_KEY` | secret | Data | shown once when the R2 token is created |
| `R2_BUCKET` | secret | Data | bucket name, e.g. `wegwerk-data` |
| `HEALTHCHECK_URL` | secret | Data | `https://hc-ping.com/<uuid>`; empty = no ping |
| `CLOUDFLARE_ACCOUNT_ID` | secret | Deploy | same account ID |
| `CLOUDFLARE_API_TOKEN` | secret | Deploy | user API token, *Account > Cloudflare Pages > Edit* |
| `DATA_BASE` | **variable** | Deploy | `https://data.<domein>/v1/` (https, trailing slash) |
| `CF_PAGES_PROJECT` | **variable** | Deploy | Pages project name, e.g. `wegwerk` |

Optional secrets: `R2_PREFIX` (default `v1`; if the data path ever changes, also change
`DATA_BASE`) and `R2_JURISDICTION` (only for a bucket created with *Specify jurisdiction*,
e.g. `eu`; the S3 endpoint then becomes `<ACCOUNT_ID>.eu.r2.cloudflarestorage.com`).

Until the four `R2_*` secrets exist, the Data workflow's `preflight` job ends the run as
*skipped* with a notice instead of failing, so publishing the repository first does not
produce a failure e-mail every 5 minutes.

## Rotating the R2 token

1. Cloudflare dashboard > **R2 object storage** > Account details > **API tokens** > Manage >
   Create: *Object Read & Write*, bucket = the data bucket, no TTL. Copy Access Key ID and Secret.
2. GitHub > Settings > Secrets and variables > Actions > edit `R2_ACCESS_KEY_ID` and
   `R2_SECRET_ACCESS_KEY`.
3. Actions > Data > **Run workflow**. Green = done. Then delete the old token in Cloudflare.

Same idea for `CLOUDFLARE_API_TOKEN` (My Profile > API Tokens), followed by a manual Deploy run.

## The uploader (`infra/upload-r2.mjs`)

Node 24, no dependencies: AWS Signature V4 with `node:crypto` (`infra/lib/sigv4.mjs`,
verified against the official AWS test-suite vectors in `infra/test/sigv4.test.mjs`) and
global `fetch` against `https://<ACCOUNT_ID>.r2.cloudflarestorage.com/<BUCKET>/<key>`
(region `auto`, service `s3`, payload hash signed — never `UNSIGNED-PAYLOAD`).

Behaviour:

- Reads `<out>/manifest.json` (`path → sha1`) and compares it with the **previous** manifest.
  Per `docs/build-contracts.md` the manifest lists every *other* output file but not itself, so
  its own bytes are read separately — otherwise the final upload would have nothing to send.
  Default `--prev auto`: the copy in R2 (`v1/manifest.json`) wins because it is uploaded last
  and therefore only describes complete publishes; if R2 is unreachable the local
  `<cache>/last/manifest.json` is used; if that is missing too, everything is uploaded
  (uploads are idempotent, so this is always safe). `--dry-run` never touches the network.
- Uploads changed files with concurrency 6, three attempts each with exponential backoff
  (retries on network errors, 429 and 5xx; not on other 4xx), then `manifest.json` **last**,
  then writes `<cache>/last/manifest.json`. Any failed upload → exit 1 and the manifest is
  not updated, so the next run retries exactly those files.
- Headers per file: `Content-Type` `application/geo+json` for `.geojson`, `application/json`
  for `.json`; `Cache-Control` `public, max-age=60` for `meta.json`, `live.geojson` and
  `manifest.json`, `public, max-age=120` for `bruggen.json`, `public, max-age=300` for the
  rest (contract in `docs/build-contracts.md`). R2's S3 API stores both headers as system
  metadata and returns them on GET (developers.cloudflare.com/r2/api/s3/api/, checked
  2026-09-08). Cloudflare's edge compresses responses on the fly for both `application/json`
  and `application/geo+json` (they are in the compressible list at
  developers.cloudflare.com/speed/optimization/content/compression/, checked 2026-09-08), so
  files are stored uncompressed and the CDN serves gzip/brotli/zstd per browser.
- **Deferred entity files.** `roads/*.json` and `gemeenten/*.json` (692 files, the per-road
  and per-gemeente pages) are uploaded only on runs in which the planning feed changed. The
  uploader reads `<out>/meta.json` itself: `sources.planning.reused: true` means NDW answered
  304 and the pipeline replayed the previous parse, so every change in those files comes from
  the actueel feed — queues, accidents, open bridges and what the traffic centre shut, which the
  pages take from `live.geojson` since January 2027. On such a run a changed entity file is
  *deferred*: not uploaded, and the uploaded `manifest.json` keeps the hash of the version R2
  still holds, so the manifest always describes what is really in R2 and the next run with a
  changed planning feed uploads exactly the files R2 is missing. A file R2 does not have at all is never deferred (a new gemeente/road page never
  points at a 404). Default on; `--no-entities-when-planning-changed` uploads them every run,
  `--skip-prefix a/,b/` defers other prefixes unconditionally, `--dry-run` shows
  `deferred=<n>`. A missing `meta.json` or a missing flag never defers.
- Files present in R2 but absent from the new manifest are reported ("orphaned") and left in
  place; the file set is stable, and deleting is never needed for correctness.
- Exit codes: `0` ok · `1` upload failure · `2` usage/config error (missing `--out`, missing
  env, malformed manifest, listed file missing).

Run locally:

```sh
# preview only, no credentials needed (uses pipeline/cache/last/manifest.json if present)
node infra/upload-r2.mjs --dry-run --out pipeline/out --cache pipeline/cache

# real upload (bash; on PowerShell use $env:R2_ACCOUNT_ID = "..." etc.)
R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=wegwerk-data \
  node infra/upload-r2.mjs --out pipeline/out --cache pipeline/cache

node --test "infra/test/**/*.test.mjs"   # 50 tests, ~3 s
# (Node 24 wants a glob here; a bare directory argument is not expanded.)
```

`infra/test/` holds four suites: `sigv4.test.mjs` (the official AWS test-suite vectors),
`plan.test.mjs` (manifest validation, headers per file class, the changed/unchanged/removed
diff, deferral with the merged manifest), `r2-client.test.mjs` (signed requests, error
mapping, retry/backoff against a fake `fetch`) and `upload-r2.test.mjs` (the whole `run()`
against a fake `fetch`: manifest.json uploaded last, unchanged files skipped, headers per
class, a failure leaving manifest.json untouched, a retried 503, bounded concurrency, the
fallback to the local manifest, every usage/config error, and the deferral: applied when
`meta.json` says `reused: true`, not when it says `false`/lacks the flag/is missing, the
deferred files keeping their R2 hash in the uploaded manifest, the next planning-changed run
uploading exactly those, `--no-entities-when-planning-changed`, `--skip-prefix` never
deferring a file R2 lacks, and `--dry-run` naming the deferred count). `run()` is exported for
those tests; the CLI only starts under `import.meta.main`.

### R2 Class A operations — measured (2026-09-13, contract v3, 743 files, 45 MB)

R2's free tier is 1,000,000 Class A operations (PUTs) per month, then $4.50 per million; the
pipeline runs 8,640 times a month. What changes between runs, measured on real feeds with the
`churn.mjs` comparison of two manifests (entity files compared on content, `generated` masked):

| Interval | Planning feed | Core files changed (of 51) | Entity files changed (of 692) |
|---|---|---|---|
| 14:51 → 14:55 (5 min) | unchanged (304) | ~46 | **68** (24 roads, 44 gemeenten) |
| 14:55 → 15:03 (8 min) | changed once | 51 | **143** |
| 15:03 → 15:15 (12 min) | changed once | 50 | **127** |

Core files = `meta.json`, the three collections, `bruggen.json`, 14 index files, 32 detail
shards, plus `manifest.json`: ~50 PUTs on every run → **≈ 430,000/month**, unavoidable with
the current file layout. Entity files: deferred to the ~2,880 planning-changed runs a month at
≈ 135 each → **≈ 390,000/month**. Expected total **≈ 820,000 Class A operations per month
(82 % of the free tier)** — check it on *R2 > Overview* after the first full month; Sunday
afternoon churn was measured, weekdays may be higher. If it runs too close: `--skip-prefix
roads/,gemeenten/` on more runs (e.g. only upload entities on the :01/:31 runs) or a slower
cron at night are the cheap levers.

Two things this estimate depends on, both in the code: (1) entity files must have
deterministic bytes — `generated` is the latest item update, not the run time
(`entityGenerated()` in `pipeline/src/output.js`); with the run time in every file 742 of 743
files changed every run, ≈ 6.4 million/month, and that is what a GitHub Actions run would have
done because `pipeline/out` is a fresh directory there; (2) the deferral above — without it
the entity files alone would cost ≈ 8,640 × 70 ≈ 605,000/month and the total would sit right
at the free-tier ceiling.

Older measurement (2026-09-09, contract v2, 52 files): 50 of 51 files changed per run,
≈ 440,000/month.

| Situation | Result |
|---|---|
| First publish (no previous manifest) | every file + `manifest.json`, `manifest.json` last |
| Previous manifest identical | **0 PUTs**, `upload ok uploaded=0 skipped=742 deferred=0` |
| Planning unchanged, everything else moved on (dry run against run A's manifest) | `to-upload=54 unchanged=0 deferred=689 removed=2` |
| Missing `R2_*` variables, no `--dry-run` | exit **2**, `Missing environment variable(s): …` |

Headers per class: `application/geo+json` + `max-age=60` (`live.geojson`),
`application/geo+json` + `max-age=300` (`werk-*`), `application/json` + `max-age=60`
(`meta.json`, `manifest.json`), `application/json` + `max-age=120` (`bruggen.json`),
`application/json` + `max-age=300` (`index/**`, `detail/**`, `roads/**`, `gemeenten/**`).

## Testing a workflow by hand

GitHub > **Actions** > pick the workflow in the left sidebar > **Run workflow** > branch
`main` (for Data: tick *force* to ignore the ETag cache) > **Run workflow**. The run's
*Summary* page shows the pipeline and upload summary lines. To try the Deploy workflow
without pushing code, run it manually the same way.

## Cloudflare-side settings the workflows assume

- R2 bucket with a **custom domain** `data.<domein>` (the `r2.dev` URL is rate-limited),
  a **CORS policy** allowing `GET` from the site origin (the site and the data live on
  different hostnames), and a **Cache Rule** for that hostname: *Eligible for cache*,
  Edge TTL *Use cache-control header if present, bypass cache if not*, Browser TTL
  *Respect origin*. Cloudflare does not cache JSON by default. Also set the zone-wide
  **Browser Cache TTL** (Caching → Configuration) to *Respect Existing Headers*; its default
  of 4 hours overrides the per-file `Cache-Control` and makes browsers hold stale data.
- A Pages project (created automatically by the Deploy workflow if missing) with custom
  domain(s) `www.<domein>` and the apex. Its browser caching comes from `web/public/_headers`
  (copied into `web/dist` by Vite): `/assets/*` and `/fonts/*` get
  `public, max-age=31536000, immutable`, everything else keeps the Pages default
  `public, max-age=0, must-revalidate`. This too needs the zone's *Respect Existing Headers*.

Details with click paths: `docs/handleiding.md`.

## The daily status push (`infra/daily-report.mjs`)

A Claude cloud routine ("Wegwerk dagrapport", daily at 19:00 Amsterdam time) checks out this
repo, runs `node infra/daily-report.mjs` and sends Stan a short Dutch push notification made
from the JSON it prints. Nothing here runs in GitHub Actions.

Every comparison uses Amsterdam **calendar days** and **Monday–Sunday weeks** (ISO week
numbers), never "the last 24 hours" or "the last 7 days": today so far against the same
weekday last week up to the same time, yesterday (whole day) against the same weekday a week
earlier, this week so far against last week up to the same moment, and last week against the
week before. `changePct` is a whole percentage, or `null` when the earlier period is zero.

Sections, each fetched on its own:

- **visitors**: Cloudflare Web Analytics, Dutch visits only; China is reported separately
  because of the bot traffic that the WAF rule challenges since 2026-10-25.
- **adsense**: estimated earnings (EUR) per calendar day (`infra/lib/adsense.mjs`). AdSense
  has no hourly numbers, so "this week" runs up to yesterday and is `null` on Mondays.
- **search**: Search Console (2–3 days behind), the newest complete Monday–Sunday week against
  the week before, plus the current week so far.

A section that fails carries `{ "error": "…" }` instead; the exit code is 1 only when all fail.

Stan's other sites in the same Cloudflare account follow under `otherSites` (now
`stroomprijzenperuur.nl`; the list is `OTHER_SITES` in the script), each with its own
**visitors** and **search** section. They are fetched after Wegwerk's, so the Wegwerk part of the
JSON is unchanged. For their search section the same service account must also be a user of that
Search Console property; until then that section carries an error.

The secrets live in the routine's cloud environment, never in the repo:

- `CF_API_TOKEN`: a Cloudflare API token with *Account → Account Analytics → Read*.
- `GSC_SA_JSON`: the JSON key of a Google service account. The account is added in Search
  Console (*Instellingen → Gebruikers en rechten*) as a user with *Beperkt* access.
- `ADSENSE_OAUTH`: `{"client_id","client_secret","refresh_token"}` on one line. The AdSense
  API does not accept service accounts, so this is a sign-in of the AdSense owner. One-time
  setup in Google Cloud project `wegwerk-rapport`: enable the *AdSense Management API*, set the
  OAuth consent screen to *In production* (in *Testing* the refresh token dies after 7 days),
  create an OAuth client of type *Desktop app* and download its JSON, then run
  `node infra/adsense-auth.mjs <that file>` on your own computer and paste the printed line.

The environment must allow outbound traffic to `api.cloudflare.com`, `oauth2.googleapis.com`,
`www.googleapis.com` and `adsense.googleapis.com`. Tests:
`node --test "infra/test/daily-report.test.mjs" "infra/test/adsense.test.mjs"`.
