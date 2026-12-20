import re


def linked_issue_numbers(
    title: str,
    body: str,
    repository: str,
) -> list[int]:
    """Find ordered, unique issue references belonging to the current repository."""
    text = f"{title}\n{body}"
    issue_numbers = [
        int(number)
        for number in re.findall(r"(?<![\w/])#([1-9]\d*)", text)
    ]
    issue_numbers.extend(
        int(number)
        for qualified_repository, number in re.findall(
            r"(?<![\w.-])([\w.-]+/[\w.-]+)#([1-9]\d*)", text
        )
        if qualified_repository.lower() == repository.lower()
    )
    issue_numbers.extend(
        int(number)
        for number in re.findall(
            rf"github\.com/{re.escape(repository)}/issues/([1-9]\d*)",
            text,
            flags=re.IGNORECASE,
        )
    )
    return list(dict.fromkeys(issue_numbers))
