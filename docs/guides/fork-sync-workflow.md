---
title: Fork sync workflow (solo rebase)
description: Keep main/base aligned with upstream and maintain custom patches on a linear custom branch.
---

# Fork sync workflow (solo rebase)

This guide applies to the **comqx fork** workflow: one maintainer, rebase-only on `custom`.

## Remotes and branches

| Name | Remote | Role |
|------|--------|------|
| `upstream` | `opensandbox-group/OpenSandbox` | Read-only official tree |
| `origin` | Your fork | Where you push |
| `main` | `origin` | Pure upstream mirror (same as `base` if present) |
| `custom` | `origin` | All fork-specific changes; **only this branch gets force-with-lease pushes after rebase** |

Legacy feature branches (`feat/console-extended-scope`, etc.) are archived after migration; develop on `custom` or short-lived `feature/*` branches rebased into `custom`.

## One-time backup

```bash
git tag backup_old_dev_before_migrate <old-tip>
git push origin backup_old_dev_before_migrate
```

## Regular upstream sync

From repo root:

```bash
chmod +x scripts/sync-upstream-solo.sh
./scripts/sync-upstream-solo.sh
```

Manual equivalent:

```bash
git fetch upstream
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout custom && git rebase main
# resolve conflicts, test
git push --force-with-lease origin custom
```

## Daily feature work

```bash
git checkout custom
git pull --rebase origin custom   # if you use another machine
git checkout -b feature/my-change
# commit ...
git checkout custom
git rebase feature/my-change
git push --force-with-lease origin custom
git branch -d feature/my-change
```

## Upstream PRs

```bash
git checkout main
git checkout -b pr/my-fix
git cherry-pick <commit-from-custom>
git push origin pr/my-fix
```

Use `console/scripts/split-extended-pr-stack.sh` with `main` as the base ref when splitting console PR groups.

## Rollback

```bash
git checkout custom
git reset --hard <last-good-commit>
git push --force-with-lease origin custom
```

During a failed sync: `git rebase --abort`.

## Merging upstream into `custom` (console conflicts)

When `git merge upstream/main` (or `git pull` on `custom`) stops in `console/`, use **official MVP + shell as the base** and **keep fork-only extended layers**. That preserves upstream bugfixes without dropping history, Grafana, build contexts, image catalog, or resource recommendations.

| Path / topic | Prefer | Keep on fork |
|--------------|--------|--------------|
| `console/bff/app/shell.py`, `console/bff/tests/test_shell.py` | **upstream** (merged shell PR, review fixes) | — |
| `console/web/src/pages/SandboxShellPage.tsx`, `utils/ptyFrames.ts` | **upstream** | — |
| `console/web/src/components/ShellLink.tsx` | **upstream** (add if missing) | — |
| List / admin / detail Shell entry | **upstream** `ShellLink`; merge pause/resume and loading UX from upstream into detail | Extended detail tabs (history-only view, monitor, archive logs, resourceLimits) |
| `console/bff/app/main.py` | Merge: **upstream** lifecycle/shell wiring if changed | **All extended routers** (`history`, `images`, `build_contexts`, `platform`, …) |
| `console/web/src/App.tsx` | **upstream** shell route if changed | **All extended routes** (`history/*`, `images/*`, usage, mirror-accel, …) |
| `console/web/nginx.conf` | **upstream** shell WebSocket `location` | **fork** `client_max_body_size 1g`, `/api/grafana/` proxy |
| `console/web/package.json` | Merge dependency bumps from upstream | **fork** deps only used by extended UI (e.g. codemirror) |
| `console/docs/03-bff-api.md` | **upstream** shell WS docs | **fork** monitor, Grafana, extended API tables |
| `.github/workflows/console-test.yml` | **upstream** (import check + `pytest`) | — |
| `console/bff/app/build_context/`, `history/`, `grafana_*`, extended pages | — | **fork only** (upstream usually absent) |

After resolving:

```bash
cd console/web && npm run build
cd ../bff && python -m pytest tests/test_shell.py -q
git add console/ .github/workflows/console-test.yml
git commit   # finish merge
```

Long term, fewer conflicts if `custom` stays **one or few commits** on top of `upstream/main` (see rebuild in `build/fork-branch-workflow.md`) and MVP fixes are contributed upstream instead of edited only on the fork.
