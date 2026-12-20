import json
import os
from pathlib import Path
from typing import Any


AGENT_CREATED_LABEL = "agent-created"
AGENT_CREATED_BODY_MARKER = "<!-- agent-created -->"
CATEGORY_LABELS = frozenset({"bug", "enhancement"})
STATE_LABELS = frozenset(
    {
        "needs-triage",
        "needs-info",
        "ready-for-agent",
        "ready-for-human",
        "wontfix",
    }
)


def issue_labels(issue: dict[str, Any]) -> set[str]:
    return {
        label["name"]
        for label in issue.get("labels", [])
        if isinstance(label, dict) and isinstance(label.get("name"), str)
    }


def evaluate_event(event: dict[str, Any]) -> dict[str, str]:
    issue = event.get("issue")
    if event.get("action") != "opened" or not isinstance(issue, dict):
        return {"eligible": "false"}

    if issue.get("pull_request"):
        return {"eligible": "false"}

    author = issue.get("user") or {}
    login = author.get("login", "")
    if author.get("type") == "Bot" or (
        isinstance(login, str) and login.endswith("[bot]")
    ):
        return {"eligible": "false"}

    labels = issue_labels(issue)
    body = issue.get("body") or ""
    if (
        AGENT_CREATED_LABEL in labels
        or AGENT_CREATED_BODY_MARKER in body
        or labels.intersection(STATE_LABELS)
    ):
        return {"eligible": "false"}

    existing_categories = labels.intersection(CATEGORY_LABELS)
    if len(existing_categories) > 1:
        return {"eligible": "false"}

    number = issue.get("number")
    if not isinstance(number, int) or number < 1:
        return {"eligible": "false"}

    return {
        "eligible": "true",
        "issue_number": str(number),
        "category": next(iter(existing_categories), ""),
    }


def main() -> None:
    with Path(os.environ["GITHUB_EVENT_PATH"]).open(encoding="utf-8") as event_file:
        event = json.load(event_file)

    outputs = evaluate_event(event)
    output_path = Path(os.environ["GITHUB_OUTPUT"])
    with output_path.open("a", encoding="utf-8") as output:
        for name, value in outputs.items():
            output.write(f"{name}={value}\n")

    if outputs["eligible"] == "true":
        print(f"Issue #{outputs['issue_number']} is eligible for automated triage.")
    else:
        print("Issue is not eligible for automated triage.")


if __name__ == "__main__":
    main()
