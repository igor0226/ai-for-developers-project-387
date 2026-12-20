import json
import os
import re
import subprocess
from pathlib import Path
from typing import Any


COMMAND_PATTERN = re.compile(r"(?m)(?:^|\s)/(?:opencode|oc)(?=$|\s)")


def write_outputs(**values: str) -> None:
    output_path = Path(os.environ["GITHUB_OUTPUT"])
    with output_path.open("a", encoding="utf-8") as output:
        for name, value in values.items():
            output.write(f"{name}={value}\n")


def pull_request_number(event: dict[str, Any], is_review_comment: bool) -> int | str | None:
    issue = event.get("issue", {})
    pull_request = event.get("pull_request")

    if not is_review_comment and not pull_request and issue.get("pull_request"):
        pull_request = {"number": issue.get("number")}

    if not is_review_comment and not pull_request:
        return None

    number = (pull_request or {}).get("number")
    if number:
        return number

    comment = event.get("comment", {})
    comment_url = comment.get("pull_request_url", "")
    match = re.search(r"/pulls/(\d+)$", comment_url)
    return match.group(1) if match else None


def main() -> None:
    with Path(os.environ["GITHUB_EVENT_PATH"]).open(encoding="utf-8") as event_file:
        event = json.load(event_file)

    body = event.get("comment", {}).get("body", "")
    if not COMMAND_PATTERN.search(body):
        print("No /opencode or /oc command; skipping.")
        write_outputs(eligible="false")
        return

    issue = event.get("issue", {})
    is_review_comment = os.environ["GITHUB_EVENT_NAME"] == "pull_request_review_comment"
    pr_number = pull_request_number(event, is_review_comment)

    if not is_review_comment and not pr_number:
        write_outputs(eligible="true", number=str(issue.get("number", "")))
        return

    if not pr_number:
        print("Could not identify pull request; skipping.")
        write_outputs(eligible="false")
        return

    result = subprocess.run(
        [
            "gh",
            "api",
            f"repos/{os.environ['GITHUB_REPOSITORY']}/pulls/{pr_number}",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    pull_request = json.loads(result.stdout)
    head_repo = (pull_request.get("head", {}).get("repo") or {}).get("full_name")
    base_repo = (pull_request.get("base", {}).get("repo") or {}).get("full_name")

    if (
        not head_repo
        or head_repo != base_repo
        or head_repo != os.environ["GITHUB_REPOSITORY"]
    ):
        print("Pull request is from a fork; skipping before exposing secrets.")
        write_outputs(eligible="false")
        return

    write_outputs(
        eligible="true",
        number=str(pr_number),
        head_ref=pull_request["head"]["ref"],
    )


if __name__ == "__main__":
    main()
