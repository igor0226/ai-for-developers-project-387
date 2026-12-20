import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))

import start_qa_app  # noqa: E402


class StartQaAppTests(unittest.TestCase):
    def test_starts_the_isolated_container_and_waits_for_health(self) -> None:
        with (
            patch(
                "start_qa_app.subprocess.run",
                side_effect=[
                    SimpleNamespace(returncode=0, stdout=""),
                    SimpleNamespace(returncode=0, stdout=""),
                ],
            ) as run,
            patch("start_qa_app.time.sleep") as sleep,
        ):
            start_qa_app.main(
                ["calendar-booking-qa:head-sha", "The clean instance is healthy"]
            )

        self.assertEqual(
            run.call_args_list,
            [
                call(
                    [
                        "docker",
                        "run",
                        "--detach",
                        "--rm",
                        "--name",
                        "calendar-booking-qa",
                        "--network",
                        "calendar-booking-qa-network",
                        "--publish",
                        "127.0.0.1:8080:8080",
                        "calendar-booking-qa:head-sha",
                    ],
                    check=True,
                ),
                call(
                    ["curl", "--fail", "--silent", "http://127.0.0.1:8080/health"],
                    stdout=start_qa_app.subprocess.DEVNULL,
                    check=False,
                ),
            ],
        )
        sleep.assert_not_called()

    def test_stops_waiting_and_logs_when_the_container_exits_unhealthy(self) -> None:
        with (
            patch(
                "start_qa_app.subprocess.run",
                side_effect=[
                    SimpleNamespace(returncode=0, stdout=""),
                    SimpleNamespace(returncode=22, stdout=""),
                    SimpleNamespace(returncode=0, stdout="false"),
                    SimpleNamespace(returncode=0, stdout="container logs"),
                ],
            ) as run,
            patch("start_qa_app.time.sleep") as sleep,
            self.assertRaises(SystemExit) as error,
        ):
            start_qa_app.main(["calendar-booking-qa:head-sha", "healthy"])

        self.assertEqual(error.exception.code, 1)
        self.assertEqual(
            run.call_args_list[-1].args[0],
            ["docker", "logs", "calendar-booking-qa"],
        )
        sleep.assert_not_called()


if __name__ == "__main__":
    unittest.main()
