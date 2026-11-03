#!/usr/bin/env bash
# WorkBuddy-friendly wrapper: one git fetch + check, single-line summary file.
# Designed so the automation agent only needs ONE shell invocation (no repo edits).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUMMARY="${OPENSANDBOX_CHECK_SUMMARY:-$HOME/Library/Logs/opensandbox-upstream-check.last}"
CHECK="$ROOT/scripts/sync-upstream-scheduled.sh"

mkdir -p "$(dirname "$SUMMARY")"

exit_code=0
if [[ -x "$CHECK" ]]; then
  "$CHECK" check || exit_code=$?
else
  exit_code=127
fi

behind="?"
if git -C "$ROOT" show-ref --verify --quiet refs/heads/main 2>/dev/null; then
  behind="$(git -C "$ROOT" rev-list --count main..upstream/main 2>/dev/null || echo "?")"
fi

ts="$(date '+%Y-%m-%d %H:%M:%S %z')"
case "$exit_code" in
  0) msg="OK: main 已与 upstream/main 同步" ;;
  10) msg="【需人工】upstream/main 领先 main ${behind} 个 commit，请安排 sync（勿在本任务中执行 sync）" ;;
  2) msg="【需人工】仓库未提交改动或 rebase 进行中，请先 commit/stash 或 git rebase --abort" ;;
  127) msg="【需人工】缺少 sync-upstream-scheduled.sh" ;;
  *) msg="【需人工】check 异常退出码 ${exit_code}" ;;
esac

{
  printf 'exit_code=%s\n' "$exit_code"
  printf 'behind_main=%s\n' "$behind"
  printf 'timestamp=%s\n' "$ts"
  printf 'message=%s\n' "$msg"
} >"$SUMMARY"

# Always exit 0 so WorkBuddy agent can finish after reading the summary file.
printf '%s (exit_code=%s, behind_main=%s)\n' "$msg" "$exit_code" "$behind"
exit 0
