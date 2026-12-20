#!/usr/bin/env bash
set -euo pipefail

node_path="$(command -v node)"
mcp_path="$(command -v playwright-mcp)"
safe_path="$(dirname "$node_path"):/usr/bin:/bin"

exec env -i \
  PATH="$safe_path" \
  HOME="$HOME" \
  CI=true \
  "$mcp_path" \
  --config .github/scripts/playwright-mcp.json
