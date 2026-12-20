import os
import re
import shutil
import sys


_REPOSITORY = r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+"
_READ_ONLY_API_ENDPOINTS = (
    re.compile(rf"repos/{_REPOSITORY}/issues/[1-9]\d*/comments"),
    re.compile(rf"repos/{_REPOSITORY}/pulls/[1-9]\d*/comments"),
    re.compile(rf"repos/{_REPOSITORY}/pulls/[1-9]\d*/reviews"),
)


def command_is_read_only(program: str, arguments: list[str]) -> bool:
    if program == "gh":
        if len(arguments) >= 2 and arguments[:2] in (
            ["pr", "view"],
            ["pr", "diff"],
            ["pr", "checks"],
            ["issue", "view"],
            ["run", "view"],
        ):
            return True
        if (
            len(arguments) == 3
            and arguments[:2] == ["api", "--paginate"]
            and any(
                pattern.fullmatch(arguments[2])
                for pattern in _READ_ONLY_API_ENDPOINTS
            )
        ):
            return True
        return False

    if program != "git" or not arguments:
        return False
    subcommand = arguments[0]
    if subcommand not in {"diff", "log", "show", "status"}:
        return False
    if any(
        argument == "--output"
        or argument.startswith("--output=")
        or argument in {"--ext-diff", "--textconv"}
        or argument.startswith("--ext-diff=")
        or argument.startswith("--textconv=")
        for argument in arguments[1:]
    ):
        return False
    return True


def main() -> None:
    program = os.path.basename(sys.argv[0])
    arguments = sys.argv[1:]
    if program not in {"gh", "git"} or not command_is_read_only(program, arguments):
        print(f"blocked non-read-only reviewer command: {program}", file=sys.stderr)
        raise SystemExit(126)

    executable = os.environ.get(f"REVIEW_REAL_{program.upper()}")
    if not executable:
        executable = shutil.which(program)
    if not executable or os.path.realpath(executable) == os.path.realpath(sys.argv[0]):
        print(f"missing real {program} executable", file=sys.stderr)
        raise SystemExit(127)

    environment = os.environ.copy()
    if program == "git":
        environment["GIT_OPTIONAL_LOCKS"] = "0"
        arguments = [
            *arguments[:1],
            "--no-ext-diff",
            "--no-textconv",
            *arguments[1:],
        ]
    os.execve(executable, [executable, *arguments], environment)


if __name__ == "__main__":
    main()
