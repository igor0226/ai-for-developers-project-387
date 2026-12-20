#!/usr/bin/env bash
set -euo pipefail

mode="${1:?Usage: run_ai_qa_result.sh result|report <trusted-result-script>}"
result_script="${2:?Trusted result script path is required}"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
arguments=(
  --head-sha "$HEAD_SHA"
  --setup-outcomes "$SETUP_OUTCOMES"
  --e2e-outcome "$E2E_OUTCOME"
  --restart-outcome "$RESTART_OUTCOME"
  --agent-outcome "$AGENT_OUTCOME"
  --agent-error "$AGENT_ERROR"
  --specification-found "$SPECIFICATION_FOUND"
  --agent-report qa-artifact/interactive-agent-output.txt
  --agent-result-output qa-artifact/interactive-result.json
  --interactive-results-dir qa-artifact/interactive-traces
  --results-dir test-results
  --output qa-artifact/result.json
)

case "$mode" in
  result)
    ;;
  report)
    arguments+=(
      --artifact-url "$ARTIFACT_URL"
      --run-url "$RUN_URL"
      --github-output "$GITHUB_OUTPUT"
    )
    ;;
  *)
    echo "Unknown result stage: $mode" >&2
    exit 2
    ;;
esac

exec python3 "$result_script" "${arguments[@]}"
