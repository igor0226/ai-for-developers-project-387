import unittest
from pathlib import Path


ROOT = Path(__file__).parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "ai-qa.yml"


class QaWorkflowTests(unittest.TestCase):
    def test_explicit_qa_comments_use_the_shared_admission_and_budget(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("issue_comment:", workflow)
        self.assertIn("pull_request_review_comment:", workflow)
        self.assertIn("types: [created]", workflow)
        self.assertIn("workflow: qa", workflow)
        self.assertIn("uses: ./.github/workflows/ai-workflow-admission.yml", workflow)

    def test_qa_is_admitted_by_its_own_budget_before_running(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("pull_request:", workflow)
        self.assertIn("types: [opened, synchronize]", workflow)
        self.assertIn("uses: ./.github/workflows/ai-workflow-admission.yml", workflow)
        self.assertIn("workflow: qa", workflow)
        self.assertIn("needs: admission", workflow)
        self.assertIn("needs.admission.outputs.eligible == 'true'", workflow)
        admission_permissions = workflow.split("  admission:", maxsplit=1)[1].split(
            "  qa:", maxsplit=1
        )[0]
        self.assertIn("pull-requests: write", admission_permissions)
        self.assertNotIn("issues: write", admission_permissions)

    def test_checks_out_the_admitted_head_sha_not_the_pull_request_merge_ref(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("ref: ${{ needs.admission.outputs.head_sha }}", workflow)
        self.assertIn("ai-qa-${{ github.repository }}-", workflow)
        self.assertIn("cancel-in-progress: true", workflow)

    def test_trusted_qa_tools_use_the_admitted_current_pull_request_base(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("ref: ${{ needs.admission.outputs.base_sha }}", workflow)
        self.assertNotIn("ref: ${{ github.event.pull_request.base.sha }}", workflow)

    def test_e2e_trace_and_result_artifact_are_retained_even_on_failure(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("pnpm exec playwright test --trace on", workflow)
        self.assertIn("if: always()", workflow)
        self.assertIn("actions/upload-artifact@v6", workflow)
        self.assertIn("retention-days: 30", workflow)
        self.assertIn("test-results", workflow)
        self.assertEqual(workflow.count("start_qa_app.py"), 2)
        self.assertIn("Restart the application with clean in-memory state", workflow)
        self.assertIn(
            "if: always() && steps.initial-app.outcome == 'success'", workflow
        )
        self.assertLess(
            workflow.index("Run deterministic booking and stale-slot E2E"),
            workflow.index("Restart the application with clean in-memory state"),
        )
        self.assertIn("OPENCODE_API_KEY: ${{ secrets.OPENCODE_API_KEY }}", workflow)
        self.assertNotIn("MAPBOX", workflow)
        self.assertNotIn("secrets.GITHUB_TOKEN", workflow)
        self.assertNotIn("--mount", workflow)
        self.assertNotIn("--volume", workflow)

    def test_qa_is_bounded_and_reports_are_informational(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("timeout-minutes: 30", workflow)
        self.assertIn("issues: write", workflow)
        self.assertIn("pull-requests: write", workflow)
        self.assertIn("continue-on-error: true", workflow)
        self.assertIn("GITHUB_STEP_SUMMARY", workflow)
        self.assertIn("gh issue comment", workflow)
        self.assertIn("needs.qa.result != 'cancelled'", workflow)

    def test_publication_checks_the_current_head_and_keeps_qa_concurrency_independent(
        self,
    ) -> None:
        workflow = WORKFLOW.read_text()
        publisher = workflow.split("  publish:", maxsplit=1)[1]
        guard = publisher.index('gh api "repos/$GH_REPO/pulls/$PR_NUMBER"')
        comment = publisher.index("gh issue comment")

        self.assertLess(guard, comment)
        self.assertIn("ai-qa-${{ github.repository }}-${{ needs.admission.outputs.number }}", workflow)
        self.assertNotIn("ai-review-", workflow)

    def test_result_and_report_use_the_shared_result_runner(self) -> None:
        workflow = WORKFLOW.read_text()
        qa_job = workflow.split("  publish:", maxsplit=1)[0]

        self.assertIn("run_ai_qa_result.sh result", workflow)
        self.assertIn("run_ai_qa_result.sh report", workflow)
        self.assertIn("traces: ${{ steps.result.outputs.traces }}", workflow)
        self.assertIn("TRACE_PATHS: ${{ needs.qa.outputs.traces }}", workflow)
        self.assertIn('--trace-paths "$TRACE_PATHS"', workflow)
        self.assertNotIn(
            "python3 trusted-tools/.github/scripts/ai_qa_result.py",
            qa_job,
        )

    def test_publication_fallback_uses_the_shared_report_formatter(self) -> None:
        workflow = WORKFLOW.read_text()
        publisher = workflow.split("  publish:", maxsplit=1)[1]

        self.assertIn("needs.qa.outputs.report == ''", publisher)
        self.assertIn("ref: ${{ needs.admission.outputs.base_sha }}", publisher)
        self.assertIn("trusted-tools/.github/scripts/ai_qa_result.py", publisher)
        self.assertIn("--fallback-report", publisher)
        self.assertNotIn("## AI QA result", publisher)


if __name__ == "__main__":
    unittest.main()
