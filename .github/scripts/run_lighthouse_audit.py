import json
import os
import signal
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ROUTES = (
    "/",
    "/booking",
    "/owner",
    "/owner/availability",
    "/owner/meeting-types",
    "/owner/bookings",
)
CATEGORIES = ("performance", "accessibility", "best-practices", "seo")
ROUTE_TIMEOUT_SECONDS = 240
MAX_LOG_CHARS = 100_000


def route_slug(route: str) -> str:
    if route == "/":
        return "home"
    return route.strip("/").replace("/", "-")


def route_url(base_url: str, route: str) -> str:
    base = base_url.rstrip("/")
    if route == "/":
        return f"{base}/"
    return f"{base}{route}"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def path_if_exists(path: Path, report_dir: Path) -> str | None:
    if not path.is_file():
        return None
    return path.relative_to(report_dir).as_posix()


def run_process(command: list[str], timeout: int) -> tuple[int | None, str, str | None]:
    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    )
    try:
        output, _ = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        output, _ = process.communicate()
        return None, output, f"Lighthouse timed out after {timeout} seconds"
    return process.returncode, output, None


def runtime_error_message(payload: dict[str, Any]) -> str | None:
    runtime_error = payload.get("runtimeError")
    if not runtime_error:
        return None
    if isinstance(runtime_error, dict):
        message = runtime_error.get("message") or runtime_error.get("code")
        if message:
            return str(message)
    return str(runtime_error)


def audit_route(
    base_url: str, route: str, report_dir: Path
) -> dict[str, Any]:
    slug = route_slug(route)
    url = route_url(base_url, route)
    reports_dir = report_dir / "reports"
    logs_dir = report_dir / "logs"
    reports_dir.mkdir(parents=True, exist_ok=True)
    logs_dir.mkdir(parents=True, exist_ok=True)

    generated_json = reports_dir / f"{slug}.report.json"
    generated_html = reports_dir / f"{slug}.report.html"
    final_json = reports_dir / f"{slug}.json"
    final_html = reports_dir / f"{slug}.html"
    log_path = logs_dir / f"{slug}.log"
    for path in (generated_json, generated_html, final_json, final_html):
        path.unlink(missing_ok=True)

    command = [
        "lighthouse",
        url,
        "--output=json",
        "--output=html",
        f"--output-path={final_html}",
        f"--only-categories={','.join(CATEGORIES)}",
        "--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --disable-gpu",
        "--max-wait-for-load=60000",
        "--quiet",
    ]

    error: str | None = None
    scores: dict[str, float] | None = None
    log_contents = ""
    try:
        returncode, output, timeout_error = run_process(
            command, ROUTE_TIMEOUT_SECONDS
        )
        log_contents = output[-MAX_LOG_CHARS:]
        if timeout_error:
            error = timeout_error
        elif returncode != 0:
            last_lines = " | ".join(
                line.strip() for line in output.splitlines() if line.strip()
            )[-1000:]
            error = f"Lighthouse exited with status {returncode}"
            if last_lines:
                error = f"{error}: {last_lines}"
        else:
            log_contents += "\nLighthouse completed successfully.\n"
    except OSError as exc:
        log_contents = f"Failed to start Lighthouse: {exc}\n"
        error = f"Failed to start Lighthouse: {exc}"
    finally:
        if generated_json.exists():
            generated_json.replace(final_json)
        if generated_html.exists():
            generated_html.replace(final_html)
        log_path.write_text(log_contents, encoding="utf-8")

    if error is None:
        if not final_json.is_file() or not final_html.is_file():
            error = "Lighthouse did not create both HTML and JSON reports"
        else:
            try:
                payload = json.loads(final_json.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                error = f"Lighthouse JSON report is invalid: {exc}"
            else:
                if not isinstance(payload, dict):
                    error = "Lighthouse JSON report has an unexpected shape"
                else:
                    runtime_error = runtime_error_message(payload)
                    if runtime_error:
                        error = f"Lighthouse runtime error: {runtime_error}"
                    else:
                        categories = payload.get("categories")
                        if not isinstance(categories, dict):
                            error = "Lighthouse report is missing categories"
                        else:
                            extracted: dict[str, float] = {}
                            for category_name in CATEGORIES:
                                category = categories.get(category_name)
                                score = (
                                    category.get("score")
                                    if isinstance(category, dict)
                                    else None
                                )
                                if (
                                    not isinstance(score, (int, float))
                                    or isinstance(score, bool)
                                ):
                                    error = (
                                        "Lighthouse report is missing a score for "
                                        f"category '{category_name}'"
                                    )
                                    break
                                extracted[category_name] = float(score)
                            if error is None:
                                scores = extracted

    return {
        "route": route,
        "url": url,
        "status": "success" if error is None else "failed",
        "html_report": path_if_exists(final_html, report_dir),
        "json_report": path_if_exists(final_json, report_dir),
        "scores": scores,
        "error": error,
    }


def main() -> None:
    production_url = os.environ["PRODUCTION_URL"]
    report_dir = Path(os.environ.get("REPORT_DIR", "lighthouse-artifact"))
    report_dir.mkdir(parents=True, exist_ok=True)

    started_at = utc_now()
    route_results: list[dict[str, Any]] = []
    for route in ROUTES:
        result = audit_route(production_url, route, report_dir)
        route_results.append(result)
        if result["status"] == "success":
            print(f"Lighthouse audit succeeded for {route}: {result['scores']}")
        else:
            print(
                f"Lighthouse audit failed for {route}: {result['error']}",
                file=sys.stderr,
            )

    summary = {
        "production_url": production_url,
        "run_url": os.environ.get("RUN_URL", ""),
        "trigger": os.environ.get("GITHUB_EVENT_NAME", ""),
        "started_at": started_at,
        "finished_at": utc_now(),
        "warmup": {
            "http_status": os.environ.get("WARMUP_HTTP_STATUS", ""),
            "curl_exit": os.environ.get("WARMUP_CURL_EXIT", ""),
            "waited_seconds": 60,
        },
        "categories": list(CATEGORIES),
        "routes": route_results,
        "failed_routes": [
            result["route"]
            for result in route_results
            if result["status"] != "success"
        ],
    }
    summary_path = report_dir / "summary.json"
    summary_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if summary["failed_routes"]:
        print(
            "Lighthouse audit failed for routes: "
            + ", ".join(summary["failed_routes"]),
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
