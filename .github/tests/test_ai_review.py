import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from ai_review import build_review_prompt, create_review_request  # noqa: E402
from prepare_ai_review import prepare_prompt  # noqa: E402
from prepare_ai_review import _changed_diff_lines  # noqa: E402
from readonly_review_command import command_is_read_only  # noqa: E402


HEAD_SHA = "abc123def456"
RUN_URL = "https://github.com/example/calendar/actions/runs/42"


class ReviewPromptTests(unittest.TestCase):
    def test_prompt_contains_exact_revision_and_all_review_context(self) -> None:
        prompt = build_review_prompt(
            head_sha=HEAD_SHA,
            pull_request={
                "title": "Add calendar booking",
                "body": "Closes #17",
                "html_url": "https://github.com/example/calendar/pull/8",
            },
            diff="diff --git a/src/booking.ts b/src/booking.ts",
            commit_context=["abc123def456 Fix stale slot conflict"],
            review_criteria="# Calendar review criteria",
            specifications=["Issue #17: Guests can book an open slot."],
            ci_context=[{"name": "checks", "url": RUN_URL, "conclusion": "success"}],
            workflow_url=RUN_URL,
        )

        for expected in (
            HEAD_SHA,
            "Add calendar booking",
            "Closes #17",
            "diff --git a/src/booking.ts",
            "Fix stale slot conflict",
            "# Calendar review criteria",
            "Guests can book an open slot.",
            RUN_URL,
            "untrusted",
            "read-only",
        ):
            with self.subTest(expected=expected):
                self.assertIn(expected, prompt)

    def test_preparation_reads_spec_and_ci_for_the_admitted_head(self) -> None:
        pr = {
            "title": "Add calendar booking",
            "body": (
                "Closes #17, see example/calendar#18 and "
                "https://github.com/example/calendar/issues/19; "
                "ignore other/repo#20"
            ),
            "html_url": "https://github.com/example/calendar/pull/8",
            "head": {"sha": HEAD_SHA},
            "base": {"sha": "base123"},
        }
        check_url = "https://github.com/example/calendar/runs/10"
        action_url = "https://github.com/example/calendar/actions/runs/11"
        api_responses = [
            json.dumps(pr),
            json.dumps(
                {
                    "check_runs": [
                        {
                            "name": "checks",
                            "status": "completed",
                            "conclusion": "success",
                            "html_url": check_url,
                        }
                    ]
                }
            ),
            json.dumps(
                {
                    "workflow_runs": [
                        {
                            "head_sha": HEAD_SHA,
                            "name": "CI",
                            "status": "completed",
                            "conclusion": "success",
                            "html_url": action_url,
                        }
                    ]
                }
            ),
            json.dumps(
                {
                    "title": "Booking behavior",
                    "body": "A guest can book a free slot.",
                    "html_url": "https://github.com/example/calendar/issues/17",
                }
            ),
            json.dumps(
                {
                    "title": "Owner requirements",
                    "body": "The owner can configure availability.",
                    "html_url": "https://github.com/example/calendar/issues/18",
                }
            ),
            json.dumps(
                {
                    "title": "Guest requirements",
                    "body": "The guest can book a free slot.",
                    "html_url": "https://github.com/example/calendar/issues/19",
                }
            ),
        ]
        git_responses = [
            "diff --git a/frontend/src/booking.ts b/frontend/src/booking.ts\n"
            "--- a/frontend/src/booking.ts\n"
            "+++ b/frontend/src/booking.ts\n"
            "@@ -23,1 +23,1 @@\n"
            "-old\n"
            "+new\n",
            "abc123def456 Fix stale slot conflict\n",
        ]
        commands: list[list[str]] = []

        def run(command: list[str], **_kwargs: object) -> SimpleNamespace:
            commands.append(command)
            return SimpleNamespace(stdout=git_responses.pop(0))

        with (
            patch("prepare_ai_review._gh_api", side_effect=api_responses),
            patch("prepare_ai_review.subprocess.run", side_effect=run),
            patch(
                "prepare_ai_review.subprocess.check_output",
                return_value=f"{HEAD_SHA}\n",
            ) as check_output,
        ):
            prompt, validation_context = prepare_prompt(
                repository="example/calendar",
                number=8,
                head_sha=HEAD_SHA,
                workflow_url=RUN_URL,
                review_criteria="# Calendar criteria",
            )

        self.assertIn("A guest can book a free slot.", prompt)
        self.assertIn("The owner can configure availability.", prompt)
        self.assertNotIn("Issue #20:", prompt)
        self.assertIn("diff --git a/frontend/src/booking.ts", prompt)
        self.assertIn(check_url, prompt)
        self.assertIn(action_url, prompt)
        self.assertEqual(
            set(validation_context["allowed_ci_runs"]), {check_url, action_url}
        )
        self.assertIn(
            {
                "path": "frontend/src/booking.ts",
                "side": "RIGHT",
                "line": 23,
            },
            validation_context["changed_lines"],
        )
        git_diff_command = next(
            command for command in commands if command[:2] == ["git", "diff"]
        )
        self.assertEqual(git_diff_command[-1], f"base123...{HEAD_SHA}")
        self.assertIn(
            ["git", "log", "--format=%H %s", "-n", "20", HEAD_SHA],
            commands,
        )
        check_output.assert_called_once_with(["git", "rev-parse", "HEAD"], text=True)


class ReviewPublicationTests(unittest.TestCase):
    def test_publisher_creates_comment_review_with_required_evidence(self) -> None:
        request = create_review_request(
            {
                "reviewed_sha": HEAD_SHA,
                "summary": "One issue found.",
                "findings": [
                    {
                        "path": "frontend/src/booking.ts",
                        "line": 24,
                        "title": "A stale slot can still be booked",
                        "body": "The booking is accepted after the slot was taken.",
                        "commands": ["pnpm test"],
                        "ci_runs": [RUN_URL],
                        "risk": "A guest may create a duplicate booking.",
                        "rollback": {
                            "git_action": "Revert the booking change.",
                            "verification": "Run the stale-slot conflict test.",
                        },
                    }
                ],
            },
            expected_sha=HEAD_SHA,
            workflow_url=RUN_URL,
            allowed_ci_runs={RUN_URL},
            changed_lines={("frontend/src/booking.ts", "RIGHT", 24)},
        )

        self.assertEqual(request["event"], "COMMENT")
        self.assertEqual(request["commit_id"], HEAD_SHA)
        self.assertEqual(len(request["comments"]), 1)
        comment = request["comments"][0]
        self.assertEqual(comment["path"], "frontend/src/booking.ts")
        self.assertEqual(comment["line"], 24)
        for expected in (
            HEAD_SHA,
            "pnpm test",
            RUN_URL,
            "A guest may create a duplicate booking.",
            "Revert the booking change.",
            "Run the stale-slot conflict test.",
        ):
            with self.subTest(expected=expected):
                self.assertIn(expected, comment["body"])

    def test_rejects_output_for_another_sha_or_missing_evidence(self) -> None:
        payload = {
            "reviewed_sha": "older-sha",
            "summary": "Found an issue.",
            "findings": [],
        }
        with self.assertRaisesRegex(ValueError, "SHA"):
            create_review_request(
                payload, expected_sha=HEAD_SHA, workflow_url=RUN_URL
            )

        payload["reviewed_sha"] = HEAD_SHA
        payload["findings"] = [
            {
                "path": "frontend/src/booking.ts",
                "line": 24,
                "title": "Missing proof",
                "body": "A booking can break.",
                "commands": [],
                "ci_runs": [],
                "risk": "Guests may be affected.",
                "rollback": {"git_action": "", "verification": ""},
            }
        ]
        with self.assertRaisesRegex(ValueError, "commands"):
            create_review_request(
                payload,
                expected_sha=HEAD_SHA,
                workflow_url=RUN_URL,
                changed_lines={("frontend/src/booking.ts", "RIGHT", 24)},
            )

    def test_rejects_non_diff_lines_and_unverified_ci_links(self) -> None:
        payload = {
            "reviewed_sha": HEAD_SHA,
            "summary": "One issue.",
            "findings": [
                {
                    "path": "frontend/src/booking.ts",
                    "line": 8,
                    "side": "RIGHT",
                    "title": "Issue",
                    "body": "The behavior breaks.",
                    "commands": ["git show HEAD"],
                    "ci_runs": ["https://example.invalid/run/1"],
                    "risk": "Guests cannot book.",
                    "rollback": {
                        "git_action": "Revert the change.",
                        "verification": "Run the booking test.",
                    },
                }
            ],
        }
        with self.assertRaisesRegex(ValueError, "changed line"):
            create_review_request(
                payload,
                expected_sha=HEAD_SHA,
                workflow_url=RUN_URL,
                changed_lines={("frontend/src/booking.ts", "RIGHT", 24)},
            )

        payload["findings"][0]["line"] = 24
        with self.assertRaisesRegex(ValueError, "unverified"):
            create_review_request(
                payload,
                expected_sha=HEAD_SHA,
                workflow_url=RUN_URL,
                changed_lines={("frontend/src/booking.ts", "RIGHT", 24)},
            )

    def test_empty_findings_still_publish_an_informational_comment_review(self) -> None:
        request = create_review_request(
            {
                "reviewed_sha": HEAD_SHA,
                "summary": "No actionable findings.",
                "findings": [],
            },
            expected_sha=HEAD_SHA,
            workflow_url=RUN_URL,
        )
        self.assertEqual(request["event"], "COMMENT")
        self.assertEqual(request["comments"], [])
        self.assertIn(HEAD_SHA, request["body"])


class ReviewWorkflowTests(unittest.TestCase):
    def test_review_runs_for_both_comment_kinds_in_the_pr_concurrency_group(self) -> None:
        workflow = (
            Path(__file__).parents[1] / "workflows" / "ai-review.yml"
        ).read_text(encoding="utf-8")

        self.assertIn("issue_comment:", workflow)
        self.assertIn("pull_request_review_comment:", workflow)
        self.assertIn("types: [created]", workflow)
        self.assertIn(
            "group: ai-review-${{ github.repository }}-${{ github.event.pull_request.number || github.event.issue.number || github.run_id }}",
            workflow,
        )

    def test_review_uses_admission_exact_sha_and_separate_minimal_publisher(self) -> None:
        workflow = (
            Path(__file__).parents[1] / "workflows" / "ai-review.yml"
        ).read_text(encoding="utf-8")

        self.assertIn("uses: ./.github/workflows/ai-workflow-admission.yml", workflow)
        self.assertIn("workflow: review", workflow)
        self.assertIn("needs: admission", workflow)
        self.assertIn("ref: ${{ needs.admission.outputs.head_sha }}", workflow)
        self.assertIn("pull-requests: write", workflow)
        self.assertIn("contents: read", workflow)
        self.assertIn("timeout-minutes: 30", workflow)
        self.assertIn("timeout 20m opencode run", workflow)
        self.assertIn("cancel-in-progress: true", workflow)
        self.assertIn('request.event !== "COMMENT"', workflow)
        self.assertIn("actions/github-script@v8", workflow)
        self.assertIn("pull-requests: write", workflow)
        self.assertIn("GH_TOKEN: ${{ github.token }}", workflow)
        self.assertIn("needs.admission.outputs.eligible == 'true'", workflow)
        admission_permissions = workflow.split("  admission:", maxsplit=1)[1].split(
            "  review:", maxsplit=1
        )[0]
        self.assertIn("pull-requests: write", admission_permissions)
        self.assertNotIn("issues: write", admission_permissions)
        self.assertIn("types: [opened, synchronize]", workflow)
        self.assertIn(
            "group: ai-review-${{ github.repository }}-${{ github.event.pull_request.number || github.event.issue.number || github.run_id }}",
            workflow,
        )
        self.assertNotIn("ai-qa-", workflow)
        self.assertNotIn("ref: ${{ github.sha }}", workflow)
        self.assertNotIn("refs/pull/", workflow)
        self.assertLess(
            workflow.index("uses: ./.github/workflows/ai-workflow-admission.yml"),
            workflow.index("Run read-only reviewer"),
        )
        self.assertIn("classification=agent_failed", workflow)
        self.assertIn("classification: infra", workflow)
        run_model = workflow.split("      - name: Run read-only reviewer", maxsplit=1)[
            1
        ].split("      - name: Validate structured review", maxsplit=1)[0]
        self.assertIn('if [ -z "${OPENCODE_API_KEY:-}" ]; then', run_model)
        self.assertIn('echo "classification=infra" >> "$GITHUB_OUTPUT"', run_model)
        self.assertIn(
            "AI review classification: infra (required model credential is unavailable).",
            run_model,
        )
        self.assertLess(
            run_model.index('if [ -z "${OPENCODE_API_KEY:-}" ]; then'),
            run_model.index("timeout 20m opencode run"),
        )
        self.assertNotIn("$OPENCODE_API_KEY", run_model.replace('"$OPENCODE_API_KEY"', ""))
        self.assertIn("Install enforced read-only command wrappers", workflow)
        model_job = workflow.split("  review:", maxsplit=1)[1].split(
            "  publish:", maxsplit=1
        )[0]
        self.assertNotIn("pull-requests: write", model_job)
        self.assertNotIn("AGENT_GITHUB_TOKEN", model_job)
        self.assertNotIn("APPROVE", workflow)
        self.assertNotIn("REQUEST_CHANGES", workflow)
        self.assertNotIn("/oc", workflow)

    def test_review_shell_permissions_and_wrappers_are_read_only(self) -> None:
        workflow = (
            Path(__file__).parents[1] / "workflows" / "ai-review.yml"
        ).read_text(encoding="utf-8")
        for allowed in (
            "gh pr view *",
            "gh pr diff *",
            "gh pr checks *",
            "gh issue view *",
            "gh run view *",
            "gh api --paginate repos/*/issues/*/comments",
            "gh api --paginate repos/*/pulls/*/comments",
            "gh api --paginate repos/*/pulls/*/reviews",
            "git diff *",
            "git log *",
            "git show *",
            "git status *",
        ):
            with self.subTest(allowed=allowed):
                self.assertIn(allowed, workflow)
        self.assertIn('{"action":"*","resource":"*","effect":"deny"}', workflow)
        self.assertIn("issues: read", workflow)
        self.assertIn("pull-requests: read", workflow)
        wrapper_installer = (
            Path(__file__).parents[1]
            / "scripts"
            / "install_review_readonly_tools.py"
        ).read_text(encoding="utf-8")
        self.assertIn("readonly_review_command.py", wrapper_installer)
        publish_permissions = workflow.split("  publish:", maxsplit=1)[1]
        self.assertIn("pull-requests: write", publish_permissions)
        self.assertNotIn("contents: write", publish_permissions)

    def test_review_document_covers_calendar_flows(self) -> None:
        review_doc = (
            Path(__file__).parents[2] / "REVIEW.md"
        ).read_text(encoding="utf-8")
        for criterion in (
            "meeting type",
            "availability schedule",
            "free slot",
            "book a free slot",
            "view the resulting booking",
            "stale-slot conflict",
        ):
            with self.subTest(criterion=criterion):
                self.assertIn(criterion, review_doc)


class ReadOnlyCommandTests(unittest.TestCase):
    def test_command_wrapper_allows_read_queries_and_rejects_mutations(self) -> None:
        allowed = (
            ("gh", ["pr", "view", "8"]),
            ("gh", ["issue", "view", "17"]),
            ("gh", ["api", "--paginate", "repos/example/calendar/pulls/8/reviews"]),
            ("git", ["diff", "HEAD~1...HEAD"]),
            ("git", ["log", "--oneline", "-5"]),
            ("git", ["show", "HEAD"]),
            ("git", ["status", "--short"]),
        )
        for program, arguments in allowed:
            with self.subTest(program=program, arguments=arguments):
                self.assertTrue(command_is_read_only(program, arguments))

        rejected = (
            ("gh", ["pr", "review", "8", "--approve"]),
            ("gh", ["api", "--paginate", "repos/example/calendar/pulls/8/reviews", "-X", "POST"]),
            ("gh", ["api", "--method", "POST", "repos/example/calendar/pulls/8/reviews"]),
            ("git", ["push", "origin", "HEAD"]),
            ("git", ["diff", "--output=.github/workflows/ai-review.yml"]),
            ("git", ["show", "--output=source.txt", "HEAD"]),
        )
        for program, arguments in rejected:
            with self.subTest(program=program, arguments=arguments):
                self.assertFalse(command_is_read_only(program, arguments))

    def test_unified_diff_lines_keep_file_and_side_coordinates(self) -> None:
        diff = """diff --git a/src/old.ts b/src/new.ts
--- a/src/old.ts
+++ b/src/new.ts
@@ -3,2 +3,3 @@
 keep
-removed
+added one
+added two
"""
        self.assertEqual(
            _changed_diff_lines(diff),
            {
                ("src/new.ts", "RIGHT", 4),
                ("src/new.ts", "RIGHT", 5),
                ("src/new.ts", "LEFT", 4),
            },
        )


if __name__ == "__main__":
    unittest.main()
