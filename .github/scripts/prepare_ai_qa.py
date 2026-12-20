import json
import os
from pathlib import Path
from ai_qa import prepare_prompt


prompt, specification_found = prepare_prompt(
    repository=os.environ["GITHUB_REPOSITORY"],
    number=int(os.environ["PR_NUMBER"]),
    head_sha=os.environ["HEAD_SHA"],
    app_url=os.environ["APP_URL"],
    workflow_url=os.environ["WORKFLOW_URL"],
    review_criteria=Path(os.environ["REVIEW_PATH"]).read_text(encoding="utf-8"),
)
prompt_path = Path(os.environ["RUNNER_TEMP"]) / "ai-qa-prompt.txt"
prompt_path.write_text(prompt, encoding="utf-8")
(prompt_path.parent / "ai-qa-context.json").write_text(
    json.dumps({"specification_found": specification_found}), encoding="utf-8"
)
