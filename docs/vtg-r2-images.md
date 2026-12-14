# VTG images in Cloudflare R2

Until 2026-12, every VTG update committed its PNGs. An ended storm's images moved to
Google Drive but stayed in Git history, so the 2026 season alone added about 10 GB
(`data/2026/TYP_*/images`), on top of 4.7 GB from the older `VTG_IMG/`.

With the repository variable `VTG_R2_IMAGES=on`, storm PNGs live in the R2 bucket
`cds-public-charts` under `vtg/<repository path>` and are served from
`https://cds.uzo1o1.party/vtg/...`. Git keeps one small `images_r2.json` per storm
folder (`data/<year>/<storm>/images_r2.json`: path -> sha256, size) in their place.

## How it works

- `vtg.yml`, `vtg_backfill.yml` and `vtg_archive.yml` run `vtg_r2_images.py pull`
  before VTG work. It downloads every listed PNG that is missing or differs, so
  `vtg_auto.py` and `vtg_drive_archive.py` see the same files Git used to provide.
  A failed download stops the job.
- Before committing they run `vtg_r2_images.py push`. It makes every storm index
  match the PNGs on disk: new or rerendered PNGs are uploaded, removed ones leave the
  index, and an emptied index is deleted. PNGs are dropped from the commit list. A
  PNG Git already tracked stays in Git unless the run touched it; then it moves to
  R2 and is untracked. `push` refuses to run without the marker of a complete `pull`
  in the same job, so a job that skipped VTG work can never empty an index.
- R2 objects are never deleted by these scripts. An archived (Drive) or removed
  image only leaves the index.
- The viewer (`typhoon-guidance.js`) loads `images_r2.json` next to each storm's
  `drive_archive.json`. Listed images are shown from R2 (`?v=<sha256 prefix>` so
  caches never serve an older render), with the Git copy and Drive as fallbacks.

## Turning it on

1. Cloudflare → R2 → Manage R2 API Tokens → create a token with **Object Read & Write**
   on the `cds-public-charts` bucket only.
2. SSalKim/CDS → Settings → Secrets and variables → Actions:
   - secrets `VTG_R2_ACCOUNT_ID` (32 hex characters), `VTG_R2_ACCESS_KEY_ID`,
     `VTG_R2_SECRET_ACCESS_KEY`
   - variable `VTG_R2_IMAGES` = `on`
3. Check the first VTG run that renders: `vtg_r2_pull` and `vtg_r2_push` lines in the
   log, a new `images_r2.json` in the commit and no PNG.

Rollback: set `VTG_R2_IMAGES` to anything but `on`. New PNGs are committed to Git
again. Images that only R2 holds keep showing in the viewer through their index.

## Cost

A season's final image set is roughly 1.5 GB (R2 storage about $0.02 a month) and a
few thousand PUTs. Pulls read through the public domain and its cache.

Shrinking the existing 13.5 GB history needs a history rewrite and is a separate
decision.
