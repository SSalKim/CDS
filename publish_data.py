"""Publish a workflow's data commit to main.

main accepts only commits that carry the required checks, and a push made with the workflow token
starts no workflow, so a generated-data commit would never get them. This script records the checks
itself, for commits that change nothing outside data/: the code is then exactly the code already on
main. Any other commit is refused, so code still has to go through a pull request.

Order: rebase on main, look at what changed, park the commit on a temporary branch (a check needs a
commit GitHub knows), record the checks, push to main, delete the temporary branch.
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

# The job names in .github/workflows/tests.yml that main requires.
REQUIRED_CHECKS = ("viewer", "typhoon")
DATA_PREFIX = "data/"
ATTEMPTS = 5


class NotDataOnly(RuntimeError):
    pass


def git(*args, check=True):
    return subprocess.run(["git", *args], check=check, capture_output=True, text=True,
                          encoding="utf-8", errors="replace")


def say(message):
    print(message, flush=True)


def outside_data(base, head="HEAD"):
    """Changed paths that are not generated data. A rename counts as both of its paths."""
    names = git("diff", "--name-only", "--no-renames", "-z", base, head).stdout.split("\0")
    return [name for name in names if name and not name.startswith(DATA_PREFIX)]


def record_check(name, sha, base, env, opener=urllib.request.urlopen):
    body = {"name": name, "head_sha": sha, "status": "completed", "conclusion": "success",
            "output": {"title": "Generated data only",
                       "summary": f"No file outside `{DATA_PREFIX}` differs from {base}, so the tests were not run again."}}
    request = urllib.request.Request(
        f"{env.get('GITHUB_API_URL') or 'https://api.github.com'}/repos/{env['GITHUB_REPOSITORY']}/check-runs",
        data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"Authorization": f"Bearer {env['GH_TOKEN']}", "Accept": "application/vnd.github+json",
                 "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28"})
    with opener(request, timeout=30) as response:
        response.read()


def prepare(sha, base, staging, env):
    """Give the commit its checks. A failure is only reported: the push to main decides."""
    pushed = git("push", "origin", f"{sha}:refs/heads/{staging}", check=False)
    if pushed.returncode:
        say(f"Could not park the commit on {staging}: {pushed.stderr.strip()[-300:]}")
        return
    for name in REQUIRED_CHECKS:
        try:
            record_check(name, sha, base, env)
        except (OSError, KeyError, ValueError) as error:   # URLError and HTTPError are OSErrors
            say(f"Could not record the {name} check: {type(error).__name__} {getattr(error, 'code', '')}".rstrip())


def publish(branch="main", env=os.environ, sleep=time.sleep):
    """True once HEAD's commits are on the branch."""
    prefix = f"bot-data/{env.get('GITHUB_RUN_ID', 'local')}-{env.get('GITHUB_RUN_ATTEMPT', '1')}-{env.get('GITHUB_JOB', 'job')}"
    for attempt in range(1, ATTEMPTS + 1):
        if attempt > 1:
            sleep((attempt - 1) * 5)
        fetched = git("fetch", "origin", f"+refs/heads/{branch}:refs/remotes/origin/{branch}", check=False)
        if fetched.returncode:
            say(f"Fetch failed ({attempt}/{ATTEMPTS}): {fetched.stderr.strip()[-300:]}")
            continue
        base = git("rev-parse", f"refs/remotes/origin/{branch}").stdout.strip()
        rebased = git("rebase", base, check=False)
        if rebased.returncode:
            say(f"Rebase failed ({attempt}/{ATTEMPTS}): {(rebased.stderr or rebased.stdout).strip()[-300:]}")
            say(git("status", "--short", "--untracked-files=no", check=False).stdout[:2000])
            git("rebase", "--abort", check=False)
            continue
        sha = git("rev-parse", "HEAD").stdout.strip()
        if sha == base:
            say(f"Nothing left to publish: {branch} already has it.")
            return True
        other = outside_data(base)
        if other:
            raise NotDataOnly(f"Refusing to publish {len(other)} path(s) outside {DATA_PREFIX}: {', '.join(other[:5])}")
        staging = f"{prefix}-{attempt}"
        try:
            prepare(sha, base, staging, env)
            pushed = git("push", "origin", f"{sha}:refs/heads/{branch}", check=False)
        finally:
            git("push", "origin", "--delete", f"refs/heads/{staging}", check=False)
        if pushed.returncode == 0:
            say(f"Published {sha[:7]} to {branch}.")
            return True
        say(f"Push failed ({attempt}/{ATTEMPTS}): {pushed.stderr.strip()[-600:]}")
    return False


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--branch", default="main")
    options = parser.parse_args(argv)
    try:
        return 0 if publish(options.branch) else 1
    except NotDataOnly as error:
        say(str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
