import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from ai_qa_result import (  # noqa: E402
    build_result,
    format_report,
)


class QaResultTests(unittest.TestCase):
    def test_records_the_exact_head_sha_and_successful_trace(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            results_dir = Path(temporary_directory) / "test-results"
            trace = results_dir / "booking" / "trace.zip"
            trace.parent.mkdir(parents=True)
            trace.write_bytes(b"trace")

            result = build_result(
                head_sha="0123456789abcdef0123456789abcdef01234567",
                setup_outcomes=["success", "success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="not_run",
                results_dir=results_dir,
            )

        self.assertEqual(
            result["head_sha"], "0123456789abcdef0123456789abcdef01234567"
        )
        self.assertEqual(result["classification"], "passed")
        self.assertEqual(result["traces"], ["test-results/booking/trace.zip"])

    def test_classifies_runner_setup_errors_as_infrastructure(self) -> None:
        result = build_result(
            head_sha="0123456789abcdef0123456789abcdef01234567",
            setup_outcomes=["success", "failure"],
            e2e_outcome="skipped",
            restart_outcome="skipped",
            agent_outcome="not_run",
        )

        self.assertEqual(result["classification"], "infra")

    def test_classifies_agent_errors_separately_from_infrastructure(self) -> None:
        result = build_result(
            head_sha="0123456789abcdef0123456789abcdef01234567",
            setup_outcomes=["success"],
            e2e_outcome="success",
            restart_outcome="success",
            agent_outcome="failure",
        )

        self.assertEqual(result["classification"], "agent_failed")

    def test_reports_deterministic_e2e_failure_without_calling_it_infrastructure(self) -> None:
        result = build_result(
            head_sha="0123456789abcdef0123456789abcdef01234567",
            setup_outcomes=["success"],
            e2e_outcome="failure",
            restart_outcome="success",
            agent_outcome="not_run",
        )

        self.assertEqual(result["classification"], "e2e_failed")

    def test_rejects_a_sha_that_is_not_a_full_commit_id(self) -> None:
        with self.assertRaisesRegex(ValueError, "full head SHA"):
            build_result(
                head_sha="abc123",
                setup_outcomes=["success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="not_run",
            )

    def test_summary_links_the_artifact_and_run(self) -> None:
        result = {
            "head_sha": "0123456789abcdef0123456789abcdef01234567",
            "classification": "passed",
            "e2e_outcome": "success",
            "restart_outcome": "success",
            "agent_outcome": "not_run",
        }

        report = format_report(
            result,
            artifact_url="https://github.com/example/repo/actions/runs/12/artifacts/34",
            run_url="https://github.com/example/repo/actions/runs/12",
        )

        self.assertIn(result["head_sha"], report)
        self.assertIn(
            "https://github.com/example/repo/actions/runs/12/artifacts/34", report
        )
        self.assertIn("https://github.com/example/repo/actions/runs/12", report)


if __name__ == "__main__":
    unittest.main()
