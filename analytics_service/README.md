# CDS Private Usage Analytics

Dedicated Worker and D1; independent of chart production, Drive and VTG.
Only `/collect`, `/health` and the restricted `/chart-image` export proxy are public. `/admin` and every `/admin/*` API/asset
require a verified Cloudflare Access JWT with the configured audience, issuer
and exact administrator email. Missing configuration denies access.

## Configuration

- D1 binding `DB`; apply `migrations/0001_events.sql`.
- Secrets: `HMAC_SECRET` (stable random 32+ bytes), `ADMIN_EMAIL`,
  `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN` (team.cloudflareaccess.com),
  `CONNECTION_DATA_KEY` (separate stable random 32-byte AES key, base64 encoded).
- Protect `cds-usage-analytics.kwj1407.workers.dev/admin` with a self-hosted
  Cloudflare Access application and an exact-email Allow policy.
- Leave `/collect` outside Access; `ALLOWED_ORIGINS` limits browser collection.
- After anonymous denial and owner login are verified, enable
  `cds-usage-config.js` with the HTTPS `/collect` endpoint.
- Keep Workers/D1 on their existing plan; no paid plan is required by this code.
  Monitor request and D1 row quotas. CORS is not proof of a human visitor;
  bounded batches and a rate limiter reduce, but do not eliminate, bogus events.

The client keeps an anonymous browser ID in localStorage (seeded from the `_ga`
cookie when one exists, random otherwise, so blocking GA does not stop counting)
and a session ID that renews after 30 idle minutes. Opt-out, GPC and DNT stop
collection; opting out deletes both IDs. Failed sends are retried in memory.
The server drops invalid events individually and shifts event times by the
client's clock offset (`sent_at`).
The server stores keyed browser/session hashes, not the raw IDs or visitor email
addresses. With `COLLECT_CONNECTION_INFO=true`, it additionally captures the
edge-provided `CF-Connecting-IP` and `request.cf.city/country`; it never trusts
client JSON or X-Forwarded-For for these values. City is approximate, not GPS.
The connection metadata is AES-GCM encrypted as one envelope under the separate
key. Only authenticated administrator APIs decrypt it; the public collector
does not return it. The rate limiter uses a separate transient keyed IP hash.
Logs are disabled. Connection details are not sent to GA. No collected visitor
records are committed to Git or saved to chart Drive accounts. Do not regenerate the connection key during ordinary
deployment: existing envelopes require the same key to remain readable.

The dashboard reads the `series_daily` rollup (one row per KST day, browser,
session, chart series, outcome, view mode and device, kept current by the
`events_rollup` trigger), so its D1 reads scale with that table rather than with
raw events; raw events are read only for the lead lists shown on a history page.
The Worker creates the rollup and backfills it on first use. `/admin/api/looks`
returns the rollup rows of the 30 kept days once; the summary, chart table and
people views are all counted from them in the browser (`web/report.js`), so
changing the range, the view or `나 빼고 보기` reads nothing more. History pages and
the browser list are read when opened. Auto refresh runs every 5 minutes, reads
only today, and rereads history or the browser list only when a new view arrived.

Migration 0007 adds `max_lead` (farthest lead of a rollup row) and
`visitor_aliases.mine`. The Worker applies it on first use and fills old rows once;
if that fill fails, collection and the page go on and only old leads stay blank.

View modes: `events.view_mode` holds `single`, `compare`, `overview` (종합분석) or
`trend` (예측경향); the rollup stores that value in its `view_context` column.
Grouped history shows one row per look: leads and aux selections are merged in
every mode, compare merges models, overview merges products and trend merges
initialization times. In the analysis and edit menus the time slider moves the
initialization time, so it is ignored there too (history rows and distinct counts;
distinct counts ignore it for 예측경향 as well). Radar (`menu=radar`) and typhoon
guidance (`menu=typhoon`) views behave the same. The weekly guidance page
(`menu=guidance`) and the verification page (`menu=verify`; region `surface` or `upper`,
initialization = the newest ranked day) count like 예보장: one look per browser, station and base cycle. The guidance region is
`station` or `point`; typed coordinates are never sent, so all custom points share one row. All of these merge within one KST
day only.
Chart filters pick whole rows, so a filtered row still
lists everything seen together. Events collected before migration 0006 only know
`single` or `compare`.

One count (`1번`) is one person looking at one chart (model, product, initialization,
region, detail) on one KST day, whatever the lead or repeats, so days, people, models
and the chart table always add up to the same total. The chart that opens by itself
(KIM_GDAPS Asia gph500 in the plain view, lead never moved) is left out and shown
separately. `web/production.js` lists how many images a day the production repository
makes per product; `tests/report.test.js` checks it against the viewer's lead rules.
Raw history retains each distinct displayed lead. This is browser usage,
not an identity system. Data starts at activation; old missing GA parameters
cannot be reconstructed. Retention deletes records older than 30 days daily.
Connection metadata is hidden by the API after 30 days and removed at the next
daily cleanup. Legacy rows remain blank;
their IP or city cannot be reconstructed. A browser can change IP, and multiple
browsers can share an IP. The user list takes connection metadata from its most
recent matching event, while detailed history retains each event's metadata.
CSV exports include administrator-only connection data, are limited to 5,000
filtered rows, and escape spreadsheet formulas. Export timestamps use UTC ISO.

Model names are shown by model id with the viewer's menu name (`MODEL_LABELS` in
`src/data.js`, kept in sync with `model-menu.js` by a test), so older events that
carried a catalog name such as `GDAPS_KIM` are shown and summed as `KIM_GDAPS`.
Main menus (대분류: 편집일기도/분석장/예보장/위험기상/앙상블) and first-dropdown
categories (분류, stored in the `region` column, e.g. 기본예상도, 연직시계열) are
named from `MENU_LABELS`/`CATEGORY_LABELS`, keyed by menu because ids repeat
across menus; a test keeps them in sync with the viewer catalogs.
Aux-panel selections (station, level, criterion, overlay) are stored as
`detail_token` plus a readable `detail_label` (migration 0004). The Worker adds
the `detail_label` column itself on first use and records 0004 in `d1_migrations`,
so deploying the Worker before or after applying 0004 both work. Events from
before this change show the raw token (e.g. a station number).

Administrator nicknames are stored separately in `visitor_aliases` (migration
0003), are never returned by public endpoints, and can be removed by saving an
empty nickname. Browsers with the same nickname count as one person; browsers marked
`mine` are left out by `나 빼고 보기`. Grouped dashboard history merges the same browser/menu/region/model/
product/initialization/outcome/view context/device within the selected range,
whatever the image source or aux-panel selection, and lists every lead and every
aux selection in actual viewing order. Raw CSV remains event-level. Device classes are browser
estimates, not verified hardware identities.

The chart-image endpoint accepts only allowlisted public KMA chart paths and
Drive image IDs, checks every redirect, image MIME, byte limit and request rate.
It does not log, collect usage events, use administrator credentials or access
private Drive content. Browser exports stay on the user's device.

## Local Verification

Use Node 24+, `pnpm install`, `pnpm run build`, `pnpm test`.
`wrangler d1 migrations apply cds-usage-analytics --local` prepares test storage.
`wrangler dev --local --ip 127.0.0.1 --port 8791 --var LOCAL_PREVIEW:true`
serves the owner preview at `http://127.0.0.1:8791/admin/`.
The local bypass also checks the request hostname; never configure it in
production. Local test events must not be sent to the production collector.

Build dependencies are pinned in `pnpm-lock.yaml`. Rebuild icons with
`pnpm run build` before deploying. The site packaging allowlist excludes this
directory; only the collector and opt-out assets are in the public site.
`web/pretendard-1.3.9.woff2` is the Pretendard variable font (OFL, licence beside it).
The `Usage dashboard` workflow opens the page in Chrome with made-up views and keeps screenshots.
