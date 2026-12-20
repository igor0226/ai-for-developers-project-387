from collections.abc import Callable
from typing import Any

from issue_references import linked_issue_numbers


def linked_issue_specifications(
    title: str,
    body: str,
    repository: str,
    fetch_issue: Callable[[int], dict[str, Any]],
) -> list[str]:
    specifications: list[str] = []
    for issue_number in linked_issue_numbers(title, body, repository):
        issue = fetch_issue(issue_number)
        if "pull_request" not in issue:
            specifications.append(
                f"Issue #{issue_number}: {issue.get('title', '')}\n"
                f"URL: {issue.get('html_url', '')}\n"
                f"{issue.get('body', '') or '(empty description)'}"
            )
    return specifications
