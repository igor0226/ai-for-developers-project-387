import os
import shutil
from pathlib import Path


def main() -> None:
    runner_temp = Path(os.environ["RUNNER_TEMP"])
    bin_directory = runner_temp / "review-readonly-bin"
    bin_directory.mkdir(parents=True, exist_ok=True)

    wrapper = Path(__file__).resolve().with_name("readonly_review_command.py")
    for program in ("gh", "git"):
        real_executable = shutil.which(program)
        if not real_executable:
            raise RuntimeError(f"Could not locate {program}")
        (bin_directory / program).symlink_to(wrapper)
        with Path(os.environ["GITHUB_ENV"]).open("a", encoding="utf-8") as env_file:
            env_file.write(f"REVIEW_REAL_{program.upper()}={real_executable}\n")

    with Path(os.environ["GITHUB_PATH"]).open("a", encoding="utf-8") as path_file:
        path_file.write(f"{bin_directory}\n")


if __name__ == "__main__":
    main()
