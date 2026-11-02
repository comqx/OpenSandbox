#!/usr/bin/env bash
# Scheduled wrapper for WorkBuddy / cron: safe upstream sync for solo fork.
# Run from repo root or any path; logs to SYNC_LOG or ~/Library/Logs/opensandbox-upstream-sync.log
#
# Usage:
#   sync-upstream-scheduled.sh check     # fetch + report if main/custom behind upstream (no rebase)
#   sync-upstream-scheduled.sh sync      # full sync-upstream-solo.sh if working tree clean
#
# Optional env:
#   SYNC_AUTO_PUSH=1   after successful rebase, push main/base/custom (default: 0, print reminder only)
#   SYNC_LOG=path      log file (default: ~/Library/Logs/opensandbox-upstream-sync.log)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LOG="${SYNC_LOG:-$HOME/Library/Logs/opensandbox-upstream-sync.log}"
mkdir -p "$(dirname "$LOG")"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$LOG"
}

require_clean_tree() {
  if ! git diff --quiet || ! git diff --cached --quiet; then
    log "ABORT: uncommitted changes; commit or stash before sync"
    exit 2
  fi
  if [[ -d "$ROOT/.git/rebase-merge" || -d "$ROOT/.git/rebase-apply" ]]; then
    log "ABORT: rebase in progress; finish or git rebase --abort"
    exit 2
  fi
}

fetch_and_count() {
  # NOTE: fetch/diagnostic output must go to the LOG file ONLY, never stdout,
  # because this function's stdout is captured into $behind (must be a number).
  git fetch upstream >>"$LOG" 2>&1
  local behind_main behind_custom
  behind_main="$(git rev-list --count HEAD..upstream/main 2>/dev/null || echo 0)"
  if git show-ref --verify --quiet refs/heads/main; then
    behind_main="$(git rev-list --count main..upstream/main 2>/dev/null || echo 0)"
  fi
  behind_custom=0
  if git show-ref --verify --quiet refs/heads/custom && git merge-base --is-ancestor main custom 2>/dev/null; then
    behind_custom="$(git rev-list --count main..custom 2>/dev/null || echo 0)"
  fi
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "upstream/main ahead of local main: ${behind_main} commit(s)" >>"$LOG"
  # Only the number reaches stdout (captured by caller).
  echo "$behind_main"
}

cmd_check() {
  log "=== check start (repo: $ROOT) ==="
  # Per contract: exit 2 on uncommitted changes or in-progress rebase.
  require_clean_tree
  local behind
  behind="$(fetch_and_count)"
  if [[ "$behind" -gt 0 ]]; then
    log "ACTION: run ./scripts/sync-upstream-solo.sh (or: sync-upstream-scheduled.sh sync)"
    exit 10
  fi
  log "OK: main is up to date with upstream/main"
  log "=== check end ==="
}

cmd_sync() {
  log "=== sync start ==="
  require_clean_tree
  if ! "$ROOT/scripts/sync-upstream-solo.sh" 2>&1 | tee -a "$LOG"; then
    log "FAILED: sync-upstream-solo stopped (often rebase conflicts). Fix manually, then push --force-with-lease origin custom"
    exit 1
  fi
  if [[ "${SYNC_AUTO_PUSH:-0}" == "1" ]]; then
    git push origin main
    git show-ref --verify --quiet refs/heads/base && git push origin base || true
    git push --force-with-lease origin custom
    log "Pushed main/base/custom"
  else
    log "Sync done locally. After tests: git push origin main && git push --force-with-lease origin custom"
  fi
  log "=== sync end ==="
}

case "${1:-}" in
  check) cmd_check ;;
  sync) cmd_sync ;;
  *)
    echo "Usage: $(basename "$0") check|sync" >&2
    exit 2
    ;;
esac
