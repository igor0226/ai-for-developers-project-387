import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from ai_qa_result import (  # noqa: E402
    build_result,
    format_report,
)
from ai_qa import CALENDAR_SCENARIOS, parse_qa_result  # noqa: E402


HEAD_SHA = "0123456789abcdef0123456789abcdef01234567"


def valid_agent_result(*, failure: bool = False) -> dict[str, object]:
    return {
        "checked_sha": HEAD_SHA,
        "specification_status": "absent",
        "summary": "Calendar flows were observed.",
        "trace_paths": ["qa-artifact/interactive-traces/trace.zip"],
        "scenarios": [
            {
                "id": identifier,
                "status": "failed" if failure and identifier == "pr_feature" else "passed",
                "observation": f"Observed {identifier}.",
            }
            for identifier, _ in CALENDAR_SCENARIOS
        ],
    }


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

    def test_classifies_missing_model_credentials_as_infrastructure(self) -> None:
        result = build_result(
            head_sha=HEAD_SHA,
            setup_outcomes=["success"],
            e2e_outcome="success",
            restart_outcome="success",
            agent_outcome="infra",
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

    def test_records_all_scenarios_observations_and_interactive_trace(self) -> None:
        agent_report = parse_qa_result(
            json.dumps(valid_agent_result()),
            expected_sha=HEAD_SHA,
            specification_found=False,
        )
        with tempfile.TemporaryDirectory() as temporary_directory:
            interactive_results_dir = (
                Path(temporary_directory) / "qa-artifact" / "interactive-traces"
            )
            interactive_results_dir.mkdir(parents=True)
            (interactive_results_dir / "trace.zip").write_bytes(b"trace")
            result = build_result(
                head_sha=HEAD_SHA,
                setup_outcomes=["success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="success",
                agent_report=agent_report,
                results_dir=None,
                interactive_results_dir=interactive_results_dir,
            )

        self.assertEqual(result["classification"], "passed")
        self.assertEqual(result["agent_report"]["specification_status"], "absent")
        self.assertEqual(result["specification_status"], "absent")
        self.assertEqual(len(result["agent_report"]["scenarios"]), 7)
        self.assertEqual(
            result["traces"], ["qa-artifact/interactive-traces/trace.zip"]
        )

    def test_preserves_deterministic_and_interactive_traces_when_agent_fails(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            e2e_trace = root / "test-results" / "booking" / "trace.zip"
            interactive_trace = (
                root / "qa-artifact" / "interactive-traces" / "trace.zip"
            )
            e2e_trace.parent.mkdir(parents=True)
            interactive_trace.parent.mkdir(parents=True)
            e2e_trace.write_bytes(b"e2e trace")
            interactive_trace.write_bytes(b"interactive trace")

            result = build_result(
                head_sha=HEAD_SHA,
                setup_outcomes=["success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="failure",
                results_dir=e2e_trace.parents[1],
                interactive_results_dir=interactive_trace.parent,
            )

        self.assertEqual(result["classification"], "agent_failed")
        self.assertEqual(
            result["traces"],
            [
                "qa-artifact/interactive-traces/trace.zip",
                "test-results/booking/trace.zip",
            ],
        )

    def test_scenario_failure_is_informational_and_distinct_from_agent_failure(self) -> None:
        agent_report = parse_qa_result(
            json.dumps(valid_agent_result(failure=True)),
            expected_sha=HEAD_SHA,
            specification_found=False,
        )
        with tempfile.TemporaryDirectory() as temporary_directory:
            interactive_results_dir = (
                Path(temporary_directory) / "qa-artifact" / "interactive-traces"
            )
            interactive_results_dir.mkdir(parents=True)
            (interactive_results_dir / "trace.zip").write_bytes(b"trace")
            result = build_result(
                head_sha=HEAD_SHA,
                setup_outcomes=["success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="success",
                agent_report=agent_report,
                results_dir=None,
                interactive_results_dir=interactive_results_dir,
            )

        self.assertEqual(result["classification"], "scenario_failed")
        self.assertEqual(result["agent_report"]["scenarios"][-1]["status"], "failed")
        self.assertEqual(
            result["traces"], ["qa-artifact/interactive-traces/trace.zip"]
        )

    def test_rejects_agent_report_for_a_different_sha_or_missing_scenario(self) -> None:
        report = valid_agent_result()
        report["checked_sha"] = "f" * 40
        with self.assertRaisesRegex(ValueError, "checked head SHA"):
            parse_qa_result(
                json.dumps(report),
                expected_sha=HEAD_SHA,
                specification_found=False,
            )

        report = valid_agent_result()
        report["scenarios"] = report["scenarios"][:-1]
        with self.assertRaisesRegex(ValueError, "omitted required scenarios"):
            parse_qa_result(
                json.dumps(report),
                expected_sha=HEAD_SHA,
                specification_found=False,
            )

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

    def test_published_report_contains_scenario_observations_and_trace_evidence(self) -> None:
        agent_report = parse_qa_result(
            json.dumps(valid_agent_result()),
            expected_sha=HEAD_SHA,
            specification_found=False,
        )
        with tempfile.TemporaryDirectory() as temporary_directory:
            interactive_results_dir = (
                Path(temporary_directory) / "qa-artifact" / "interactive-traces"
            )
            interactive_results_dir.mkdir(parents=True)
            (interactive_results_dir / "trace.zip").write_bytes(b"trace")
            result = build_result(
                head_sha=HEAD_SHA,
                setup_outcomes=["success"],
                e2e_outcome="success",
                restart_outcome="success",
                agent_outcome="success",
                agent_report=agent_report,
                interactive_results_dir=interactive_results_dir,
            )
            report = format_report(
                result,
                artifact_url="https://github.com/example/repo/actions/runs/12/artifacts/34",
                run_url="https://github.com/example/repo/actions/runs/12",
            )

        self.assertIn("Feature-specific specification:** `absent`", report)
        self.assertIn("`guest_books`: **passed** — Observed guest_books.", report)
        self.assertIn("Playwright trace included (1 trace file(s)).", report)
        self.assertIn("qa-artifact/interactive-traces/trace.zip", report)

    def test_fallback_report_includes_traces_from_the_uploaded_artifact(self) -> None:
        result_script = Path(__file__).parents[1] / "scripts" / "ai_qa_result.py"
        trace_paths = (
            "qa-artifact/interactive-traces/trace.zip\n"
            "test-results/booking/trace.zip"
        )

        report = subprocess.run(
            [
                sys.executable,
                str(result_script),
                "--fallback-report",
                "--head-sha",
                HEAD_SHA,
                "--setup-outcomes",
                "failure",
                "--e2e-outcome",
                "failure",
                "--restart-outcome",
                "success",
                "--agent-outcome",
                "failure",
                "--artifact-url",
                "https://example.test/artifact",
                "--run-url",
                "https://example.test/run",
                "--trace-paths",
                trace_paths,
            ],
            check=True,
            capture_output=True,
            text=True,
        ).stdout

        self.assertIn("Playwright trace included (2 trace file(s)).", report)
        self.assertIn("qa-artifact/interactive-traces/trace.zip", report)
        self.assertIn("test-results/booking/trace.zip", report)
        self.assertNotIn("No Playwright trace was produced.", report)


if __name__ == "__main__":
    unittest.main()
