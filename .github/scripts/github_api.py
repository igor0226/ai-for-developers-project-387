import subprocess


def gh_api(*arguments: str) -> str:
    result = subprocess.run(
        ["gh", "api", *arguments],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout
