#!/usr/bin/env bash
set -euo pipefail

# Local-only MCP Inspector smoke test. Obtain MCP_TOKEN through the local
# OAuth/PKCE flow (or a short-lived local fixture); never commit it.
BASE_URL="${MCP_BASE_URL:-http://127.0.0.1:8000}"
TOKEN="${MCP_TOKEN:?Set MCP_TOKEN to a short-lived local MCP access token}"
TARGET="${BASE_URL%/}/api/mcp"
AUTH_HEADER="Authorization: Bearer ${TOKEN}"
case "${MCP_INSPECTOR_ALLOW_WRITES:-}" in
  yes) ;;
  *) echo "Set MCP_INSPECTOR_ALLOW_WRITES=yes to run the write-tool checks" >&2; exit 1 ;;
esac
python - "$BASE_URL" <<'PY'
import sys
from urllib.parse import urlparse
p = urlparse(sys.argv[1])
if p.hostname not in {"localhost", "127.0.0.1", "::1"}:
    raise SystemExit("MCP Inspector verification is local-only")
PY

command -v npx >/dev/null || { echo "npx is required" >&2; exit 1; }
INSPECTOR=(npx --yes --package node@22 --package @modelcontextprotocol/inspector@2.6.0 mcp-inspector --cli)
"${INSPECTOR[@]}" --server-url "$TARGET" --transport http \
  --header "$AUTH_HEADER" --method tools/list

for tool in list_commitments get_today_plan list_sprint_plan_objectives; do
  "${INSPECTOR[@]}" --server-url "$TARGET" --transport http \
    --header "$AUTH_HEADER" --method tools/call \
    --tool-name "$tool" --tool-args-json '{"limit":2}'
done

"${INSPECTOR[@]}" --server-url "$TARGET" --transport http \
  --header "$AUTH_HEADER" --method tools/call --tool-name create_commitment \
  --tool-args-json '{"title":"Inspector-created commitment","priority":"High","due":"Today"}'
"${INSPECTOR[@]}" --server-url "$TARGET" --transport http \
  --header "$AUTH_HEADER" --method tools/call --tool-name update_commitment \
  --tool-args-json '{"commitment_id":"reviewer-inspector-write","title":"Inspector-updated verification note"}'
"${INSPECTOR[@]}" --server-url "$TARGET" --transport http \
  --header "$AUTH_HEADER" --method tools/call --tool-name complete_commitment \
  --tool-args-json '{"commitment_id":"reviewer-inspector-write"}'