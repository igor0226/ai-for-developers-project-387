#!/usr/bin/env bash
set -u

prompt_path=$1
report_path=$2
session_dir=$3

mkdir -p "$(dirname "$report_path")" "$session_dir"
cd "$session_dir"

set +e
timeout --signal=INT --kill-after=20s 20m \
  opencode run --standalone --auto --archived \
    --model opencode/deepseek-v4.1-flash \
    "$(cat "$prompt_path")" \
    > "$report_path"
status=$?

if [ "$status" -eq 0 ]; then
  echo "outcome=success" >> "$GITHUB_OUTPUT"
else
  echo "outcome=failure" >> "$GITHUB_OUTPUT"
  echo "error=interactive tester exited with status $status" >> "$GITHUB_OUTPUT"
fi
