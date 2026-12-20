import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "ai-qa.yml"
MCP_CONFIG = ROOT / ".github" / "scripts" / "playwright-mcp.json"
RUN_AGENT = ROOT / ".github" / "scripts" / "run_ai_qa_agent.sh"
RESULT_RUNNER = ROOT / ".github" / "scripts" / "run_ai_qa_result.sh"


class QaInteractiveWorkflowTests(unittest.TestCase):
    def test_interactive_agent_runs_after_clean_restart_in_fresh_context(self) -> None:
        workflow = WORKFLOW.read_text()

        self.assertIn("id: interactive-agent", workflow)
        self.assertIn("steps.clean-restart.outcome == 'success'", workflow)
        self.assertIn('test "$(git rev-parse HEAD)" = "$HEAD_SHA"', workflow)
        self.assertIn("path: trusted-tools", workflow)
        self.assertIn("needs.admission.outputs.base_sha", workflow)
        self.assertNotIn("github.event.pull_request.base.sha", workflow)
        self.assertIn("run_ai_qa_agent.sh", workflow)
        self.assertIn('"cwd": "${{ github.workspace }}/trusted-tools"', workflow)
        runner = RUN_AGENT.read_text()
        self.assertIn("opencode run --standalone --auto --archived", runner)
        self.assertIn("timeout --signal=INT --kill-after=20s 20m", runner)
        self.assertIn("OPENCODE_API_KEY: ${{ secrets.OPENCODE_API_KEY }}", workflow)
        self.assertNotIn("AI_REVIEW", workflow)
        self.assertIn("timeout-minutes: 30", workflow)

    def test_agent_report_is_written_to_the_parser_and_artifact_path(self) -> None:
        workflow = WORKFLOW.read_text()
        result_runner = RESULT_RUNNER.read_text()

        self.assertIn(
            '"$GITHUB_WORKSPACE/qa-artifact/interactive-agent-output.txt"',
            workflow,
        )
        self.assertIn(
            "--agent-report qa-artifact/interactive-agent-output.txt", result_runner
        )
        self.assertIn("path: |\n            qa-artifact/", workflow)

    def test_agent_output_is_saved_for_success_and_failure(self) -> None:
        for exit_code, expected_outcome in ((0, "success"), (23, "failure")):
            with self.subTest(exit_code=exit_code), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                bin_dir = root / "bin"
                bin_dir.mkdir()
                timeout = bin_dir / "timeout"
                timeout.write_text(
                    "#!/bin/sh\n"
                    "while [ \"$#\" -gt 0 ]; do\n"
                    "  case \"$1\" in --*) shift ;; *m|*s) shift ;; *) break ;; esac\n"
                    "done\n"
                    "exec \"$@\"\n"
                )
                timeout.chmod(0o755)
                opencode = bin_dir / "opencode"
                opencode.write_text(
                    f"#!/bin/sh\nprintf 'captured report\\n'\nexit {exit_code}\n"
                )
                opencode.chmod(0o755)
                prompt = root / "prompt.txt"
                prompt.write_text("Test prompt")
                report = root / "qa-artifact" / "interactive-agent-output.txt"
                output = root / "github-output"
                env = {
                    **os.environ,
                    "PATH": f"{bin_dir}:{os.environ['PATH']}",
                    "GITHUB_OUTPUT": str(output),
                }

                subprocess.run(
                    ["bash", str(RUN_AGENT), str(prompt), str(report), str(root / "session")],
                    check=True,
                    env=env,
                    capture_output=True,
                    text=True,
                )

                self.assertEqual(report.read_text(), "captured report\n")
                self.assertIn(f"outcome={expected_outcome}", output.read_text())

    def test_agent_has_only_local_playwright_tools_and_no_code_write_tools(self) -> None:
        workflow = WORKFLOW.read_text()
        config_start = workflow.index("OPENCODE_CONFIG_CONTENT:")
        config_end = workflow.index("RUNNER_TEMP:", config_start)
        config = workflow[config_start:config_end]

        self.assertIn('"action":"*","resource":"*","effect":"deny"', config)
        self.assertIn('"action":"playwright_browser_navigate"', config)
        self.assertIn('"action":"playwright_browser_click"', config)
        self.assertNotIn('"action":"read"', config)
        self.assertNotIn('"action":"shell"', config)
        self.assertIn('"action":"playwright_browser_run_code_unsafe"', config)
        self.assertIn('"effect":"deny"', config)
        self.assertIn("prepare_ai_qa.py", workflow)
        self.assertIn("pnpm exec playwright test --trace on", workflow)
        self.assertIn("--driver bridge --internal calendar-booking-qa-network", workflow)
        self.assertIn(
            '_NETWORK = "calendar-booking-qa-network"',
            (ROOT / ".github" / "scripts" / "start_qa_app.py").read_text(),
        )
        prompt = (ROOT / ".github" / "scripts" / "ai_qa.py").read_text()
        self.assertIn("browser_start_tracing", prompt)
        self.assertIn("browser_stop_tracing", prompt)

    def test_mcp_browser_isolated_and_limited_to_local_app(self) -> None:
        config = MCP_CONFIG.read_text()

        self.assertIn('"isolated": true', config)
        self.assertIn('"saveTrace": true', config)
        self.assertIn('"allowedOrigins": ["http://127.0.0.1:8080"]', config)
        self.assertIn("proxy-server=http://127.0.0.1:9", config)
        self.assertIn("proxy-bypass-list=<-loopback>;127.0.0.1:8080", config)

    def test_interactive_result_and_trace_are_uploaded_even_when_agent_fails(self) -> None:
        workflow = WORKFLOW.read_text()
        result_runner = RESULT_RUNNER.read_text()

        self.assertIn("if: always()", workflow)
        self.assertIn("qa-artifact/interactive-traces", workflow)
        self.assertIn("qa-artifact/interactive-result.json", result_runner)
        self.assertIn("retention-days: 30", workflow)
        self.assertIn("agent-report", result_runner)
        self.assertIn("steps.render-report.outputs.classification", workflow)
        self.assertIn(
            'output.write(f"agent_outcome=',
            (ROOT / ".github" / "scripts" / "ai_qa_result.py").read_text(),
        )
        self.assertIn("scenario_failed", (ROOT / ".github" / "scripts" / "ai_qa_result.py").read_text())
        formatter = (ROOT / ".github" / "scripts" / "ai_qa_result.py").read_text()
        self.assertIn("informational and does not block merging", formatter)


if __name__ == "__main__":
    unittest.main()
