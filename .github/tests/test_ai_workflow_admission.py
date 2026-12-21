from concurrent.futures import ThreadPoolExecutor
import sys
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from ai_workflow_admission import (  # noqa: E402
    BUDGET_LIMITS,
    evaluate_request,
    reserve_attempt,
)
from opencode_gate import COMMAND_PATTERN, pull_request_number  # noqa: E402


REPOSITORY = "example/calendar"


def pull_request(
    *,
    number: int = 19,
    head_repository: str = REPOSITORY,
    author_association: str = "MEMBER",
    author_type: str = "User",
    head_sha: str = "abc123",
    base_sha: str = "base123",
) -> dict:
    return {
        "number": number,
        "author_association": author_association,
        "user": {"type": author_type, "login": "contributor"},
        "head": {
            "ref": "feature/calendar",
            "sha": head_sha,
            "repo": {"full_name": head_repository},
        },
        "base": {
            "sha": base_sha,
            "repo": {"full_name": REPOSITORY},
        },
    }


def comment_event(
    *,
    event_name: str = "issue_comment",
    body: str = "/ai-review",
    association: str = "MEMBER",
    user_type: str = "User",
    is_pull_request: bool = True,
) -> dict:
    event = {
        "action": "created",
        "comment": {
            "body": body,
            "author_association": association,
            "user": {"type": user_type, "login": "contributor"},
            "pull_request_url": (
                "https://api.github.com/repos/example/calendar/pulls/19"
            ),
        },
    }
    if event_name == "issue_comment":
        event["issue"] = {
            "number": 19,
            **(
                {"pull_request": {"url": "https://api.github.com/pulls/19"}}
                if is_pull_request
                else {}
            ),
        }
    else:
        event["pull_request"] = pull_request()
    return event


def write_comment(comments: list[dict], comment_id: int | None, body: str) -> None:
    for comment in comments:
        if comment.get("id") == comment_id:
            comment["body"] = body
            return
    next_id = (
        max((comment.get("id", 0) for comment in comments), default=0) + 1
    )
    comments.append({"id": next_id, "body": body})


class AdmissionTests(unittest.TestCase):
    def test_ai_qa_comment_admits_explicit_command_for_current_pr_sha(self) -> None:
        latest_pr = pull_request(head_sha="latest-head", base_sha="latest-base")
        event = comment_event(body="Please run QA\n/ai-qa")
        result = evaluate_request(
            "issue_comment", event, latest_pr, REPOSITORY, "qa"
        )
        self.assertEqual(
            result,
            {
                "eligible": "true",
                "number": "19",
                "head_ref": "feature/calendar",
                "head_sha": "latest-head",
                "base_sha": "latest-base",
            },
        )

        for body in ("I mentioned /ai-qa in passing", "Please run /ai-qa"):
            with self.subTest(body=body):
                event["comment"]["body"] = body
                self.assertEqual(
                    evaluate_request(
                        "issue_comment", event, latest_pr, REPOSITORY, "qa"
                    ),
                    {"eligible": "false"},
                )

    def test_ai_qa_comment_rejects_untrusted_actor_and_fork_pr(self) -> None:
        event = comment_event(body="/ai-qa", association="CONTRIBUTOR")
        self.assertEqual(
            evaluate_request(
                "issue_comment", event, pull_request(), REPOSITORY, "qa"
            ),
            {"eligible": "false"},
        )

        trusted_comment = comment_event(body="/ai-qa")
        fork_pr = pull_request(head_repository="contributor/calendar")
        self.assertEqual(
            evaluate_request(
                "issue_comment", trusted_comment, fork_pr, REPOSITORY, "qa"
            ),
            {"eligible": "false"},
        )

    def test_accepts_only_the_requested_explicit_command(self) -> None:
        review_event = comment_event(body="Please run /ai-review")
        self.assertEqual(
            evaluate_request(
                "issue_comment",
                review_event,
                pull_request(),
                REPOSITORY,
                "review",
            ),
            {"eligible": "false"},
        )

        review_event["comment"]["body"] = "Context first\n/ai-review"
        result = evaluate_request(
            "issue_comment", review_event, pull_request(), REPOSITORY, "review"
        )
        self.assertEqual(
            result,
            {
                "eligible": "true",
                "number": "19",
                "head_ref": "feature/calendar",
                "head_sha": "abc123",
                "base_sha": "base123",
            },
        )

        self.assertEqual(
            evaluate_request(
                "issue_comment",
                comment_event(body="/ai-qa"),
                pull_request(),
                REPOSITORY,
                "review",
            ),
            {"eligible": "false"},
        )

    def test_accepts_pr_and_review_comments_but_not_ordinary_issue_comments(self) -> None:
        review_comment = comment_event(
            event_name="pull_request_review_comment", body="/ai-qa"
        )
        self.assertEqual(
            evaluate_request(
                "pull_request_review_comment",
                review_comment,
                pull_request(),
                REPOSITORY,
                "qa",
            )["eligible"],
            "true",
        )
        self.assertEqual(
            evaluate_request(
                "issue_comment",
                comment_event(is_pull_request=False),
                pull_request(),
                REPOSITORY,
                "review",
            ),
            {"eligible": "false"},
        )

    def test_review_commands_use_the_current_pr_head_for_both_comment_types(self) -> None:
        current_pr = pull_request()
        current_pr["head"]["sha"] = "new-current-head"
        for event_name in ("issue_comment", "pull_request_review_comment"):
            with self.subTest(event_name=event_name):
                result = evaluate_request(
                    event_name,
                    comment_event(
                        event_name=event_name,
                        body="Please review this update.\n/ai-review",
                    ),
                    current_pr,
                    REPOSITORY,
                    "review",
                )
                self.assertEqual(
                    result,
                    {
                        "eligible": "true",
                        "number": "19",
                        "head_ref": "feature/calendar",
                        "head_sha": "new-current-head",
                        "base_sha": "base123",
                    },
                )

        for body in (
            "Please run /ai-review",
            "I mentioned /ai-review in passing",
            "/ai-qa",
        ):
            with self.subTest(body=body):
                self.assertEqual(
                    evaluate_request(
                        "issue_comment",
                        comment_event(body=body),
                        current_pr,
                        REPOSITORY,
                        "review",
                    ),
                    {"eligible": "false"},
                )

    def test_trusts_repository_roles_and_rejects_untrusted_actors(self) -> None:
        for association in ("OWNER", "MEMBER", "COLLABORATOR"):
            with self.subTest(association=association):
                event = comment_event(association=association)
                self.assertEqual(
                    evaluate_request(
                        "issue_comment", event, pull_request(), REPOSITORY, "review"
                    )["eligible"],
                    "true",
                )

        for association, user_type in (
            ("CONTRIBUTOR", "User"),
            ("MEMBER", "Bot"),
        ):
            with self.subTest(association=association, user_type=user_type):
                event = comment_event(association=association, user_type=user_type)
                self.assertEqual(
                    evaluate_request(
                        "issue_comment", event, pull_request(), REPOSITORY, "review"
                    ),
                    {"eligible": "false"},
                )

        bot_authored_pr = pull_request(author_type="Bot")
        self.assertEqual(
            evaluate_request(
                "pull_request",
                {"action": "opened", "pull_request": bot_authored_pr},
                bot_authored_pr,
                REPOSITORY,
                "review",
            ),
            {"eligible": "false"},
        )

        fork = pull_request(head_repository="contributor/calendar")
        self.assertEqual(
            evaluate_request(
                "issue_comment",
                comment_event(),
                fork,
                REPOSITORY,
                "review",
            ),
            {"eligible": "false"},
        )

    def test_accepts_only_opened_and_synchronize_pr_events(self) -> None:
        for action in ("opened", "synchronize"):
            with self.subTest(action=action):
                event = {"action": action, "pull_request": pull_request()}
                self.assertEqual(
                    evaluate_request(
                        "pull_request", event, pull_request(), REPOSITORY, "qa"
                    )["eligible"],
                    "true",
                )
        event["action"] = "closed"
        self.assertEqual(
            evaluate_request(
                "pull_request", event, pull_request(), REPOSITORY, "qa"
            ),
            {"eligible": "false"},
        )

    def test_existing_oc_command_gate_stays_unchanged(self) -> None:
        self.assertTrue(COMMAND_PATTERN.search("Please help\n/oc"))
        self.assertTrue(COMMAND_PATTERN.search("/opencode"))
        self.assertFalse(COMMAND_PATTERN.search("/ai-review"))
        self.assertTrue(COMMAND_PATTERN.search("I mentioned /oc in passing"))
        self.assertEqual(
            pull_request_number(
                {
                    "issue": {
                        "number": 19,
                        "pull_request": {"url": "https://api/pulls/19"},
                    }
                },
                False,
            ),
            19,
        )


class BudgetTests(unittest.TestCase):
    def test_review_and_qa_have_independent_persistent_budgets(self) -> None:
        self.assertEqual(BUDGET_LIMITS, {"review": 5, "qa": 3})
        comments: list[dict] = []

        def reserve(workflow: str) -> dict[str, int | bool]:
            return reserve_attempt(
                workflow,
                comments,
                lambda comment_id, body: write_comment(comments, comment_id, body),
            )

        self.assertTrue(reserve("review")["reserved"])
        self.assertTrue(reserve("qa")["reserved"])
        self.assertIn("ai-workflow-budget:review:used=1", comments[0]["body"])
        self.assertIn("ai-workflow-budget:qa:used=1", comments[1]["body"])
        self.assertTrue(reserve("review")["reserved"])
        self.assertIn("ai-workflow-budget:review:used=2", comments[0]["body"])

    def test_exhausted_budget_stops_without_writing_a_reservation(self) -> None:
        comments = [
            {"id": 1, "body": "<!-- ai-workflow-budget:qa:used=3 -->"}
        ]
        writes: list[str] = []
        result = reserve_attempt(
            "qa",
            comments,
            lambda _comment_id, body: writes.append(body),
        )
        self.assertEqual(result, {"reserved": False, "used": 3, "limit": 3})
        self.assertEqual(writes, [])

    def test_cancel_timeout_and_rerun_remain_charged_after_reservation(self) -> None:
        comments: list[dict] = []
        for expected_used, outcome in enumerate(
            ("cancelled", "timed out", "re-run"), start=1
        ):
            with self.subTest(outcome=outcome):
                result = reserve_attempt(
                    "qa",
                    comments,
                    lambda comment_id, body: write_comment(
                        comments, comment_id, body
                    ),
                )
                self.assertEqual(
                    result, {"reserved": True, "used": expected_used, "limit": 3}
                )
                self.assertIn(
                    f"ai-workflow-budget:qa:used={expected_used}",
                    comments[0]["body"],
                )

    def test_concurrent_reservations_respect_the_serialized_budget(self) -> None:
        comments: list[dict] = []
        workflow_lock = threading.Lock()

        def workflow_run(_: int) -> bool:
            # GitHub Actions applies the same per-workflow/per-PR concurrency group.
            with workflow_lock:
                result = reserve_attempt(
                    "qa",
                    comments,
                    lambda comment_id, body: write_comment(comments, comment_id, body),
                )
                return bool(result["reserved"])

        with ThreadPoolExecutor(max_workers=10) as executor:
            results = list(executor.map(workflow_run, range(10)))
        self.assertEqual(sum(results), 3)
        self.assertIn("ai-workflow-budget:qa:used=3", comments[0]["body"])

    def test_reusable_workflow_serializes_each_namespace_before_reservation(self) -> None:
        workflow = (
            Path(__file__).parents[1] / "workflows" / "ai-workflow-admission.yml"
        ).read_text(encoding="utf-8")
        self.assertIn(
            "group: ai-admission-${{ inputs.workflow }}-${{ github.repository }}-",
            workflow,
        )
        self.assertIn("cancel-in-progress: false", workflow)
        admission_permissions = workflow.split("  admission:", maxsplit=1)[1].split(
            "    outputs:", maxsplit=1
        )[0]
        self.assertIn("pull-requests: write", admission_permissions)
        self.assertNotIn("issues: write", admission_permissions)
        self.assertIn(
            "run: python3 .github/scripts/ai_workflow_admission.py", workflow
        )


if __name__ == "__main__":
    unittest.main()
