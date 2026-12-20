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
    interactive_results_dir: Path | None = None,
    agent_report: dict[str, Any] | None = None,
    agent_error: str | None = None,
    specification_found: bool = False,
) -> dict[str, Any]:
    if not _FULL_SHA.fullmatch(head_sha):
        raise ValueError("Expected a full head SHA (40 lowercase hexadecimal characters)")

    if any(outcome != "success" for outcome in setup_outcomes) or restart_outcome not in {
        "success",
        "not_run",
        "skipped",
    } or agent_outcome == "infra":
        classification = "infra"
    elif agent_outcome not in _SUCCESSFUL_AGENT_OUTCOMES:
        classification = "agent_failed"
    elif e2e_outcome != "success":
        classification = "e2e_failed"
    elif agent_report is not None and any(
        scenario["status"] != "passed"
        for scenario in agent_report["scenarios"]
    ):
        classification = "scenario_failed"
    else:
        classification = "passed"

    traces: list[str] = []
    for evidence_dir in (results_dir, interactive_results_dir):
        if evidence_dir is None or not evidence_dir.exists():
            continue
        try:
            artifact_prefix = evidence_dir.relative_to(Path.cwd())
        except ValueError:
            parts = evidence_dir.parts
            known_root = next(
                (
                    index
                    for index, part in enumerate(parts)
                    if part in {"qa-artifact", "test-results"}
                ),
                len(parts) - 1,
            )
            artifact_prefix = Path(*parts[known_root:])
        traces.extend(
            (artifact_prefix / path.relative_to(evidence_dir)).as_posix()
            for path in evidence_dir.rglob("trace.zip")
            if path.is_file()
        )

    return {
        "head_sha": head_sha,
        "classification": classification,
        "e2e_outcome": e2e_outcome,
        "restart_outcome": restart_outcome,
        "agent_outcome": agent_outcome,
        "specification_status": "found" if specification_found else "absent",
        "agent_report": agent_report,
        "agent_error": agent_error,
        "traces": sorted(set(traces)),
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
    agent_report = result.get("agent_report")
    if isinstance(agent_report, dict):
        scenario_summary = "\n".join(
            f"- `{scenario['id']}`: **{scenario['status']}** — "
            f"{scenario['observation']}"
            for scenario in agent_report["scenarios"]
        )
        agent_summary = (
            f"- **Interactive observations:** {agent_report['summary']}\n"
            f"- **Scenarios:**\n{scenario_summary}"
        )
    else:
        agent_summary = (
            f"- **Interactive agent:** `{result['agent_outcome']}`"
            + (
                f" — {result['agent_error']}"
                if result.get("agent_error")
                else ""
            )
        )
    return "\n".join(
        [
            "## AI QA result",
            "",
            f"- **Result:** `{result['classification']}`",
            f"- **Checked head SHA:** `{result['head_sha']}`",
            f"- **Deterministic E2E:** `{result['e2e_outcome']}`",
            f"- **Clean application restart:** `{result['restart_outcome']}`",
            f"- **Feature-specific specification:** `{result.get('specification_status', 'absent')}`",
            agent_summary,
            f"- **Evidence:** {trace_summary}",
            (
                "- **Trace files:**\n"
                + "\n".join(f"  - `{path}`" for path in traces)
                if traces
                else ""
            ),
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
    parser.add_argument("--agent-error", default="")
    parser.add_argument("--results-dir", type=Path, default=Path("test-results"))
    parser.add_argument(
        "--interactive-results-dir",
        type=Path,
        default=Path("qa-artifact/interactive-traces"),
    )
    parser.add_argument(
        "--agent-report",
        type=Path,
        default=Path("qa-artifact/interactive-result.json"),
    )
    parser.add_argument(
        "--agent-result-output",
        type=Path,
        default=Path("qa-artifact/interactive-result.json"),
    )
    parser.add_argument(
        "--specification-found", choices=("true", "false"), default="false"
    )
    parser.add_argument("--output", type=Path, default=Path("qa-artifact/result.json"))
    parser.add_argument("--artifact-url")
    parser.add_argument("--run-url")
    parser.add_argument("--fallback-report", action="store_true")
    parser.add_argument("--fallback-classification", default="infra")
    parser.add_argument("--trace-paths", default="")
    parser.add_argument("--github-output", type=Path)
    parser.add_argument("--github-step-summary", type=Path)
    args = parser.parse_args()

    if args.fallback_report:
        if args.artifact_url is None or args.run_url is None:
            parser.error("--fallback-report requires --artifact-url and --run-url")
        print(
            format_report(
                {
                    "head_sha": args.head_sha,
                    "classification": args.fallback_classification,
                    "e2e_outcome": args.e2e_outcome,
                    "restart_outcome": args.restart_outcome,
                    "agent_outcome": args.agent_outcome,
                    "traces": args.trace_paths.splitlines(),
                },
                artifact_url=args.artifact_url,
                run_url=args.run_url,
            )
        )
        return

    agent_outcome = args.agent_outcome
    agent_report: dict[str, Any] | None = None
    agent_error: str | None = args.agent_error or None
    if agent_outcome == "success":
        from ai_qa import parse_qa_result

        try:
            agent_report = parse_qa_result(
                args.agent_report.read_text(encoding="utf-8"),
                expected_sha=args.head_sha,
                specification_found=args.specification_found == "true",
            )
        except (OSError, ValueError) as error:
            agent_outcome = "failure"
            agent_error = str(error)

    agent_result_path = args.agent_result_output
    agent_result_path.parent.mkdir(parents=True, exist_ok=True)
    if agent_report is not None:
        agent_result_path.write_text(
            f"{json.dumps(agent_report, indent=2)}\n", encoding="utf-8"
        )
    else:
        agent_result = {
            "agent_outcome": agent_outcome,
            "error": agent_error,
            "specification_status": (
                "found" if args.specification_found == "true" else "absent"
            ),
        }
        agent_result_path.write_text(
            f"{json.dumps(agent_result, indent=2)}\n", encoding="utf-8"
        )

    result = build_result(
        head_sha=args.head_sha,
        setup_outcomes=args.setup_outcomes.split(","),
        e2e_outcome=args.e2e_outcome,
        restart_outcome=args.restart_outcome,
        agent_outcome=agent_outcome,
        results_dir=args.results_dir,
        interactive_results_dir=args.interactive_results_dir,
        agent_report=agent_report,
        agent_error=agent_error,
        specification_found=args.specification_found == "true",
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(f"{json.dumps(result, indent=2)}\n")
    print(f"classification={result['classification']}")
    print(f"e2e_outcome={result['e2e_outcome']}")
    print(f"restart_outcome={result['restart_outcome']}")
    print(f"agent_outcome={result['agent_outcome']}")
    delimiter = f"AI_QA_TRACES_{uuid4().hex}"
    print(f"traces<<{delimiter}")
    print("\n".join(result["traces"]))
    print(delimiter)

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
                output.write(f"classification={result['classification']}\n")
                output.write(f"e2e_outcome={result['e2e_outcome']}\n")
                output.write(f"restart_outcome={result['restart_outcome']}\n")
                output.write(f"agent_outcome={result['agent_outcome']}\n")
                output.write(f"report<<{delimiter}\n{report}\n{delimiter}\n")


if __name__ == "__main__":
    main()
