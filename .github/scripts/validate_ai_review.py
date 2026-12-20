import json
import os
from pathlib import Path

from ai_review import create_review_request, parse_review_output


def main() -> None:
    runner_temp = Path(os.environ["RUNNER_TEMP"])
    raw_output = (runner_temp / "ai-review-raw.json").read_text(encoding="utf-8")
    payload = parse_review_output(raw_output)
    validation_context = json.loads(
        (runner_temp / "ai-review-validation-context.json").read_text(
            encoding="utf-8"
        )
    )
    changed_lines = {
        (item["path"], item["side"], item["line"])
        for item in validation_context["changed_lines"]
    }
    request = create_review_request(
        payload,
        expected_sha=os.environ["HEAD_SHA"],
        workflow_url=os.environ["WORKFLOW_URL"],
        allowed_ci_runs=set(validation_context["allowed_ci_runs"]),
        changed_lines=changed_lines,
    )
    (runner_temp / "ai-review-request.json").write_text(
        json.dumps(request, ensure_ascii=False),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
