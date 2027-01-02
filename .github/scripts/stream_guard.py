"""Check PR paths using only trusted base-branch code; never execute PR code."""
import json
import os
import re
import urllib.error
import urllib.request

OWNER = "imation405"
STREAMS = {"jamoliddinrikhsiyev": "a", OWNER: "b"}
PREFIXES = {
    "a": ("packages/", "services/api/", "apps/admin/", "apps/playground/",
          "content/scenarios/", "content/labs/", "content/topologies/", "docs/api/",
          "content/lessons/", "content/questions/", "content/cards/",
          "content/tracks/", "content/i18n/"),
    "b": ("apps/mobile/",),
}
EXACT = {"a": {"content/glossary.json", "docs/CONTRACTS.md", "docs/TZ-A-core-server.md"},
         "b": {"docs/TZ-B-app.md"}}
CONTEXT = "Cryven / stream boundaries"


def owned(path, stream):
    return path in EXACT[stream] or path.startswith(PREFIXES[stream])


def owner_approved(sha, comments):
    command = "/cryven-allow-cross-stream " + sha
    return any(c.get("user", {}).get("login", "").lower() == OWNER
               and c.get("body", "").strip() == command for c in comments)


def evaluate(author, sha, files, comments):
    stream = STREAMS.get(author.lower())
    blocked = []
    for f in files:
        # A rename must be allowed at BOTH its old and new paths; deletions too.
        for path in [f["filename"]] + ([f["previous_filename"]] if "previous_filename" in f else []):
            if stream is None or not owned(path, stream):
                blocked.append(path)
    if not blocked:
        return True, "All changed paths belong to stream " + stream.upper()
    if owner_approved(sha, comments):
        return True, "Owner approved this exact head SHA (cross-stream/shared exception)"
    return False, "Owner approval required for cross-stream/shared paths (" + str(len(set(blocked))) + ")"


def api(method, path, body=None):
    request = urllib.request.Request(
        "https://api.github.com" + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
                 "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        # Do not log request headers, tokens or response bodies.
        raise RuntimeError("GitHub API HTTP " + str(error.code)) from None


def pages(path):
    result = []
    for page in range(1, 101):
        rows = api("GET", path + "?per_page=100&page=" + str(page))
        result.extend(rows)
        if len(rows) < 100:
            return result
    raise RuntimeError("Pagination limit reached; refusing partial evidence")


def event_pr_numbers(event, root):
    if "issue" in event:
        if "pull_request" not in event["issue"]:
            return []
        return [event["issue"]["number"]]
    if "workflow_run" in event:
        run = event["workflow_run"]
        if run.get("event") != "pull_request":
            return []
        sha = run["head_sha"]
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise RuntimeError("Unexpected signal SHA")
        # GitHub can omit pull_requests for forks: resolve associations via API.
        prs = run.get("pull_requests") or pages(root + "/commits/" + sha + "/pulls")
        return sorted({p["number"] for p in prs})
    raise RuntimeError("Unsupported event")


def check_pr(root, repo, number):
    pr = api("GET", root + "/pulls/" + str(number))
    if pr["state"] != "open" or pr["base"]["ref"] != "main":
        return
    sha = pr["head"]["sha"]
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise RuntimeError("Unexpected head SHA")
    status_path = root + "/statuses/" + sha
    run_url = "https://github.com/" + repo + "/actions/runs/" + os.environ["GITHUB_RUN_ID"]

    def status(state, description):
        api("POST", status_path, {"state": state, "context": CONTEXT,
                                 "description": description, "target_url": run_url})

    status("pending", "Checking trusted stream ownership policy")
    try:
        files = pages(root + "/pulls/" + str(number) + "/files")
        if len(files) != pr["changed_files"]:
            raise RuntimeError("Incomplete changed-file list")
        comments = pages(root + "/issues/" + str(number) + "/comments")
        passed, reason = evaluate(pr["user"]["login"], sha, files, comments)
        # Re-read after pagination: never certify a head that changed mid-check.
        fresh = api("GET", root + "/pulls/" + str(number))
        if fresh["head"]["sha"] != sha or fresh["base"]["sha"] != pr["base"]["sha"]:
            raise RuntimeError("PR changed during check; rerun required")
        status("success" if passed else "failure", reason)
        print(reason)
        if not passed:
            print("Owner can comment: /cryven-allow-cross-stream " + sha)
    except Exception:
        status("error", "Could not verify complete PR evidence; rerun required")
        raise


def main():
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as source:
        event = json.load(source)
    repo = os.environ["GITHUB_REPOSITORY"]
    if repo.lower() != "imation405/cryven":
        raise RuntimeError("Unexpected repository")
    root = "/repos/" + repo
    for number in event_pr_numbers(event, root):
        check_pr(root, repo, number)


if __name__ == "__main__":
    main()
