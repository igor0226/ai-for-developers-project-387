import os
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).parents[2]
RUNNER = ROOT / ".github" / "scripts" / "run_ai_qa_result.sh"


class QaResultRunnerTests(unittest.TestCase):
    def test_both_stages_share_result_arguments_and_keep_distinct_outputs(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            temporary = Path(temporary_directory)
            bin_directory = temporary / "bin"
            bin_directory.mkdir()
            capture_path = temporary / "captured-arguments.json"
            fake_python = bin_directory / "python3"
            fake_python.write_text(
                "#!/bin/sh\n"
                "printf '%s\\n' \"$@\" > \"$CAPTURE_ARGUMENTS\"\n"
            )
            fake_python.chmod(0o755)
            environment = {
                **os.environ,
                "PATH": f"{bin_directory}:{os.environ['PATH']}",
                "CAPTURE_ARGUMENTS": str(capture_path),
                "HEAD_SHA": "a" * 40,
                "SETUP_OUTCOMES": "success,success",
                "E2E_OUTCOME": "success",
                "RESTART_OUTCOME": "success",
                "AGENT_OUTCOME": "success",
                "AGENT_ERROR": "",
                "SPECIFICATION_FOUND": "true",
                "ARTIFACT_URL": "https://example.test/artifact",
                "RUN_URL": "https://example.test/run",
                "GITHUB_OUTPUT": str(temporary / "github-output"),
            }

            arguments_by_mode: dict[str, list[str]] = {}
            for mode in ("result", "report"):
                subprocess.run(
                    ["bash", str(RUNNER), mode, "trusted/ai_qa_result.py"],
                    check=True,
                    env=environment,
                    capture_output=True,
                    text=True,
                )
                arguments_by_mode[mode] = capture_path.read_text().splitlines()

        result_arguments = arguments_by_mode["result"]
        report_arguments = arguments_by_mode["report"]
        common_options = {
            "--head-sha",
            "--setup-outcomes",
            "--e2e-outcome",
            "--restart-outcome",
            "--agent-outcome",
            "--agent-error",
            "--specification-found",
            "--agent-report",
            "--agent-result-output",
            "--interactive-results-dir",
            "--results-dir",
            "--output",
        }
        self.assertEqual(
            {argument for argument in result_arguments if argument.startswith("--")},
            common_options,
        )
        self.assertEqual(
            [argument for argument in result_arguments if argument.startswith("--")],
            [argument for argument in report_arguments if argument.startswith("--")][
                : len(common_options)
            ],
        )
        self.assertEqual(result_arguments, report_arguments[: len(result_arguments)])
        self.assertIn("--artifact-url", report_arguments)
        self.assertIn("--run-url", report_arguments)
        self.assertIn("--github-output", report_arguments)
        self.assertNotIn("--artifact-url", result_arguments)
        self.assertTrue(
            any(argument.endswith("ai_qa_result.py") for argument in result_arguments)
        )


if __name__ == "__main__":
    unittest.main()
