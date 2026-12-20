import json
import os
import re
import subprocess
from pathlib import Path
from typing import Any, Callable


TRUSTED_ASSOCIATIONS = frozenset({"OWNER", "MEMBER", "COLLABORATOR"})
WORKFLOW_COMMANDS = {"review": "/ai-review", "qa": "/ai-qa"}
BUDGET_LIMITS = {"review": 5, "qa": 3}
_BUDGET_MARKER = re.compile(
    r"<!-- ai-workflow-budget:(review|qa):used=(\d+) -->"
)
COMMAND_PATTERNS = {
    workflow: re.compile(rf"(?m)^[ \t]*{re.escape(command)}(?=$|[ \t])")
    for workflow, command in WORKFLOW_COMMANDS.items()
}


def budget_marker(workflow: str, used: int) -> str:
    if workflow not in BUDGET_LIMITS:
        raise ValueError(f"Unknown AI workflow: {workflow}")
    return f"<!-- ai-workflow-budget:{workflow}:used={used} -->"


def reserve_attempt(
    workflow: str,
    comments: list[dict[str, Any]],
    write_comment: Callable[[int | None, str], None],
) -> dict[str, int | bool]:
    """Reserve one attempt; callers must serialize this per workflow and PR.

    The reusable GitHub Actions workflow serializes reads and this reservation with
    a non-cancelling group keyed by workflow kind and PR number. Callers must reserve
    before starting the model so concurrent runs cannot overspend.
    """
    if workflow not in BUDGET_LIMITS:
        raise ValueError(f"Unknown AI workflow: {workflow}")

    limit = BUDGET_LIMITS[workflow]
    matches: list[tuple[int, int | None]] = []
    for comment in comments:
        if not isinstance(comment, dict) or not isinstance(comment.get("body"), str):
            continue
        marker = _BUDGET_MARKER.fullmatch(comment["body"].strip())
        if marker and marker.group(1) == workflow:
            comment_id = comment.get("id")
            matches.append(
                (int(marker.group(2)), comment_id if isinstance(comment_id, int) else None)
            )

    used = max((count for count, _ in matches), default=0)
    if used >= limit:
        return {"reserved": False, "used": used, "limit": limit}

    next_used = used + 1
    matching_comment_id = next(
        (comment_id for count, comment_id in matches if count == used),
        None,
    )
    write_comment(matching_comment_id, budget_marker(workflow, next_used))
    return {"reserved": True, "used": next_used, "limit": limit}


def is_human(actor: Any) -> bool:
    if not isinstance(actor, dict):
        return False
    login = actor.get("login")
    return (
        actor.get("type") == "User"
        and isinstance(login, str)
        and login.strip() != ""
        and not login.lower().endswith("[bot]")
    )


def is_trusted_actor(actor: Any, association: Any) -> bool:
    return (
        is_human(actor)
        and isinstance(association, str)
        and association.upper() in TRUSTED_ASSOCIATIONS
    )


def pull_request_number(event_name: str, event: dict[str, Any]) -> int | None:
    if event_name == "issue_comment":
        issue = event.get("issue")
        if not isinstance(issue, dict) or not issue.get("pull_request"):
            return None
        number = issue.get("number")
    elif event_name == "pull_request_review_comment":
        pull_request = event.get("pull_request")
        comment = event.get("comment")
        if not isinstance(pull_request, dict) or not isinstance(comment, dict):
            return None
        if not comment.get("pull_request_url"):
            return None
        number = pull_request.get("number")
    elif event_name == "pull_request":
        pull_request = event.get("pull_request")
        if not isinstance(pull_request, dict):
            return None
        number = pull_request.get("number")
    else:
        return None

    return number if isinstance(number, int) and number > 0 else None


def evaluate_request(
    event_name: str,
    event: dict[str, Any],
    pull_request: dict[str, Any] | None,
    repository: str,
    workflow: str,
) -> dict[str, str]:
    """Validate a GitHub event and return workflow outputs without reserving budget."""
    if workflow not in WORKFLOW_COMMANDS or not isinstance(pull_request, dict):
        return {"eligible": "false"}

    number = pull_request_number(event_name, event)
    if number is None or pull_request.get("number") != number:
        return {"eligible": "false"}

    head = pull_request.get("head") or {}
    base = pull_request.get("base") or {}
    head_repo = (head.get("repo") or {}).get("full_name")
    base_repo = (base.get("repo") or {}).get("full_name")
    if (
        not repository
        or head_repo != repository
        or base_repo != repository
        or not is_human(pull_request.get("user"))
    ):
        return {"eligible": "false"}

    if event_name == "pull_request":
        if event.get("action") not in {"opened", "synchronize"}:
            return {"eligible": "false"}
        actor = event.get("sender") or pull_request.get("user")
        association = pull_request.get("author_association")
    else:
        if event.get("action") != "created":
            return {"eligible": "false"}
        comment = event.get("comment") or {}
        actor = comment.get("user")
        association = comment.get("author_association")
        body = comment.get("body")
        pattern = COMMAND_PATTERNS[workflow]
        if not isinstance(body, str) or not pattern.search(body):
            return {"eligible": "false"}

    if not is_trusted_actor(actor, association):
        return {"eligible": "false"}

    head_ref = head.get("ref")
    head_sha = head.get("sha")
    base_sha = base.get("sha")
    if not isinstance(head_ref, str) or not head_ref:
        return {"eligible": "false"}
    if not isinstance(head_sha, str) or not head_sha:
        return {"eligible": "false"}
    if not isinstance(base_sha, str) or not base_sha:
        return {"eligible": "false"}

    return {
        "eligible": "true",
        "number": str(number),
        "head_ref": head_ref,
        "head_sha": head_sha,
        "base_sha": base_sha,
    }


def _gh_api(*arguments: str) -> str:
    result = subprocess.run(
        ["gh", "api", *arguments],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout


def _pull_request_for_event(event_name: str, event: dict[str, Any]) -> int | None:
    return pull_request_number(event_name, event)


def _pull_request_comments(repository: str, number: int) -> list[dict[str, Any]]:
    response = json.loads(
        _gh_api(
            "--paginate",
            "--slurp",
            f"repos/{repository}/issues/{number}/comments",
        )
    )
    if not isinstance(response, list):
        raise ValueError("GitHub API returned an invalid comment list")
    if not response:
        return []
    if isinstance(response[0], list):
        return [comment for page in response for comment in page]
    return response


def _write_budget_comment(
    repository: str,
    number: int,
    comment_id: int | None,
    body: str,
) -> None:
    if comment_id is None:
        _gh_api(
            "--method",
            "POST",
            f"repos/{repository}/issues/{number}/comments",
            "-f",
            f"body={body}",
        )
        return

    _gh_api(
        "--method",
        "PATCH",
        f"repos/{repository}/issues/comments/{comment_id}",
        "-f",
        f"body={body}",
    )


def _write_outputs(**values: str) -> None:
    output_path = Path(os.environ["GITHUB_OUTPUT"])
    with output_path.open("a", encoding="utf-8") as output:
        for name, value in values.items():
            output.write(f"{name}={value}\n")


def main() -> None:
    event_name = os.environ["GITHUB_EVENT_NAME"]
    repository = os.environ["GITHUB_REPOSITORY"]
    workflow = os.environ["AI_WORKFLOW"]
    with Path(os.environ["GITHUB_EVENT_PATH"]).open(encoding="utf-8") as event_file:
        event = json.load(event_file)

    number = _pull_request_for_event(event_name, event)
    if number is None:
        _write_outputs(eligible="false")
        print("Event is not associated with a pull request; skipping.")
        return

    pull_request = json.loads(
        _gh_api(f"repos/{repository}/pulls/{number}")
    )
    outputs = evaluate_request(
        event_name, event, pull_request, repository, workflow
    )
    if outputs["eligible"] != "true":
        _write_outputs(eligible="false")
        print("Request is not eligible for this AI workflow; skipping.")
        return

    comments = _pull_request_comments(repository, number)
    reservation = reserve_attempt(
        workflow,
        comments,
        lambda comment_id, body: _write_budget_comment(
            repository, number, comment_id, body
        ),
    )
    if not reservation["reserved"]:
        _write_outputs(eligible="false", reason="budget-exhausted")
        print(
            f"{workflow} budget exhausted for PR #{number} "
            f"({reservation['used']}/{reservation['limit']}); skipping."
        )
        return

    _write_outputs(
        **outputs,
        attempt=str(reservation["used"]),
        budget=str(reservation["limit"]),
    )
    print(
        f"Reserved {workflow} attempt {reservation['used']}/"
        f"{reservation['limit']} for PR #{number}."
    )


if __name__ == "__main__":
    main()
