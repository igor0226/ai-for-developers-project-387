import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


LABEL_AUDIT = "lighthouse-audit"
LABEL_AGENT_CREATED = "agent-created"
AGENT_CREATED_MARKER = "<!-- agent-created -->"
FAILURE_MARKER = "<!-- lighthouse-audit:failure -->"
FINDINGS_MARKER = "<!-- lighthouse-audit:findings -->"
OBSERVED_MARKER = "<!-- lighthouse-audit:observed -->"
RESOLVED_MARKER = "<!-- lighthouse-audit:resolved -->"
FAILURE_ISSUE_TITLE = "Lighthouse-аудит production: сбой проверки"
ROUTES = frozenset(
    {
        "/",
        "/booking",
        "/owner",
        "/owner/availability",
        "/owner/meeting-types",
        "/owner/bookings",
    }
)
CATEGORIES = frozenset({"performance", "accessibility", "best-practices", "seo"})
MAX_FINDINGS = 25
MAX_RESOLVED = 25
MAX_TITLE_LENGTH = 200
MAX_EVIDENCE_LENGTH = 2000
MAX_PROPOSAL_LENGTH = 2000
MAX_SUMMARY_LENGTH = 2000
REQUIRED_LABELS = (
    (
        LABEL_AUDIT,
        "5319E7",
        "Lighthouse production audit findings and failures",
    ),
    (
        LABEL_AGENT_CREATED,
        "C5DEF5",
        "Issue created by an AI agent; skip automated issue triage",
    ),
)


class ApiError(RuntimeError):
    def __init__(self, status: int, details: str) -> None:
        super().__init__(f"GitHub API request failed with HTTP {status}: {details}")
        self.status = status
        self.details = details


def api_request(
    repository: str,
    endpoint: str,
    token: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
) -> Any:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        f"https://api.github.com/repos/{repository}/{endpoint}",
        data=data,
        method=method,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read().decode("utf-8")
            return json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        details = error.read().decode("utf-8", errors="replace")
        raise ApiError(error.code, details) from error


def paginated_request(
    repository: str, base_endpoint: str, token: str
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    separator = "&" if "?" in base_endpoint else "?"
    for page in range(1, 51):
        batch = api_request(
            repository,
            f"{base_endpoint}{separator}per_page=100&page={page}",
            token,
        )
        if not isinstance(batch, list):
            raise ValueError("GitHub returned an invalid paginated response")
        items.extend(item for item in batch if isinstance(item, dict))
        if len(batch) < 100:
            return items
    raise ValueError("Too many GitHub items to safely paginate")


def issue_labels(issue: dict[str, Any]) -> set[str]:
    return {
        label["name"]
        for label in (issue.get("labels") or [])
        if isinstance(label, dict) and isinstance(label.get("name"), str)
    }


def issue_body(issue: dict[str, Any]) -> str:
    body = issue.get("body")
    return body if isinstance(body, str) else ""


def fetch_open_issues(repository: str, token: str) -> list[dict[str, Any]]:
    issues = paginated_request(
        repository, "issues?state=open&sort=created&direction=asc", token
    )
    return [issue for issue in issues if not issue.get("pull_request")]


def read_issue_comments(
    repository: str, issue_number: int, token: str
) -> list[dict[str, Any]]:
    return paginated_request(
        repository, f"issues/{issue_number}/comments", token
    )


def ensure_required_labels(repository: str, token: str) -> None:
    labels = paginated_request(repository, "labels", token)
    existing_names = {
        label.get("name") for label in labels if isinstance(label.get("name"), str)
    }
    for name, color, description in REQUIRED_LABELS:
        if name in existing_names:
            continue
        try:
            api_request(
                repository,
                "labels",
                token,
                method="POST",
                payload={
                    "name": name,
                    "color": color,
                    "description": description,
                },
            )
        except ApiError as error:
            if error.status != 422 or "already_exists" not in error.details:
                raise
        existing_names.add(name)


def clean_text(
    value: Any, field: str, max_length: int, required: bool = True
) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string")
    text = " ".join(value.split()).strip()
    if required and not text:
        raise ValueError(f"{field} must be non-empty")
    if len(text) > max_length:
        raise ValueError(f"{field} must be at most {max_length} characters")
    text = text.replace("&", "&amp;")
    text = text.replace("<", "&lt;").replace(">", "&gt;")
    return text.replace("@", "@\u200b")


def validate_result(
    raw_result: str, open_audit_issue_numbers: set[int]
) -> dict[str, Any]:
    try:
        result = json.loads(raw_result)
    except json.JSONDecodeError as error:
        raise ValueError("OpenCode did not return valid JSON") from error

    expected_keys = {"findings", "resolved_issues", "summary"}
    if not isinstance(result, dict) or set(result) != expected_keys:
        raise ValueError("Analysis result must contain exactly the required properties")

    findings_raw = result["findings"]
    resolved_raw = result["resolved_issues"]
    if not isinstance(findings_raw, list) or len(findings_raw) > MAX_FINDINGS:
        raise ValueError(
            f"findings must be a list of at most {MAX_FINDINGS} entries"
        )
    if not isinstance(resolved_raw, list) or len(resolved_raw) > MAX_RESOLVED:
        raise ValueError(
            f"resolved_issues must be a list of at most {MAX_RESOLVED} entries"
        )

    findings: list[dict[str, Any]] = []
    used_existing_issues: set[int] = set()
    finding_keys = {
        "route",
        "category",
        "title",
        "evidence",
        "proposal",
        "existing_issue",
    }
    for index, finding in enumerate(findings_raw):
        label = f"findings[{index}]"
        if not isinstance(finding, dict) or set(finding) != finding_keys:
            raise ValueError(f"{label} must contain exactly the required properties")
        route = finding["route"]
        category = finding["category"]
        if not isinstance(route, str) or route not in ROUTES:
            raise ValueError(f"{label}.route is not a supported production route")
        if not isinstance(category, str) or category not in CATEGORIES:
            raise ValueError(f"{label}.category is not a supported category")
        existing_issue = finding["existing_issue"]
        if existing_issue is not None:
            if not isinstance(existing_issue, int) or isinstance(existing_issue, bool):
                raise ValueError(f"{label}.existing_issue must be an integer or null")
            if existing_issue not in open_audit_issue_numbers:
                raise ValueError(
                    f"{label}.existing_issue is not an open audit issue"
                )
            if existing_issue in used_existing_issues:
                raise ValueError(
                    f"{label}.existing_issue is referenced by multiple findings"
                )
            used_existing_issues.add(existing_issue)
        findings.append(
            {
                "route": route,
                "category": category,
                "title": clean_text(
                    finding["title"], f"{label}.title", MAX_TITLE_LENGTH
                ),
                "evidence": clean_text(
                    finding["evidence"],
                    f"{label}.evidence",
                    MAX_EVIDENCE_LENGTH,
                ),
                "proposal": clean_text(
                    finding["proposal"],
                    f"{label}.proposal",
                    MAX_PROPOSAL_LENGTH,
                ),
                "existing_issue": existing_issue,
            }
        )

    resolved_issues: list[dict[str, Any]] = []
    used_resolved_issues: set[int] = set()
    resolved_keys = {"issue_number", "evidence"}
    for index, resolved in enumerate(resolved_raw):
        label = f"resolved_issues[{index}]"
        if not isinstance(resolved, dict) or set(resolved) != resolved_keys:
            raise ValueError(f"{label} must contain exactly the required properties")
        issue_number = resolved["issue_number"]
        if not isinstance(issue_number, int) or isinstance(issue_number, bool):
            raise ValueError(f"{label}.issue_number must be an integer")
        if issue_number not in open_audit_issue_numbers:
            raise ValueError(f"{label}.issue_number is not an open audit issue")
        if issue_number in used_resolved_issues:
            raise ValueError(f"{label}.issue_number is duplicated")
        if issue_number in used_existing_issues:
            raise ValueError(
                f"{label}.issue_number is both observed and resolved in this result"
            )
        used_resolved_issues.add(issue_number)
        resolved_issues.append(
            {
                "issue_number": issue_number,
                "evidence": clean_text(
                    resolved["evidence"],
                    f"{label}.evidence",
                    MAX_EVIDENCE_LENGTH,
                ),
            }
        )

    summary = clean_text(
        result["summary"], "summary", MAX_SUMMARY_LENGTH
    )
    return {
        "findings": findings,
        "resolved_issues": resolved_issues,
        "summary": summary,
    }


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def format_artifact_link(artifact_url: str) -> str:
    if artifact_url:
        return f"[Скачать HTML и JSON отчёты]({artifact_url})"
    return "недоступен (артефакт не создан)"


def load_summary(report_dir: Path) -> dict[str, Any] | None:
    summary_path = report_dir / "summary.json"
    try:
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return summary if isinstance(summary, dict) else None


def read_analysis_diagnostics(analysis_dir: Path) -> str:
    stderr_path = analysis_dir / "lighthouse-analysis-stderr.log"
    if not stderr_path.is_file():
        return ""
    try:
        text = stderr_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return text.strip()[-2000:]


def render_failure_details(
    *,
    reason: str,
    run_url: str,
    artifact_url: str,
    audit_result: str,
    analysis_result: str,
    report_dir: Path,
    analysis_dir: Path,
    report_heading: str,
) -> str:
    lines = [
        f"## {report_heading}",
        "",
        "> Этот issue создан автоматически и не закрывается сам.",
        "",
        f"- **Время (UTC):** {utc_now()}",
        f"- **Запуск workflow:** [Открыть запуск]({run_url})",
        f"- **Артефакт отчётов:** {format_artifact_link(artifact_url)}",
        f"- **Job audit:** `{audit_result}`",
        f"- **Job analyze:** `{analysis_result}`",
        f"- **Причина:** {clean_text(reason, 'reason', 2000)}",
        "",
        "### Диагностика",
        "",
    ]

    summary = load_summary(report_dir)
    if summary is None:
        lines.append(
            "- Lighthouse summary недоступен; смотрите логи workflow run."
        )
    else:
        warmup = summary.get("warmup") if isinstance(summary.get("warmup"), dict) else {}
        if warmup:
            lines.append(
                "- Warm-up: HTTP "
                f"`{clean_text(str(warmup.get('http_status', '')), 'warmup status', 100, required=False)}`, "
                f"curl exit `{clean_text(str(warmup.get('curl_exit', '')), 'warmup exit', 100, required=False)}`, "
                f"ожидание `{warmup.get('waited_seconds', 60)}` с."
            )
        failed_any = False
        routes = summary.get("routes")
        if isinstance(routes, list):
            for route in routes:
                if not isinstance(route, dict):
                    continue
                if route.get("status") == "success":
                    continue
                failed_any = True
                route_name = clean_text(
                    str(route.get("route", "unknown")),
                    "failed route",
                    200,
                    required=False,
                )
                route_error = clean_text(
                    str(route.get("error") or "неизвестная ошибка Lighthouse"),
                    "route error",
                    1000,
                    required=False,
                )
                lines.append(f"- Маршрут `{route_name}`: {route_error}")
        if not failed_any:
            lines.append(
                "- Все записанные маршруты Lighthouse завершились успешно; "
                "сбой произошёл вне выполнения маршрутов."
            )

    analysis_error = read_analysis_diagnostics(analysis_dir)
    if analysis_error:
        lines.extend(
            [
                "",
                "Диагностика анализа OpenCode (последние символы stderr):",
                "",
                "```text",
                analysis_error.replace("```", "'''"),
                "```",
            ]
        )

    lines.extend(["", AGENT_CREATED_MARKER, FAILURE_MARKER])
    return "\n".join(lines)


def publish_failure(
    *,
    repository: str,
    token: str,
    open_issues: list[dict[str, Any]],
    reason: str,
    run_url: str,
    artifact_url: str,
    audit_result: str,
    analysis_result: str,
    report_dir: Path,
    analysis_dir: Path,
) -> None:
    existing_failure = next(
        (
            issue
            for issue in open_issues
            if FAILURE_MARKER in issue_body(issue)
        ),
        None,
    )
    if existing_failure is not None:
        issue_number = existing_failure["number"]
        comment = render_failure_details(
            reason=reason,
            run_url=run_url,
            artifact_url=artifact_url,
            audit_result=audit_result,
            analysis_result=analysis_result,
            report_dir=report_dir,
            analysis_dir=analysis_dir,
            report_heading="Lighthouse-аудит production: сбой повторился",
        )
        api_request(
            repository,
            f"issues/{issue_number}/comments",
            token,
            method="POST",
            payload={"body": comment},
        )
        print(f"Updated open failure issue #{issue_number} with a comment.")
        return

    body = render_failure_details(
        reason=reason,
        run_url=run_url,
        artifact_url=artifact_url,
        audit_result=audit_result,
        analysis_result=analysis_result,
        report_dir=report_dir,
        analysis_dir=analysis_dir,
        report_heading="Сбой ежедневного Lighthouse-аудита production",
    )
    issue = api_request(
        repository,
        "issues",
        token,
        method="POST",
        payload={
            "title": FAILURE_ISSUE_TITLE,
            "body": body,
            "labels": [LABEL_AUDIT, LABEL_AGENT_CREATED],
        },
    )
    print(f"Created failure issue #{issue['number']}.")


def render_new_findings_issue(
    result: dict[str, Any],
    *,
    run_url: str,
    artifact_url: str,
    production_url: str,
    date_label: str,
) -> str:
    new_findings = [
        finding
        for finding in result["findings"]
        if finding["existing_issue"] is None
    ]
    lines = [
        "## Lighthouse-аудит production: новые findings",
        "",
        "> Этот issue создан автоматически по результатам Lighthouse-аудита production.",
        "> Issue не закрывается автоматически.",
        "",
        f"- **Запуск workflow:** [Открыть запуск]({run_url})",
        f"- **Артефакт отчётов:** {format_artifact_link(artifact_url)}",
        f"- **Production URL:** {production_url}",
        f"- **Дата (UTC):** {date_label}",
        "",
        f"## Findings ({len(new_findings)})",
        "",
    ]
    for index, finding in enumerate(new_findings, start=1):
        lines.extend(
            [
                f"### {index}. `{finding['route']}` — `{finding['category']}`",
                "",
                f"**{finding['title']}**",
                "",
                f"- **Свидетельство:** {finding['evidence']}",
                f"- **Предложение:** {finding['proposal']}",
                "",
            ]
        )
    lines.extend(
        [
            "## Краткий итог",
            "",
            result["summary"],
            "",
            AGENT_CREATED_MARKER,
            FINDINGS_MARKER,
        ]
    )
    return "\n".join(lines)


def render_repeated_comment(
    findings: list[dict[str, Any]],
    *,
    run_url: str,
    artifact_url: str,
    date_label: str,
) -> str:
    lines = [
        "## Lighthouse-аудит production: finding всё ещё наблюдается",
        "",
        "> Повторный finding из свежего запуска Lighthouse-аудита.",
        "",
        f"- **Запуск workflow:** [Открыть запуск]({run_url})",
        f"- **Артефакт отчётов:** {format_artifact_link(artifact_url)}",
        f"- **Дата (UTC):** {date_label}",
        "",
    ]
    for finding in findings:
        lines.extend(
            [
                f"### `{finding['route']}` — `{finding['category']}`",
                "",
                f"**{finding['title']}**",
                "",
                f"- **Свидетельство:** {finding['evidence']}",
                f"- **Предложение:** {finding['proposal']}",
                "",
            ]
        )
    lines.extend([OBSERVED_MARKER])
    return "\n".join(lines)


def render_resolved_comment(
    issue: dict[str, Any],
    evidence: str,
    *,
    run_url: str,
    artifact_url: str,
    date_label: str,
) -> str:
    title = clean_text(
        str(issue.get("title", "")), "issue title", 300, required=False
    )
    lines = [
        "## Lighthouse-аудит production: finding больше не наблюдается",
        "",
        (
            f"> В последнем отчёте finding по issue #{issue['number']}"
            + (f" «{title}»" if title else "")
            + " не обнаружен. Issue остаётся открытым до решения сопровождающего."
        ),
        "",
        f"- **Запуск workflow:** [Открыть запуск]({run_url})",
        f"- **Артефакт отчётов:** {format_artifact_link(artifact_url)}",
        f"- **Дата (UTC):** {date_label}",
        f"- **Свидетельство:** {evidence}",
        "",
        RESOLVED_MARKER,
    ]
    return "\n".join(lines)


def last_lighthouse_state(
    repository: str, issue_number: int, token: str
) -> str | None:
    comments = read_issue_comments(repository, issue_number, token)
    state: str | None = None
    for comment in comments:
        body = issue_body(comment)
        if RESOLVED_MARKER in body:
            state = RESOLVED_MARKER
        elif OBSERVED_MARKER in body:
            state = OBSERVED_MARKER
    return state


def publish_findings(
    *,
    repository: str,
    token: str,
    result: dict[str, Any],
    open_issues: list[dict[str, Any]],
    run_url: str,
    artifact_url: str,
    production_url: str,
) -> None:
    date_label = utc_now()
    open_audit_issues = {
        issue["number"]: issue
        for issue in open_issues
        if LABEL_AUDIT in issue_labels(issue)
        and FAILURE_MARKER not in issue_body(issue)
    }

    new_findings = [
        finding
        for finding in result["findings"]
        if finding["existing_issue"] is None
    ]
    if new_findings:
        body = render_new_findings_issue(
            result,
            run_url=run_url,
            artifact_url=artifact_url,
            production_url=production_url,
            date_label=date_label,
        )
        title = f"Lighthouse-аудит production: новые findings ({date_label[:10]})"
        issue = api_request(
            repository,
            "issues",
            token,
            method="POST",
            payload={
                "title": title,
                "body": body,
                "labels": [LABEL_AUDIT, LABEL_AGENT_CREATED],
            },
        )
        print(
            f"Created issue #{issue['number']} with "
            f"{len(new_findings)} new finding(s)."
        )

    repeated: dict[int, list[dict[str, Any]]] = {}
    for finding in result["findings"]:
        existing_issue = finding["existing_issue"]
        if existing_issue is not None:
            repeated.setdefault(existing_issue, []).append(finding)

    for issue_number, findings in repeated.items():
        issue = open_audit_issues.get(issue_number)
        if issue is None:
            raise ValueError(
                f"Referenced audit issue #{issue_number} is no longer open"
            )
        body = render_repeated_comment(
            findings,
            run_url=run_url,
            artifact_url=artifact_url,
            date_label=date_label,
        )
        api_request(
            repository,
            f"issues/{issue_number}/comments",
            token,
            method="POST",
            payload={"body": body},
        )
        print(f"Commented repeated finding on issue #{issue_number}.")

    for resolved in result["resolved_issues"]:
        issue_number = resolved["issue_number"]
        issue = open_audit_issues.get(issue_number)
        if issue is None:
            raise ValueError(
                f"Referenced resolved issue #{issue_number} is no longer open"
            )
        if last_lighthouse_state(repository, issue_number, token) == RESOLVED_MARKER:
            print(
                f"Skipped duplicate resolved comment on issue #{issue_number}."
            )
            continue
        body = render_resolved_comment(
            issue,
            resolved["evidence"],
            run_url=run_url,
            artifact_url=artifact_url,
            date_label=date_label,
        )
        api_request(
            repository,
            f"issues/{issue_number}/comments",
            token,
            method="POST",
            payload={"body": body},
        )
        print(f"Commented resolved state on issue #{issue_number}.")

    if not result["findings"] and not result["resolved_issues"]:
        print("Lighthouse audit completed with no actionable findings.")


def main() -> None:
    token = os.environ["GH_TOKEN"]
    repository = os.environ["GITHUB_REPOSITORY"]
    run_url = os.environ["RUN_URL"]
    artifact_url = os.environ.get("ARTIFACT_URL", "")
    audit_result = os.environ.get("AUDIT_RESULT", "")
    analysis_result = os.environ.get("ANALYSIS_RESULT", "skipped")
    report_dir = Path(os.environ.get("REPORT_DIR", "lighthouse-artifact"))
    analysis_dir = Path(os.environ.get("ANALYSIS_DIR", "lighthouse-analysis"))
    production_url = os.environ.get(
        "PRODUCTION_URL", "https://ai-for-developers-project-386-r7vb.onrender.com/"
    )

    ensure_required_labels(repository, token)
    open_issues = fetch_open_issues(repository, token)

    failure_reason = ""
    if audit_result != "success":
        failure_reason = (
            "Lighthouse audit завершился со статусом "
            f"'{audit_result or 'unknown'}'."
        )
    elif analysis_result != "success":
        failure_reason = (
            "OpenCode analysis завершился со статусом "
            f"'{analysis_result or 'unknown'}'."
        )
    else:
        result_path = analysis_dir / "lighthouse-analysis-result.json"
        if not result_path.is_file():
            failure_reason = "Артефакт с результатом анализа OpenCode не найден."
        else:
            raw_result = result_path.read_text(encoding="utf-8")

    if failure_reason:
        publish_failure(
            repository=repository,
            token=token,
            open_issues=open_issues,
            reason=failure_reason,
            run_url=run_url,
            artifact_url=artifact_url,
            audit_result=audit_result,
            analysis_result=analysis_result,
            report_dir=report_dir,
            analysis_dir=analysis_dir,
        )
        return

    open_audit_issue_numbers = {
        issue["number"]
        for issue in open_issues
        if LABEL_AUDIT in issue_labels(issue)
        and FAILURE_MARKER not in issue_body(issue)
    }
    try:
        result = validate_result(raw_result, open_audit_issue_numbers)
    except ValueError as error:
        publish_failure(
            repository=repository,
            token=token,
            open_issues=open_issues,
            reason=f"Результат анализа OpenCode не прошёл валидацию: {error}",
            run_url=run_url,
            artifact_url=artifact_url,
            audit_result=audit_result,
            analysis_result=analysis_result,
            report_dir=report_dir,
            analysis_dir=analysis_dir,
        )
        print(f"Analysis result validation failed: {error}", file=sys.stderr)
        sys.exit(1)

    publish_findings(
        repository=repository,
        token=token,
        result=result,
        open_issues=open_issues,
        run_url=run_url,
        artifact_url=artifact_url,
        production_url=production_url,
    )


if __name__ == "__main__":
    main()
