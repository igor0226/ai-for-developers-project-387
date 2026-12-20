import json
import os
import re
import subprocess
from pathlib import Path
from typing import Any

from ai_review import build_review_prompt

_DIFF_HUNK = re.compile(r"@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def _gh_api(endpoint: str) -> Any:
    response = subprocess.run(
        ["gh", "api", endpoint],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(response.stdout)


def _git_diff(base_sha: str, head_sha: str) -> str:
    checked_out_sha = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], text=True
    ).strip()
    if checked_out_sha != head_sha:
        raise ValueError("Checked out revision does not match the admitted head SHA")
    result = subprocess.run(
        [
            "git",
            "diff",
            "--no-ext-diff",
            "--unified=40",
            f"{base_sha}...{head_sha}",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout


def _git_commit_context(head_sha: str) -> list[str]:
    result = subprocess.run(
        ["git", "log", "--format=%H %s", "-n", "20", head_sha],
        check=True,
        capture_output=True,
        text=True,
    )
    return [line for line in result.stdout.splitlines() if line.strip()]


def _changed_diff_lines(diff: str) -> set[tuple[str, str, int]]:
    changed: set[tuple[str, str, int]] = set()
    path: str | None = None
    old_line: int | None = None
    new_line: int | None = None
    for diff_line in diff.splitlines():
        if diff_line.startswith("diff --git "):
            path = None
            old_line = new_line = None
            continue
        if diff_line.startswith("--- "):
            if diff_line.startswith("--- a/"):
                path = diff_line[6:]
            continue
        if diff_line.startswith("+++ "):
            if diff_line.startswith("+++ b/"):
                path = diff_line[6:]
            continue
        hunk = _DIFF_HUNK.match(diff_line)
        if hunk:
            old_line, new_line = int(hunk.group(1)), int(hunk.group(2))
            continue
        if path is None or old_line is None or new_line is None:
            continue
        if diff_line.startswith("+"):
            changed.add((path, "RIGHT", new_line))
            new_line += 1
        elif diff_line.startswith("-"):
            changed.add((path, "LEFT", old_line))
            old_line += 1
        elif diff_line.startswith(" "):
            old_line += 1
            new_line += 1
    return changed


def _linked_issue_numbers(title: str, body: str) -> list[int]:
    text = f"{title}\n{body}"
    return list(
        dict.fromkeys(
                int(match)
                for match in re.findall(r"(?<![\w/])#([1-9]\d*)", text)
        )
    )


def _ci_context(repository: str, head_sha: str) -> list[dict[str, Any]]:
    checks_response = _gh_api(
        f"repos/{repository}/commits/{head_sha}/check-runs?per_page=100"
    )
    runs_response = _gh_api(
        f"repos/{repository}/actions/runs?head_sha={head_sha}&per_page=100"
    )
    context: list[dict[str, Any]] = []
    for check in checks_response.get("check_runs", []):
        context.append(
            {
                "type": "check",
                "name": check.get("name", ""),
                "status": check.get("status", ""),
                "conclusion": check.get("conclusion", ""),
                "url": check.get("html_url", ""),
            }
        )
    for run in runs_response.get("workflow_runs", []):
        if run.get("head_sha") != head_sha:
            continue
        context.append(
            {
                "type": "workflow",
                "name": run.get("name", ""),
                "status": run.get("status", ""),
                "conclusion": run.get("conclusion", ""),
                "url": run.get("html_url", ""),
            }
        )
    return context


def prepare_prompt(
    *,
    repository: str,
    number: int,
    head_sha: str,
    workflow_url: str,
    review_criteria: str,
) -> tuple[str, dict[str, Any]]:
    pull_request = _gh_api(f"repos/{repository}/pulls/{number}")
    if pull_request.get("head", {}).get("sha") != head_sha:
        raise ValueError("PR head changed after admission; refusing a stale review")

    diff = _git_diff(pull_request["base"]["sha"], head_sha)
    commit_context = _git_commit_context(head_sha)
    ci_context = _ci_context(repository, head_sha)
    specifications: list[str] = []
    for issue_number in _linked_issue_numbers(
        pull_request.get("title", ""), pull_request.get("body", "")
    ):
        issue = _gh_api(f"repos/{repository}/issues/{issue_number}")
        if "pull_request" not in issue:
            specifications.append(
                f"Issue #{issue_number}: {issue.get('title', '')}\n"
                f"URL: {issue.get('html_url', '')}\n"
                f"{issue.get('body', '') or '(empty description)'}"
            )

    prompt = build_review_prompt(
        head_sha=head_sha,
        pull_request=pull_request,
        diff=diff,
        commit_context=commit_context,
        review_criteria=review_criteria,
        specifications=specifications,
        ci_context=ci_context,
        workflow_url=workflow_url,
    )
    validation_context = {
        "allowed_ci_runs": list(
            dict.fromkeys(
                item["url"]
                for item in ci_context
                if isinstance(item.get("url"), str)
                and item["url"].startswith("https://")
            )
        ),
        "changed_lines": [
            {"path": path, "side": side, "line": line}
            for path, side, line in sorted(_changed_diff_lines(diff))
        ],
    }
    return prompt, validation_context


def main() -> None:
    prompt, validation_context = prepare_prompt(
        repository=os.environ["GITHUB_REPOSITORY"],
        number=int(os.environ["PR_NUMBER"]),
        head_sha=os.environ["HEAD_SHA"],
        workflow_url=os.environ["WORKFLOW_URL"],
        review_criteria=Path("REVIEW.md").read_text(encoding="utf-8"),
    )
    prompt_path = Path(os.environ["RUNNER_TEMP"]) / "ai-review-prompt.txt"
    prompt_path.write_text(prompt, encoding="utf-8")
    (prompt_path.parent / "ai-review-validation-context.json").write_text(
        json.dumps(validation_context),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
