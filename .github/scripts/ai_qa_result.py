import argparse
import json
import re
from pathlib import Path
from typing import Any, Sequence
from uuid import uuid4


_FULL_SHA = re.compile(r"[0-9a-f]{40}")
_SUCCESSFUL_AGENT_OUTCOMES = frozenset({"success", "not_run", "skipped"})


def build_result(
    *,
    head_sha: str,
    setup_outcomes: Sequence[str],
    e2e_outcome: str,
    restart_outcome: str,
    agent_outcome: str,
    results_dir: Path | None = None,
) -> dict[str, Any]:
    if not _FULL_SHA.fullmatch(head_sha):
        raise ValueError("Expected a full head SHA (40 lowercase hexadecimal characters)")

    if any(outcome != "success" for outcome in setup_outcomes) or restart_outcome not in {
        "success",
        "not_run",
        "skipped",
    }:
        classification = "infra"
    elif agent_outcome not in _SUCCESSFUL_AGENT_OUTCOMES:
        classification = "agent_failed"
    elif e2e_outcome != "success":
        classification = "e2e_failed"
    else:
        classification = "passed"

    traces: list[str] = []
    if results_dir is not None and results_dir.exists():
        traces = sorted(
            (Path(results_dir.name) / path.relative_to(results_dir)).as_posix()
            for path in results_dir.rglob("trace.zip")
            if path.is_file()
        )

    return {
        "head_sha": head_sha,
        "classification": classification,
        "e2e_outcome": e2e_outcome,
        "restart_outcome": restart_outcome,
        "agent_outcome": agent_outcome,
        "traces": traces,
    }


def format_report(
    result: dict[str, Any],
    *,
    artifact_url: str,
    run_url: str,
) -> str:
    traces = result.get("traces", [])
    trace_summary = (
        f"Playwright trace included ({len(traces)} trace file(s))."
        if traces
        else "No Playwright trace was produced."
    )
    return "\n".join(
        [
            "## AI QA result",
            "",
            f"- **Result:** `{result['classification']}`",
            f"- **Checked head SHA:** `{result['head_sha']}`",
            f"- **Deterministic E2E:** `{result['e2e_outcome']}`",
            f"- **Clean application restart:** `{result['restart_outcome']}`",
            f"- **Interactive agent:** `{result['agent_outcome']}`",
            f"- **Evidence:** {trace_summary}",
            (
                f"- **Artifact:** [Download QA evidence]({artifact_url})"
                if artifact_url
                else "- **Artifact:** unavailable"
            ),
            f"- **Workflow run:** [Open workflow run]({run_url})",
            "",
            "This result is informational and does not block merging.",
        ]
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--head-sha", required=True)
    parser.add_argument("--setup-outcomes", required=True)
    parser.add_argument("--e2e-outcome", required=True)
    parser.add_argument("--restart-outcome", required=True)
    parser.add_argument("--agent-outcome", default="not_run")
    parser.add_argument("--results-dir", type=Path, default=Path("test-results"))
    parser.add_argument("--output", type=Path, default=Path("qa-artifact/result.json"))
    parser.add_argument("--artifact-url")
    parser.add_argument("--run-url")
    parser.add_argument("--github-output", type=Path)
    parser.add_argument("--github-step-summary", type=Path)
    args = parser.parse_args()

    result = build_result(
        head_sha=args.head_sha,
        setup_outcomes=args.setup_outcomes.split(","),
        e2e_outcome=args.e2e_outcome,
        restart_outcome=args.restart_outcome,
        agent_outcome=args.agent_outcome,
        results_dir=args.results_dir,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(f"{json.dumps(result, indent=2)}\n")
    print(f"classification={result['classification']}")
    print(f"e2e_outcome={result['e2e_outcome']}")
    print(f"restart_outcome={result['restart_outcome']}")

    if args.artifact_url is not None and args.run_url is not None:
        report = format_report(
            result,
            artifact_url=args.artifact_url,
            run_url=args.run_url,
        )
        if args.github_step_summary is not None:
            with args.github_step_summary.open("a") as summary:
                summary.write(f"{report}\n")
        if args.github_output is not None:
            delimiter = f"AI_QA_REPORT_{uuid4().hex}"
            with args.github_output.open("a") as output:
                output.write(f"report<<{delimiter}\n{report}\n{delimiter}\n")


if __name__ == "__main__":
    main()
