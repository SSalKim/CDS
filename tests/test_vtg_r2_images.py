import hashlib
import io
import json
from contextlib import redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import tempfile
import unittest

import vtg_r2_images as r2


STORM = "data/2026/TYP_2629_KOGUMA"
IMAGE = f"{STORM}/images/TYP_2629_KOGUMA_202610050000_120h.png"
OTHER = f"{STORM}/images/TYP_2629_KOGUMA_202610050000_240h.png"


def sha(body):
    return hashlib.sha256(body).hexdigest()


class FakeUploader:
    def __init__(self):
        self.puts = {}

    def put(self, path, body):
        self.puts[path] = body


class R2ImagesTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.marker = self.root / "pulled"
        self.paths = self.root / "changed.txt"
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        (self.root / STORM / "images").mkdir(parents=True)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, path, body):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)

    def index(self, storm=STORM):
        return json.loads((self.root / storm / r2.INDEX_NAME).read_text(encoding="utf-8"))

    def set_index(self, images, storm=STORM):
        r2.write_index(self.root, storm, {"version": 1, "base": "x", "images": images})

    def run_push(self, changed, uploader=None):
        self.paths.write_text("".join(line + "\n" for line in changed), encoding="utf-8")
        self.marker.write_text("ok", encoding="utf-8")
        uploader = uploader or FakeUploader()
        with redirect_stdout(io.StringIO()):
            counts = r2.push(self.root, self.paths, marker=self.marker, uploader=uploader)
        return counts, uploader, self.paths.read_text(encoding="utf-8").split()

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True)

    def test_image_paths_are_limited_to_storm_image_folders(self):
        self.assertTrue(r2.is_image_path(IMAGE))
        self.assertTrue(r2.is_image_path("data/2026/TYP_2631_IN-FA/images/TYP_2631_IN-FA_202610100000_120h.png"))
        for path in ("special_images/a.png", "data/2026/TYP/metadata/a.png", "data/2026/../x/images/a.png",
                     "VTG_IMG/2025/a.png", f"{STORM}/images/a.json"):
            self.assertFalse(r2.is_image_path(path), path)

    def test_push_uploads_new_images_and_commits_the_index_instead(self):
        self.write(IMAGE, b"png-1")
        counts, uploader, listed = self.run_push([IMAGE, f"{STORM}/manifest.json"])
        self.assertEqual(uploader.puts, {IMAGE: b"png-1"})
        self.assertEqual(self.index()["images"], {IMAGE: {"sha256": sha(b"png-1"), "size": 5}})
        self.assertEqual(listed, [f"{STORM}/{r2.INDEX_NAME}", f"{STORM}/manifest.json"])
        self.assertEqual(counts["uploaded"], 1)

    def test_push_finds_images_the_changed_list_missed_and_skips_unchanged_ones(self):
        self.write(IMAGE, b"png-1")
        self.write(OTHER, b"png-2")
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5}})
        counts, uploader, listed = self.run_push([])
        self.assertEqual(uploader.puts, {OTHER: b"png-2"})
        self.assertEqual(counts["unchanged"], 1)
        self.assertEqual(listed, [f"{STORM}/{r2.INDEX_NAME}"])

    def test_a_rerendered_image_is_uploaded_again(self):
        self.write(IMAGE, b"png-2")
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5}})
        _, uploader, _ = self.run_push([IMAGE])
        self.assertEqual(uploader.puts, {IMAGE: b"png-2"})
        self.assertEqual(self.index()["images"][IMAGE]["sha256"], sha(b"png-2"))

    def test_removed_images_leave_the_index_and_an_empty_index_is_deleted(self):
        self.write(f"{STORM}/manifest.json", b"{}")
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5}})
        counts, uploader, listed = self.run_push([IMAGE])
        self.assertEqual(uploader.puts, {})
        self.assertFalse((self.root / STORM / r2.INDEX_NAME).exists())
        self.assertEqual(listed, [f"{STORM}/{r2.INDEX_NAME}"], "the deletion is committed")
        self.assertEqual(counts["removed"], 1)

    def test_an_unchanged_index_is_not_rewritten_or_listed(self):
        self.write(IMAGE, b"png-1")
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5}})
        _, _, listed = self.run_push([f"{STORM}/manifest.json"])
        self.assertEqual(listed, [f"{STORM}/manifest.json"])

    def test_git_keeps_untouched_legacy_pngs_and_hands_touched_ones_to_r2(self):
        self.write(IMAGE, b"legacy-1")
        self.write(OTHER, b"legacy-2")
        self.git("add", IMAGE, OTHER)
        self.write(IMAGE, b"rerendered")
        _, uploader, listed = self.run_push([IMAGE])
        self.assertEqual(uploader.puts, {IMAGE: b"rerendered"})
        staged = subprocess.run(["git", "diff", "--cached", "--name-status"], cwd=self.root,
                                capture_output=True, text=True, check=True).stdout
        self.assertNotIn(IMAGE, staged, "the new IMAGE was only staged by add, then untracked")
        tracked = subprocess.run(["git", "ls-files"], cwd=self.root, capture_output=True, text=True).stdout.split()
        self.assertEqual(tracked, [OTHER])
        self.assertEqual(list(self.index()["images"]), [IMAGE])
        self.assertNotIn(IMAGE, listed)

    def test_a_deleted_legacy_png_stays_in_the_list(self):
        self.write(IMAGE, b"legacy")
        self.git("add", IMAGE)
        (self.root / IMAGE).unlink()
        _, uploader, listed = self.run_push([IMAGE])
        self.assertEqual(uploader.puts, {})
        self.assertEqual(listed, [IMAGE])

    def test_push_refuses_to_run_without_a_complete_pull(self):
        self.write(IMAGE, b"png-1")
        self.paths.write_text(IMAGE + "\n", encoding="utf-8")
        with self.assertRaises(r2.R2ImageError):
            r2.push(self.root, self.paths, marker=self.root / "missing", uploader=FakeUploader())
        self.assertEqual(self.paths.read_text(encoding="utf-8"), IMAGE + "\n")

    def test_a_failed_upload_writes_no_index(self):
        class Broken:
            def put(self, path, body):
                raise r2.R2ImageError("HTTP 503")
        self.write(IMAGE, b"png-1")
        with self.assertRaises(r2.R2ImageError):
            self.run_push([IMAGE], uploader=Broken())
        self.assertFalse((self.root / STORM / r2.INDEX_NAME).exists())

    def test_pull_restores_missing_and_stale_images_then_writes_the_marker(self):
        self.write(OTHER, b"stale")
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5},
                        OTHER: {"sha256": sha(b"png-2"), "size": 5}})
        bodies = {IMAGE: b"png-1", OTHER: b"png-2"}
        requested = []

        def fetch(method, url, **kwargs):
            requested.append(url)
            path = url.removeprefix(r2.PUBLIC_BASE + r2.KEY_PREFIX).split("?")[0]
            return 200, bodies[path]
        with redirect_stdout(io.StringIO()):
            counts = r2.pull(self.root, fetch=fetch, marker=self.marker)
        self.assertEqual(counts, {"listed": 2, "downloaded": 2, "content_changed": 0, "failed": 0})
        self.assertEqual((self.root / IMAGE).read_bytes(), b"png-1")
        self.assertEqual((self.root / OTHER).read_bytes(), b"png-2")
        self.assertIn(f"{r2.PUBLIC_BASE}vtg/{IMAGE}?v={sha(b'png-1')[:16]}", requested)
        self.assertTrue(self.marker.is_file())

    def test_pull_keeps_a_newer_render_but_a_missing_object_blocks_the_marker(self):
        self.set_index({IMAGE: {"sha256": sha(b"png-1"), "size": 5},
                        OTHER: {"sha256": sha(b"png-2"), "size": 5}})

        def fetch(method, url, **kwargs):
            return (200, b"newer") if IMAGE in url else (404, b"")
        original = r2.time.sleep
        r2.time.sleep = lambda seconds: None
        try:
            with redirect_stdout(io.StringIO()):
                counts = r2.pull(self.root, fetch=fetch, marker=self.marker)
        finally:
            r2.time.sleep = original
        self.assertEqual((counts["downloaded"], counts["content_changed"], counts["failed"]), (1, 1, 1))
        self.assertEqual((self.root / IMAGE).read_bytes(), b"newer")
        self.assertFalse(self.marker.exists())

    def test_index_entries_outside_the_storm_or_without_a_digest_are_ignored(self):
        payload = {"images": {IMAGE: {"sha256": sha(b"a")}, OTHER: {"sha256": "bad"},
                              "data/2026/TYP_2630_CHAMPI/images/x.png": {"sha256": sha(b"b")}}}
        (self.root / STORM / r2.INDEX_NAME).write_text(json.dumps(payload), encoding="utf-8")
        self.assertEqual(list(r2.load_index(self.root, STORM)["images"]), [IMAGE])

    def test_signed_put_headers_follow_sigv4(self):
        headers = r2.signed_put_headers("acct.r2.cloudflarestorage.com", "/bucket/vtg/a.png", b"x", "AK", "SK",
                                        content_type="image/png", cache_control=r2.CACHE_CONTROL,
                                        now=datetime(2026, 12, 14, tzinfo=timezone.utc))
        self.assertEqual(headers["x-amz-date"], "20261214T000000Z")
        self.assertTrue(headers["authorization"].startswith(
            "AWS4-HMAC-SHA256 Credential=AK/20261214/auto/s3/aws4_request, "
            "SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature="))

    def test_uploader_requires_credentials_and_never_logs_them(self):
        with self.assertRaises(r2.R2ImageError):
            r2.Uploader({})
        calls = []

        def fetch(method, url, **kwargs):
            calls.append((method, url, kwargs["headers"]))
            return 403, b""
        uploader = r2.Uploader({"VTG_R2_ACCOUNT_ID": "a" * 32, "VTG_R2_ACCESS_KEY_ID": "AK",
                                "VTG_R2_SECRET_ACCESS_KEY": "secret-value"}, fetch=fetch)
        with self.assertRaises(r2.R2ImageError) as caught:
            uploader.put(IMAGE, b"x")
        self.assertEqual(len(calls), 1, "403 is not retried")
        self.assertEqual(calls[0][1], f"https://{'a' * 32}.r2.cloudflarestorage.com/cds-public-charts/vtg/{IMAGE}")
        self.assertNotIn("secret-value", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
