import argparse
import subprocess
import sys
import time


_CONTAINER = "calendar-booking-qa"
_NETWORK = "calendar-booking-qa-network"
_HEALTH_URL = "http://127.0.0.1:8080/health"
_STARTUP_ATTEMPTS = 60


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("image")
    parser.add_argument("healthy_message")
    args = parser.parse_args(arguments)

    subprocess.run(
        [
            "docker",
            "run",
            "--detach",
            "--rm",
            "--name",
            _CONTAINER,
            "--network",
            _NETWORK,
            "--publish",
            "127.0.0.1:8080:8080",
            args.image,
        ],
        check=True,
    )

    for _ in range(_STARTUP_ATTEMPTS):
        health_check = subprocess.run(
            ["curl", "--fail", "--silent", _HEALTH_URL],
            stdout=subprocess.DEVNULL,
            check=False,
        )
        if health_check.returncode == 0:
            print(args.healthy_message)
            return

        container = subprocess.run(
            [
                "docker",
                "inspect",
                f"--format={{{{.State.Running}}}}",
                _CONTAINER,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if container.returncode != 0 or container.stdout.strip() != "true":
            subprocess.run(["docker", "logs", _CONTAINER], check=False)
            print(
                "The isolated application exited before becoming healthy",
                file=sys.stderr,
            )
            raise SystemExit(1)
        time.sleep(2)

    subprocess.run(["docker", "logs", _CONTAINER], check=False)
    print(
        "The isolated application did not become healthy within 120 seconds",
        file=sys.stderr,
    )
    raise SystemExit(1)


if __name__ == "__main__":
    main()
