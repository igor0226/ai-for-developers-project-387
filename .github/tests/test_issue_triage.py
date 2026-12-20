import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from apply_issue_triage import (  # noqa: E402
    render_needs_info_comment,
    should_skip_current_issue,
    validate_result,
)
from issue_triage_gate import evaluate_event  # noqa: E402


def opened_event(
    *,
    labels: list[str] | None = None,
    author_type: str = "User",
    author_login: str = "reporter",
    action: str = "opened",
    pull_request: bool = False,
) -> dict:
    issue = {
        "number": 12,
        "labels": [{"name": label} for label in labels or []],
        "user": {"type": author_type, "login": author_login},
    }
    if pull_request:
        issue["pull_request"] = {
            "url": "https://api.github.com/repos/example/repo/pulls/12"
        }
    return {"action": action, "issue": issue}


class IssueTriageGateTests(unittest.TestCase):
    def test_accepts_untriaged_issue(self) -> None:
        result = evaluate_event(opened_event())
        self.assertEqual(
            result,
            {"eligible": "true", "issue_number": "12", "category": ""},
        )

    def test_preserves_existing_category(self) -> None:
        result = evaluate_event(opened_event(labels=["bug"]))
        self.assertEqual(result["category"], "bug")

    def test_skips_agent_created_issues(self) -> None:
        self.assertEqual(
            evaluate_event(opened_event(labels=["agent-created"])),
            {"eligible": "false"},
        )
        event = opened_event()
        event["issue"]["body"] = "Ticket body\n\n<!-- agent-created -->"
        self.assertEqual(evaluate_event(event), {"eligible": "false"})

    def test_skips_issues_with_any_existing_state(self) -> None:
        for label in (
            "needs-triage",
            "needs-info",
            "ready-for-agent",
            "ready-for-human",
            "wontfix",
        ):
            with self.subTest(label=label):
                self.assertEqual(
                    evaluate_event(opened_event(labels=[label])),
                    {"eligible": "false"},
                )

    def test_skips_bot_authors(self) -> None:
        self.assertEqual(
            evaluate_event(opened_event(author_type="Bot")),
            {"eligible": "false"},
        )
        self.assertEqual(
            evaluate_event(opened_event(author_login="automation[bot]")),
            {"eligible": "false"},
        )

    def test_skips_non_opened_events_pull_requests_and_conflicting_categories(self) -> None:
        cases = (
            opened_event(action="edited"),
            opened_event(pull_request=True),
            opened_event(labels=["bug", "enhancement"]),
        )
        for event in cases:
            with self.subTest(event=event):
                self.assertEqual(evaluate_event(event), {"eligible": "false"})


class IssueTriageResultTests(unittest.TestCase):
    def test_accepts_needs_info_with_actionable_questions(self) -> None:
        result = {
            "category": "bug",
            "state": "needs-info",
            "established": ["The booking page returns an error."],
            "questions": ["What steps reproduce this on the booking page?"],
        }
        self.assertEqual(validate_result(json.dumps(result)), result)

    def test_accepts_needs_triage_without_questions(self) -> None:
        result = {
            "category": "enhancement",
            "state": "needs-triage",
            "established": [],
            "questions": [],
        }
        self.assertEqual(validate_result(json.dumps(result)), result)

    def test_preserves_locked_category(self) -> None:
        result = {
            "category": "bug",
            "state": "needs-triage",
            "established": [],
            "questions": [],
        }
        with self.assertRaisesRegex(ValueError, "changed the existing category"):
            validate_result(json.dumps(result), locked_category="enhancement")

    def test_rejects_unsupported_states_and_inconsistent_questions(self) -> None:
        for state, questions in (
            ("ready-for-agent", []),
            ("wontfix", []),
            ("needs-info", []),
            ("needs-triage", ["What version are you using?"]),
        ):
            result = {
                "category": "bug",
                "state": state,
                "established": [],
                "questions": questions,
            }
            with self.subTest(state=state, questions=questions):
                with self.assertRaises(ValueError):
                    validate_result(json.dumps(result))

    def test_rejects_unexpected_result_properties(self) -> None:
        result = {
            "category": "bug",
            "state": "needs-triage",
            "established": [],
            "questions": [],
            "close_issue": True,
        }
        with self.assertRaisesRegex(ValueError, "exactly the required"):
            validate_result(json.dumps(result))

    def test_rejects_non_string_category_or_state(self) -> None:
        for field in ("category", "state"):
            result = {
                "category": "bug",
                "state": "needs-triage",
                "established": [],
                "questions": [],
            }
            result[field] = []
            with self.subTest(field=field):
                with self.assertRaises(ValueError):
                    validate_result(json.dumps(result))

    def test_renders_disclaimer_and_deduplication_marker(self) -> None:
        comment = render_needs_info_comment(
            {
                "established": [],
                "questions": ["What browser are you using?"],
            }
        )
        self.assertTrue(comment.startswith("> *This was generated by AI during triage.*"))
        self.assertIn("What we still need from you:", comment)
        self.assertIn("<!-- ai-triage:automated -->", comment)

    def test_current_issue_with_marker_or_state_is_skipped(self) -> None:
        self.assertTrue(
            should_skip_current_issue(
                {"state": "open", "labels": [{"name": "agent-created"}]}
            )
        )
        self.assertTrue(
            should_skip_current_issue(
                {
                    "state": "open",
                    "labels": [],
                    "body": "Ticket body\n<!-- agent-created -->",
                }
            )
        )
        self.assertTrue(
            should_skip_current_issue(
                {"state": "open", "labels": [{"name": "needs-info"}]}
            )
        )
        self.assertFalse(should_skip_current_issue({"state": "open", "labels": []}))


if __name__ == "__main__":
    unittest.main()
