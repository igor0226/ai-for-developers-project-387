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


if __name__ == "__main__":
    unittest.main()
