import subprocess


def gh_api(*arguments: str) -> str:
    try:
        result = subprocess.run(
            ["gh", "api", *arguments],
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as error:
        details = error.stderr.strip() or str(error)
        raise RuntimeError(f"gh api failed: {details}") from error

    return result.stdout
