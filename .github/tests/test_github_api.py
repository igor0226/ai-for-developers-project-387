import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

from github_api import gh_api  # noqa: E402


class GitHubApiTests(unittest.TestCase):
    def test_runs_gh_api_with_arguments_and_returns_stdout(self) -> None:
        with patch(
            "github_api.subprocess.run", return_value=Mock(stdout="response")
        ) as run:
            response = gh_api(
                "--method",
                "POST",
                "repos/example/calendar/issues/19/comments",
                "-f",
                "body=comment",
            )

        self.assertEqual(response, "response")
        run.assert_called_once_with(
            [
                "gh",
                "api",
                "--method",
                "POST",
                "repos/example/calendar/issues/19/comments",
                "-f",
                "body=comment",
            ],
            check=True,
            capture_output=True,
            text=True,
        )

    def test_includes_stderr_when_gh_api_fails(self) -> None:
        error = subprocess.CalledProcessError(
            1,
            ["gh", "api"],
            stderr="HTTP 403: Resource not accessible by integration\n",
        )
        with patch("github_api.subprocess.run", side_effect=error):
            with self.assertRaisesRegex(
                RuntimeError,
                "gh api failed: HTTP 403: Resource not accessible by integration",
            ):
                gh_api("repos/example/calendar/issues/19/comments")


if __name__ == "__main__":
    unittest.main()
