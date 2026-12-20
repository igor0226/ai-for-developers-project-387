import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path


ROOT = Path(__file__).parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "ai-qa.yml"


class QaPublicationTests(unittest.TestCase):
    def test_only_current_head_is_commented_and_report_summary_is_preserved(self) -> None:
        workflow = WORKFLOW.read_text()
        publisher = workflow.split("  publish:", maxsplit=1)[1]
        run_script = textwrap.dedent(publisher.split("        run: |", maxsplit=1)[1])

        with tempfile.TemporaryDirectory() as temporary_directory:
            temporary = Path(temporary_directory)
            trusted_scripts = temporary / "trusted-tools" / ".github" / "scripts"
            trusted_scripts.mkdir(parents=True)
            for script_name in ("ai_qa_result.py", "ai_qa.py"):
                shutil.copy(ROOT / ".github" / "scripts" / script_name, trusted_scripts)
            bin_directory = temporary / "bin"
            bin_directory.mkdir()
            calls_path = temporary / "gh-calls"
            fake_gh = bin_directory / "gh"
            fake_gh.write_text(
                "#!/bin/sh\n"
                "if [ \"$1\" = api ]; then\n"
                "  printf '%s\\n' \"$CURRENT_HEAD_SHA\"\n"
                "else\n"
                "  printf '%s\\n' \"$*\" >> \"$GH_CALLS\"\n"
                "fi\n"
            )
            fake_gh.chmod(0o755)
            for index, (current_sha, report, job_result, expected_comment) in enumerate(
                (
                    ("a" * 40, "QA result summary", "success", True),
                    ("b" * 40, "QA result summary", "success", False),
                    ("a" * 40, "", "failure", True),
                )
            ):
                summary_path = temporary / f"summary-{index}"
                env = {
                    **os.environ,
                    "PATH": f"{bin_directory}:{os.environ['PATH']}",
                    "GH_TOKEN": "test-token",
                    "GH_REPO": "example/calendar",
                    "PR_NUMBER": "8",
                    "HEAD_SHA": "a" * 40,
                    "CURRENT_HEAD_SHA": current_sha,
                    "QA_JOB_RESULT": job_result,
                    "CLASSIFICATION": "passed",
                    "E2E_OUTCOME": "success",
                    "RESTART_OUTCOME": "success",
                    "AGENT_OUTCOME": "success",
                    "TRACE_PATHS": (
                        "qa-artifact/interactive-traces/trace.zip\n"
                        "test-results/booking/trace.zip"
                    ),
                    "REPORT": report,
                    "ARTIFACT_URL": "https://example.test/artifact",
                    "RUN_URL": "https://example.test/run",
                    "GITHUB_STEP_SUMMARY": str(summary_path),
                    "GH_CALLS": str(calls_path),
                }
                calls_path.unlink(missing_ok=True)

                subprocess.run(
                    ["bash", "-c", run_script],
                    check=True,
                    cwd=temporary,
                    env=env,
                    capture_output=True,
                    text=True,
                )

                calls = calls_path.read_text().splitlines() if calls_path.exists() else []
                self.assertEqual(bool(calls), expected_comment)
                summary = summary_path.read_text()
                if expected_comment:
                    self.assertIn("issue comment 8", calls[0])
                    self.assertIn(
                        "QA result summary" if report else "## AI QA result",
                        summary,
                    )
                else:
                    self.assertIn("publication skipped", summary)
                if not report:
                    publication = "\n".join(calls)
                    self.assertIn("## AI QA result", publication)
                    self.assertIn("- **Result:** `infra`", summary)
                    self.assertIn("a" * 40, summary)
                    self.assertIn("- **Deterministic E2E:** `success`", summary)
                    self.assertIn("https://example.test/artifact", summary)
                    self.assertIn("https://example.test/run", summary)
                    self.assertIn("Playwright trace included (2 trace file(s)).", summary)
                    self.assertIn("qa-artifact/interactive-traces/trace.zip", summary)
                    self.assertIn("test-results/booking/trace.zip", publication)
                    self.assertIn(
                        "This result is informational and does not block merging.",
                        summary,
                    )


if __name__ == "__main__":
    unittest.main()
