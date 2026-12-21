import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).parents[2]
MCP_CONFIG = ROOT / ".github" / "scripts" / "playwright-mcp.json"
RUN_AGENT = ROOT / ".github" / "scripts" / "run_ai_qa_agent.sh"


class QaInteractiveScriptTests(unittest.TestCase):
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

    def test_mcp_browser_isolated_and_limited_to_local_app(self) -> None:
        config = MCP_CONFIG.read_text()

        self.assertIn('"isolated": true', config)
        self.assertIn('"saveTrace": true', config)
        self.assertIn('"allowedOrigins": ["http://127.0.0.1:8080"]', config)
        self.assertIn("proxy-server=http://127.0.0.1:9", config)
        self.assertIn("proxy-bypass-list=<-loopback>;127.0.0.1:8080", config)

if __name__ == "__main__":
    unittest.main()
