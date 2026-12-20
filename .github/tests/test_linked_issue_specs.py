import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from linked_issue_specs import linked_issue_specifications  # noqa: E402


class LinkedIssueSpecificationTests(unittest.TestCase):
    def test_fetches_and_formats_only_linked_issues_not_pull_requests(self) -> None:
        fetched: list[int] = []
        issues = {
            12: {
                "title": "Booking rules",
                "html_url": "https://github.com/example/calendar/issues/12",
                "body": "Guests can book open slots.",
            },
            13: {
                "title": "Another pull request",
                "pull_request": {"url": "https://api.github.com/pulls/13"},
            },
            14: {"title": "Empty issue", "html_url": "", "body": ""},
        }

        def fetch_issue(number: int) -> dict[str, object]:
            fetched.append(number)
            return issues[number]

        specifications = linked_issue_specifications(
            "Improve booking #12",
            "Also see example/calendar#13 and https://github.com/example/calendar/issues/14",
            "example/calendar",
            fetch_issue,
        )

        self.assertEqual(fetched, [12, 13, 14])
        self.assertEqual(
            specifications,
            [
                "Issue #12: Booking rules\n"
                "URL: https://github.com/example/calendar/issues/12\n"
                "Guests can book open slots.",
                "Issue #14: Empty issue\nURL: \n(empty description)",
            ],
        )


if __name__ == "__main__":
    unittest.main()
