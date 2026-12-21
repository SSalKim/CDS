import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

import publish_data

ROOT = Path(__file__).resolve().parents[1]
# Stands in for branch protection: main accepts only commits listed with both checks.
HOOK = """#!/bin/sh
while read old new ref; do
  if [ "$ref" = refs/heads/main ]; then
    for name in viewer typhoon; do
      grep -qx "$name $new" "$(dirname "$0")/../checks.txt" 2>/dev/null || { echo "Required check $name is expected"; exit 1; }
    done
  fi
done
"""


class PublishDataTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.remote, self.work = self.root / "remote.git", self.root / "work"
        self.run_git("init", "-q", "--bare", "-b", "main", str(self.remote), cwd=self.root)
        self.run_git("clone", "-q", str(self.remote), str(self.work), cwd=self.root)
        self.identify(self.work)
        self.commit({"app.js": "code", "data/status.json": "{}"}, "start")
        self.run_git("push", "-q", "origin", "HEAD:main")
        hook = self.remote / "hooks" / "pre-receive"
        hook.write_text(HOOK, encoding="utf-8", newline="\n")
        hook.chmod(0o755)
        self.env = {"GITHUB_REPOSITORY": "o/r", "GH_TOKEN": "t", "GITHUB_RUN_ID": "7", "GITHUB_JOB": "generate"}
        self.requests, self.sleeps = [], []
        self.before_push = None

        def git(*args, check=True):
            if args[0] == "push" and args[-1].endswith(":refs/heads/main") and self.before_push:
                action, self.before_push = self.before_push, None
                action()
            result = subprocess.run(["git", *args], cwd=self.work, capture_output=True, text=True)
            if check:
                result.check_returncode()
            return result
        for target, value in (("git", git), ("record_check", self.record), ("say", lambda message: None)):
            patcher = patch.object(publish_data, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def run_git(self, *args, cwd=None):
        return subprocess.run(["git", *args], cwd=cwd or self.work, check=True, capture_output=True, text=True).stdout.strip()

    def identify(self, folder):
        self.run_git("config", "user.name", "t", cwd=folder)
        self.run_git("config", "user.email", "t@example.com", cwd=folder)

    def commit(self, files, message, folder=None):
        folder = folder or self.work
        for name, text in files.items():
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        self.run_git("add", "-A", cwd=folder)
        self.run_git("commit", "-qm", message, cwd=folder)

    def record(self, name, sha, base, env):
        # GitHub knows a commit only after it was pushed somewhere.
        self.run_git("cat-file", "-e", sha, cwd=self.remote)
        self.requests.append((name, sha))
        with open(self.remote / "checks.txt", "a", encoding="utf-8") as stream:
            stream.write(f"{name} {sha}\n")

    def publish(self):
        return publish_data.publish(env=self.env, sleep=self.sleeps.append)

    def remote_file(self, name):
        return self.run_git("show", f"main:{name}", cwd=self.remote)

    def branches(self):
        return self.run_git("for-each-ref", "--format=%(refname:short)", "refs/heads", cwd=self.remote).split()

    def move_main(self, files):
        other = self.root / "other"
        self.run_git("clone", "-q", str(self.remote), str(other), cwd=self.root)
        self.identify(other)
        self.commit(files, "someone else", other)
        sha = self.run_git("rev-parse", "HEAD", cwd=other)
        with open(self.remote / "checks.txt", "a", encoding="utf-8") as stream:
            stream.write(f"viewer {sha}\ntyphoon {sha}\n")
        self.run_git("push", "-q", "origin", "HEAD:main", cwd=other)

    def test_a_plain_push_is_refused_and_a_data_commit_is_published(self):
        self.commit({"data/2026/TYP/track.json": "1"}, "Update VTG images")
        refused = subprocess.run(["git", "push", "origin", "HEAD:main"], cwd=self.work, capture_output=True)
        self.assertNotEqual(refused.returncode, 0)
        self.assertTrue(self.publish())
        self.assertEqual(self.remote_file("data/2026/TYP/track.json"), "1")
        self.assertEqual([name for name, _ in self.requests], ["viewer", "typhoon"])
        self.assertEqual(self.branches(), ["main"])
        self.assertEqual(self.sleeps, [])

    def test_code_is_refused_even_next_to_data(self):
        for files in ({"app.js": "changed", "data/a.json": "1"}, {"database.json": "1"}):
            with self.subTest(files=files):
                self.commit(files, "mixed")
                with self.assertRaises(publish_data.NotDataOnly):
                    self.publish()
        self.assertEqual(self.requests, [])
        self.assertEqual(self.remote_file("app.js"), "code")

    def test_moving_code_into_data_is_refused(self):
        self.run_git("mv", "app.js", "data/app.js")
        self.run_git("commit", "-qm", "move")
        with self.assertRaises(publish_data.NotDataOnly):
            self.publish()

    def test_main_moving_before_and_during_the_push(self):
        self.commit({"data/a.json": "1"}, "Update VTG images")
        self.move_main({"app.js": "new code"})
        self.before_push = lambda: (self.run_git("fetch", "-q", cwd=self.root / "other"),
                                    self.move_again())
        self.assertTrue(self.publish())
        self.assertEqual((self.remote_file("app.js"), self.remote_file("data/a.json"), self.remote_file("data/b.json")),
                         ("new code", "1", "2"))
        self.assertEqual(self.sleeps, [5])
        self.assertEqual(self.branches(), ["main"])

    def move_again(self):
        other = self.root / "other"
        self.commit({"data/b.json": "2"}, "polarwx", other)
        sha = self.run_git("rev-parse", "HEAD", cwd=other)
        with open(self.remote / "checks.txt", "a", encoding="utf-8") as stream:
            stream.write(f"viewer {sha}\ntyphoon {sha}\n")
        self.run_git("push", "-q", "origin", "HEAD:main", cwd=other)

    def test_a_conflict_gives_up_and_leaves_no_rebase_behind(self):
        self.commit({"data/status.json": "mine"}, "Update VTG images")
        self.move_main({"data/status.json": "theirs"})
        self.assertFalse(self.publish())
        self.assertEqual(self.remote_file("data/status.json"), "theirs")
        self.assertFalse((self.work / ".git" / "rebase-merge").exists())

    def test_checks_api_down_still_publishes_while_main_is_open(self):
        def down(*args):
            raise urllib.error.URLError("down")
        self.commit({"data/a.json": "1"}, "Update VTG images")
        with patch.object(publish_data, "record_check", down):
            self.assertFalse(self.publish())                      # main protected: refused, never forced
            (self.remote / "hooks" / "pre-receive").unlink()
            self.assertTrue(self.publish())                       # main open: as before this script
        self.assertEqual(self.branches(), ["main"])

    def test_nothing_to_publish(self):
        self.assertTrue(self.publish())
        self.assertEqual(self.requests, [])


class CheckRequestTest(unittest.TestCase):
    def test_request(self):
        seen = []

        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self): return b"{}"

        def opener(request, timeout):
            seen.append(request)
            return Response()
        publish_data.record_check("viewer", "a" * 40, "b" * 40, {"GITHUB_REPOSITORY": "o/r", "GH_TOKEN": "t"}, opener)
        body = json.loads(seen[0].data)
        self.assertEqual(seen[0].full_url, "https://api.github.com/repos/o/r/check-runs")
        self.assertEqual((body["name"], body["head_sha"], body["conclusion"]), ("viewer", "a" * 40, "success"))

    def test_names_match_the_jobs_and_every_publisher_may_write_checks(self):
        workflows = ROOT / ".github" / "workflows"
        jobs = re.findall(r"^  (\w+):\n    runs-on", (workflows / "tests.yml").read_text(encoding="utf-8"), re.M)
        self.assertEqual(tuple(jobs), publish_data.REQUIRED_CHECKS)
        publishers = [path for path in workflows.glob("*.yml") if "publish_data.py" in path.read_text(encoding="utf-8")
                      and path.name != "tests.yml"]
        self.assertEqual(sorted(path.name for path in publishers),
                         ["polarwx_prefetch.yml", "vtg.yml", "vtg_archive.yml", "vtg_backfill.yml"])
        for path in publishers:
            text = path.read_text(encoding="utf-8")
            self.assertIn("\n  checks: write\n", text, path.name)
            self.assertNotIn("HEAD:main", text, path.name)


if __name__ == "__main__":
    unittest.main()
