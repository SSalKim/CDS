"""Keep VTG chart PNGs in Cloudflare R2 instead of Git.

Every VTG update used to commit its PNGs, and an ended storm's images moved to Drive but stayed in
Git history: the 2026 season alone added about 10 GB. With ``VTG_R2_IMAGES=on`` the PNG files a
storm folder would have tracked live in R2 under ``vtg/<repository path>``, and each storm folder
commits ``images_r2.json`` (path -> sha256, size) in their place. Workflows run:

* ``pull`` before VTG work: download every listed PNG that is missing or differs locally, so
  ``vtg_auto.py`` and ``vtg_drive_archive.py`` see the same files Git used to provide.
* ``push --paths-file F`` before committing: make every storm index match the PNGs now on disk
  (upload new or changed ones, drop the ones that are gone, even when the changed-path list
  missed them), untrack PNGs from the list that Git still held, and rewrite ``F`` so it lists the
  indexes instead of PNGs. A pull that failed stops the workflow first, so a PNG missing here was
  really removed by this run.

Only the standard library is used, so ``pull`` runs before the VTG dependencies are installed.
``pull --marker M`` writes ``M`` once every listed image is on disk, and ``push --marker M``
refuses to run without it: a push without a complete pull would empty every index.

Reads use the bucket's public custom domain (no credentials, cached by Cloudflare, keyed by
``?v=<sha>``). Uploads need ``VTG_R2_ACCOUNT_ID``, ``VTG_R2_ACCESS_KEY_ID`` and
``VTG_R2_SECRET_ACCESS_KEY``. Objects are never deleted here: an archived or removed image only
leaves the index (R2 deletes are free, but a failed commit could then lose an image still listed).
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request


PROJECT_ROOT = Path(__file__).resolve().parent
PUBLIC_BASE = "https://cds.uzo1o1.party/"
KEY_PREFIX = "vtg/"
INDEX_NAME = "images_r2.json"
INDEX_VERSION = 1
DEFAULT_BUCKET = "cds-public-charts"
# The repository paths VTG writes PNGs to: data/<year>/<storm folder>/images/<name>.png
IMAGE_PATH = re.compile(r"data/\d{4}/[A-Za-z0-9_\-]+/images/[A-Za-z0-9_\-.]+\.png")
CACHE_CONTROL = "public, max-age=86400"
USER_AGENT = "cds-vtg-r2-images/1"
WORKERS = 8
ATTEMPTS = 3


class R2ImageError(RuntimeError):
    pass


def http(method: str, url: str, *, data: bytes | None = None, headers: dict | None = None,
         timeout: float = 60) -> tuple[int, bytes]:
    """Return (status, body); HTTP errors are statuses, network errors raise OSError."""
    request = urllib.request.Request(url, data=data, method=method,
                                     headers={"User-Agent": USER_AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, b""


def emit(event: dict) -> None:
    print(json.dumps(event, ensure_ascii=False), flush=True)


def is_image_path(path: str) -> bool:
    return bool(IMAGE_PATH.fullmatch(path)) and ".." not in path


def storm_dir(path: str) -> str:
    return "/".join(path.split("/")[:3])


def sha256_file(path: Path) -> str | None:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError:
        return None


def load_index(root: Path, storm: str) -> dict:
    try:
        payload = json.loads((root / storm / INDEX_NAME).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"version": INDEX_VERSION, "base": PUBLIC_BASE + KEY_PREFIX, "images": {}}
    images = payload.get("images") if isinstance(payload, dict) else None
    clean = {path: entry for path, entry in (images or {}).items()
             if is_image_path(path) and storm_dir(path) == storm and isinstance(entry, dict)
             and re.fullmatch(r"[a-f0-9]{64}", str(entry.get("sha256")))}
    return {"version": INDEX_VERSION, "base": PUBLIC_BASE + KEY_PREFIX, "images": clean}


def write_index(root: Path, storm: str, index: dict) -> None:
    target = root / storm / INDEX_NAME
    index = {**index, "images": dict(sorted(index["images"].items()))}
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(target)


def public_url(path: str, sha256: str) -> str:
    return f"{PUBLIC_BASE}{KEY_PREFIX}{path}?v={sha256[:16]}"


# --- pull ---------------------------------------------------------------------------------------

def listed_images(root: Path) -> list[tuple[str, str]]:
    result = []
    for index_path in sorted(root.glob(f"data/*/*/{INDEX_NAME}")):
        storm = index_path.parent.relative_to(root).as_posix()
        for path, entry in load_index(root, storm)["images"].items():
            result.append((path, entry["sha256"]))
    return result


def download(fetch, root: Path, path: str, sha256: str) -> str:
    target = root / path
    last = None
    for attempt in range(ATTEMPTS):
        try:
            status, body = fetch("GET", public_url(path, sha256), timeout=30)
            if status == 200 and body:
                break
            last = f"HTTP {status}"
        except OSError as error:
            last = type(error).__name__
        time.sleep(2 * (attempt + 1))
    else:
        raise R2ImageError(f"{path}: {last}")
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_bytes(body)
    temporary.replace(target)
    # A newer render whose commit failed can sit under the same path; it is still a valid image for
    # this path, so it is kept rather than stalling every later run.
    return "ok" if hashlib.sha256(body).hexdigest() == sha256 else "content_changed"


def pull(root: Path, *, fetch=http, marker: Path | None = None) -> dict:
    listed = listed_images(root)
    wanted = [(path, sha) for path, sha in listed if sha256_file(root / path) != sha]
    counts = {"listed": len(listed), "downloaded": 0, "content_changed": 0, "failed": 0}
    failures = []
    with ThreadPoolExecutor(WORKERS) as pool:
        futures = {pool.submit(download, fetch, root, path, sha): path for path, sha in wanted}
        for future, path in futures.items():
            try:
                result = future.result()
            except Exception as error:  # keep going; report every failure at once
                counts["failed"] += 1
                failures.append(f"{path}: {error}"[:300])
                continue
            counts["downloaded"] += 1
            if result == "content_changed":
                counts["content_changed"] += 1
                emit({"event": "vtg_r2_image_changed", "path": path})
    emit({"event": "vtg_r2_pull", **counts, "failures": failures[:20]})
    if marker is not None and not counts["failed"]:
        marker.parent.mkdir(parents=True, exist_ok=True)
        marker.write_text(datetime.now(timezone.utc).isoformat() + "\n", encoding="utf-8")
    return counts


# --- push ---------------------------------------------------------------------------------------

def _sign(key: bytes, text: str) -> bytes:
    return hmac.new(key, text.encode("utf-8"), hashlib.sha256).digest()


def signed_put_headers(host: str, path: str, body: bytes, access_key: str, secret_key: str,
                       *, content_type: str, cache_control: str, now: datetime | None = None) -> dict:
    """AWS Signature V4 headers for one R2 PUT (region ``auto``, service ``s3``)."""
    now = now or datetime.now(timezone.utc)
    stamp, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(body).hexdigest()
    headers = {"cache-control": cache_control, "content-type": content_type, "host": host,
               "x-amz-content-sha256": payload_hash, "x-amz-date": stamp}
    names = sorted(headers)
    canonical = "\n".join(["PUT", path, "", *(f"{name}:{headers[name]}" for name in names), "",
                           ";".join(names), payload_hash])
    scope = f"{day}/auto/s3/aws4_request"
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    key = _sign(_sign(_sign(_sign(("AWS4" + secret_key).encode(), day), "auto"), "s3"), "aws4_request")
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    headers["authorization"] = (f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
                                f"SignedHeaders={';'.join(names)}, Signature={signature}")
    return headers


class Uploader:
    def __init__(self, env=None, *, fetch=http):
        env = os.environ if env is None else env
        self.account = env.get("VTG_R2_ACCOUNT_ID", "").strip()
        self.access_key = env.get("VTG_R2_ACCESS_KEY_ID", "").strip()
        self.secret_key = env.get("VTG_R2_SECRET_ACCESS_KEY", "").strip()
        self.bucket = env.get("VTG_R2_BUCKET", "").strip() or DEFAULT_BUCKET
        if not (re.fullmatch(r"[a-f0-9]{32}", self.account) and self.access_key and self.secret_key):
            raise R2ImageError("VTG_R2_ACCOUNT_ID, VTG_R2_ACCESS_KEY_ID and VTG_R2_SECRET_ACCESS_KEY are required")
        self.fetch = fetch

    def put(self, path: str, body: bytes) -> None:
        host = f"{self.account}.r2.cloudflarestorage.com"
        url_path = f"/{self.bucket}/{KEY_PREFIX}{path}"
        last = None
        for attempt in range(ATTEMPTS):
            headers = signed_put_headers(host, url_path, body, self.access_key, self.secret_key,
                                         content_type="image/png", cache_control=CACHE_CONTROL)
            headers.pop("host")
            try:
                status, _ = self.fetch("PUT", f"https://{host}{url_path}", data=body, headers=headers, timeout=60)
            except OSError as error:
                last = type(error).__name__
            else:
                if status == 200:
                    return
                last = f"HTTP {status}"
                if status in (400, 401, 403):
                    break
            time.sleep(2 * (attempt + 1))
        # Only the status, never the signed request, goes to the log.
        raise R2ImageError(f"R2 upload failed for {path}: {last}")


def tracked(paths: list[str], root: Path) -> set[str]:
    if not paths:
        return set()
    completed = subprocess.run(["git", "ls-files", "-z", "--", *paths], cwd=root,
                               capture_output=True, check=True)
    return {item.decode("utf-8") for item in completed.stdout.split(b"\0") if item}


def untrack(paths: list[str], root: Path) -> None:
    if paths:
        subprocess.run(["git", "rm", "--cached", "--force", "--quiet", "--", *paths], cwd=root, check=True)


def disk_images(root: Path) -> set[str]:
    return {path.relative_to(root).as_posix() for path in root.glob("data/*/*/images/*.png")
            if path.is_file() and is_image_path(path.relative_to(root).as_posix())}


def push(root: Path, paths_file: Path, *, marker: Path | None, uploader=None) -> dict:
    if marker is None or not marker.is_file():
        raise R2ImageError("push needs the marker of a complete pull in this job")
    lines = [line.strip() for line in paths_file.read_text(encoding="utf-8").splitlines() if line.strip()]
    listed_changes = {line for line in lines if is_image_path(line)}
    others = [line for line in lines if not is_image_path(line)]
    disk = disk_images(root)
    in_git = tracked(sorted(disk | listed_changes), root)
    # Git keeps the PNGs it already tracks unless this run touched them; R2 holds everything else.
    adopt = sorted(path for path in listed_changes & in_git if path in disk)
    managed = (disk - in_git) | set(adopt)
    storms = {storm_dir(path) for path in managed}
    storms |= {index.parent.relative_to(root).as_posix() for index in root.glob(f"data/*/*/{INDEX_NAME}")}
    indexes = {storm: load_index(root, storm) for storm in sorted(storms)}
    before = {storm: dict(index["images"]) for storm, index in indexes.items()}
    removed = 0
    for index in indexes.values():
        for path in [path for path in index["images"] if path not in managed]:
            del index["images"][path]
            removed += 1
    uploads, unchanged = [], 0
    for path in sorted(managed):
        digest = sha256_file(root / path)
        if indexes[storm_dir(path)]["images"].get(path, {}).get("sha256") == digest:
            unchanged += 1
        else:
            uploads.append((path, digest))
    if uploads:
        uploader = uploader or Uploader()
        def upload(item):
            path, digest = item
            body = (root / path).read_bytes()
            if hashlib.sha256(body).hexdigest() != digest:
                raise R2ImageError(f"{path} changed while uploading")
            uploader.put(path, body)
            return path, digest, len(body)
        with ThreadPoolExecutor(WORKERS) as pool:
            done = list(pool.map(upload, uploads))  # the first failure stops the commit
        for path, digest, size in done:
            indexes[storm_dir(path)]["images"][path] = {"sha256": digest, "size": size}
    touched = set()
    for storm, index in indexes.items():
        target = root / storm / INDEX_NAME
        if index["images"]:
            if index["images"] != before[storm] or not target.exists():
                write_index(root, storm, index)
                touched.add(f"{storm}/{INDEX_NAME}")
        elif target.exists():
            target.unlink()  # an emptied storm folder can still be removed
            touched.add(f"{storm}/{INDEX_NAME}")
    untrack(adopt, root)
    # A tracked PNG this run deleted stays in the list, so the deletion is committed.
    keep_deleted = {path for path in listed_changes & in_git if path not in disk}
    result = sorted(set(others) | keep_deleted | touched)
    paths_file.write_text("".join(line + "\n" for line in result), encoding="utf-8")
    counts = {"managed": len(managed), "uploaded": len(uploads), "unchanged": unchanged,
              "removed": removed, "untracked": len(adopt), "indexes_written": len(touched)}
    emit({"event": "vtg_r2_push", **counts})
    return counts


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    pull_parser = sub.add_parser("pull")
    pull_parser.add_argument("--root", type=Path, default=PROJECT_ROOT)
    pull_parser.add_argument("--marker", type=Path, required=True)
    push_parser = sub.add_parser("push")
    push_parser.add_argument("--root", type=Path, default=PROJECT_ROOT)
    push_parser.add_argument("--paths-file", type=Path, required=True)
    push_parser.add_argument("--marker", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.command == "pull":
        return 1 if pull(args.root.resolve(), marker=args.marker)["failed"] else 0
    try:
        push(args.root.resolve(), args.paths_file, marker=args.marker)
    except (R2ImageError, subprocess.CalledProcessError) as error:
        emit({"event": "vtg_r2_push_failed", "error": str(error)[:300]})
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
