# 075 — DEV lifecycle management (the one standard for Claude, Codex, scripts and CI)

Status: **approved by the owner 2026-12-30** (implementation in this PR; ADR 0057). Applies to
the DEV server only. PROD is not changed by anything here.

Open work and its priorities are listed in one place: `docs/backlog.md` (kept current with every opened, parked, closed or merged PR).

This document is the **single source of the rules** for working environments on the DEV server.
`CLAUDE.md` and `AGENTS.md` only point here. Where a rule can be enforced by a tool, the tool
enforces it (`scripts/ayvo-dev`, its git hook, the deployment scripts and the tests). This text
explains the tool; it does not replace it.

## 1. Why

On 2026-12-30 the DEV disk was 95 % full (8 GiB free):

- 309 worktrees, most of them merged long ago;
- 140 old images and 10.7 GB of unused build cache;
- 53 forgotten test databases;
- 177 copies of `.env`;
- no monitoring.

Nobody knew who owned a worktree or whether it was still needed. The one-off cleanup brought the
disk to 36 %. This standard keeps it there.

## 2. Rules

1. **Worktrees only through `ayvo-dev wt create`.**
   - Every worktree records an owner (`claude`, `codex`, `deploy`, `night-shift`, `owner`), a purpose, its branch or base and its PR.
   - A worktree made with plain `git worktree add` is recorded by the git hook as `UNMANAGED` (owner unknown). Monitoring reports it until somebody records it (`ayvo-dev wt set … --owner … --purpose …`).
2. **Finish your work: `ayvo-dev wt done --apply`** when a task ends (its PR merged or closed, its review delivered, a rehearsal over).
   - The tool removes the worktree only when §4 allows. Otherwise it says why and records the worktree `DONE`.
3. **Protect what you work in.**
   - A registered `ACTIVE` worktree is never removed automatically.
   - For long or unattended work add `ayvo-dev wt lock --reason …` (a git worktree lock); `ayvo-dev wt unlock` afterwards.
   - `ayvo-dev wt touch` records activity.
4. **Never `git worktree remove --force`, never `rm -rf` a worktree, never `docker system prune` or `docker volume prune`, never `DROP DATABASE … WITH (FORCE)`.**
   - The tool has no such path; a test fails if one appears.
5. **Secrets are never copied into a worktree.**
   - The DEV values live in `/opt/ayvo/secrets/dev-local.env` (local Postgres/Redis, mode 0600) and `/opt/ayvo/secrets/dev-preview.env` (the preview, read only by the deployment scripts).
   - `AYVO_ENV_FILE` (exported in the profile of user `ayvo`) points the code to the first one: Prisma configs, the API test setup, the e2e server and `pnpm infra:up`.
   - Every loader (Prisma configs, API and Finance entry points, web and portal Next configs, test setups, the e2e server, `infra:up/down`) reads `AYVO_ENV_FILE` first, so a new worktree needs no `.env`; only a worktree of an older base gets a symlink (never a copy). The central file is read-only (0400), so a stray `cp .env.example .env` through an old link fails instead of overwriting it. A regular `.env` file in a worktree blocks its removal and is reported.
   - **PROD secrets never exist on DEV.**
6. **Heavy work checks space first.**
   - `ayvo-dev space check --need-gib N` is called by every DEV deployment script before a build and by `wt create`.
   - It refuses with less than N GiB free or at ≥ 90 % disk or inodes.
7. **Deployments keep their checkout for rollback automatically.**
   - After a successful deployment the script runs `ayvo-dev wt deployed --unit …`. Per unit the newest 3 checkouts stay `DEPLOY_KEEP` (current + 2 previous), older ones become `DONE`.
   - A checkout a container mounts (the edge) is never removed.
8. **Test databases belong to their run.**
   - `global-setup` creates `ayvo_test_<random>` and drops it at the end. Its comment names the process and checkout.
   - Leftovers of interrupted runs are removed by `ayvo-dev db clean`.
9. **Cleanups never overlap a deployment.** While a DEV deployment holds its lock, every destructive `ayvo-dev` command stops without acting, and it re-checks the lock immediately before each single removal; one lifecycle operation runs at a time (global lock). A damaged registry stops the tool instead of being replaced.
10. **Bypassing is detected afterwards, not prevented.** The git hook records a raw `git worktree add`; the daily audit records every worktree the hook missed (e.g. a changed `core.hooksPath`) and closes records of vanished ones; monitoring reports unmanaged worktrees until they are recorded. A separate clone or a manual `rm -rf` is not prevented on a single-user host — the audit and the disk monitoring notice the effect.
11. **Destructive commands are dry runs by default.**

- `--apply` acts, after re-checking the state of every target immediately before acting.
- Every decision (planned, done, refused, failed) is a line in the append-only audit log.

## 3. Scope of work (owner 2026-12-30)

- A new finding does not automatically become a new task. Record it as a recommendation in `docs/backlog.md` and continue the agreed task.
- When the acceptance criteria of a task are met, the work ends with a short report. Follow-ups are started only when the owner opens them.
- Prepared material that is not part of the current task (plans, scripts, runbooks) is stored as such and not developed further.
- **Traceability:** every task and decision can be followed back without a parallel register. The problem and reason, the changes (commit, PR, ADR), the verification result, the state, the remaining risks and the next step with its condition live in the existing places: the PR description and comments, the commit messages, `docs/backlog.md` (one row per open or deferred item) and the append-only audit log of `ayvo-dev`.
- **Closing is mandatory:** a finished task ends with a short report and its states are made final: PR merged or closed with a reason, the backlog row removed or moved, the worktree finished (`ayvo-dev wt done --apply`), temporary processes stopped. States used: done and verified · implemented, waiting for activation · prepared for later · blocked by a named requirement · deferred by decision · replaced by another solution.
- These rules bind every development agent (Claude, Codex) equally; `CLAUDE.md` and `AGENTS.md` point here.

## 4. When a worktree may be removed

All of these, re-checked immediately before `git worktree remove` (without `--force`, so git itself refuses an unclean worktree):

- not the main checkout; not locked (git lock); not registered `ACTIVE` or `DEPLOY_KEEP`;
- no changed and no untracked file; no ignored file except reproducible ones (`node_modules`, `.next`, `dist`, `generated`, test results, `next-env.d.ts`, e2e auth state); no regular `.env`;
- no commit that is on no remote branch, and no commit that only this worktree's HEAD reflog still reaches;
- every git and Docker check answered (a failing `git status`, `docker ps` or `docker inspect` refuses the removal);
- merged into `origin/main`, or its PR merged or closed; no open PR;
- no process with its working directory inside; no container bind-mounting it;
- for the automatic clean: no activity (commit, record) for 7 days.

The branch itself stays: removing a worktree never deletes work.

**`DECIDE`** (unique or unclear work: unpushed commits, uncommitted changes, unmerged without a PR) is never removed by a tool. A person decides: finish, push, archive (a pushed `archive/…` branch) or drop.

## 5. Test databases (`ayvo-dev db list|clean`)

- **Candidates:**
  - test names only: `ayvo_test_<12 hex>`, `ayvo_fin*_<10–12 hex>`, `ayvo_e2e_<name>`, `ayvo_t_<name>`;
  - nobody connected; older than 24 h.
- **Never:** `postgres`, `ayvo_dev`, `ayvo_e2e`, any `*devcopy*`.
- **Other names:** a person decides.
- **`--apply`:**
  - each database is dumped first (`pg_dump -Fc`, verified with `pg_restore --list`) into `/opt/ayvo/backups/testdb-<time>/`, then dropped with a plain `DROP DATABASE`;
  - roles of test runs are dropped only when PostgreSQL agrees (nothing owned or granted).

## 6. Docker (`ayvo-dev docker retain`)

- **Kept:**
  - the image of every container;
  - per unit the last 3 releases recorded as SUCCESS in `/opt/ayvo/logs/deployments-dev-*.log` and the newest 3 images;
  - image IDs in the host configuration (the archives running on PROD and their rollback);
  - everything outside `ayvo-dev-preview/`.
- **Removed:** the rest, by name, with `docker image rm` (refused while in use).
- **Build cache:** only cache unused for 7 days (`docker builder prune --filter until=168h`).
- **Volumes:** never removed by a tool.

`docker system df` shows build cache that is really reclaimable. The "Reclaimable" of `docker buildx du` also counts records shared with image layers: their data stays until those images are removed. This is why images go first and the cache after.

## 7. Monitoring (`ayvo-dev health`, systemd user timers of `ayvo`; cron without lingering)

| Check               | Thresholds                          |
| ------------------- | ----------------------------------- |
| disk and inodes     | 70 % WARN, 80 % HIGH, 90 % CRITICAL |
| swap                | 50 % WARN, 75 % HIGH                |
| RAM available       | < 10 % HIGH                         |
| load per CPU        | ≥ 2 WARN                            |
| DEV containers      | not running or unhealthy: HIGH      |
| dev edge            | not 200: CRITICAL                   |
| unmanaged worktrees | WARN                                |
| restart required    | ≥ 7 days WARN                       |

**Daily (`--report`)** adds pending updates, open PRs idle ≥ 30 days and stale test databases, and always sends a summary.

**Alerts** are rate limited (at most one mail per 30 minutes, a new CRITICAL always passes; at most 12 a day; a held-back change goes out with the next mail) and are sent only when a problem appears, gets worse or is resolved: by e-mail through the configured relay (`alert_to`, `alert_from`, `smtp_host` in `/opt/ayvo/lifecycle/config.json`, outside git), and always into `/opt/ayvo/state/lifecycle/alerts.log`.

**At 80 %** `ayvo-dev maintain` runs the safe cleanups: idle artifacts and Docker retention, never worktrees with work, never databases. They are a dry run until the host configuration sets `auto_apply: true` and the cron line has `--apply`.

**At 90 %** builds and deployments are refused (§2.6).

**The tool's own data is bounded:**

- `cron.log` and `alerts.log` rotate at 5 MB, `audit.jsonl` at 20 MB (three older files kept);
- the size of `/opt/ayvo/backups` (WARN ≥ 10 GiB) and of the lifecycle state is monitored;
- a failed scheduled maintenance raises a HIGH alert at the next check.

## 8. Installation and files

`ops/dev-lifecycle/install.sh --commit <sha on origin/main>` (as `ayvo`, no sudo) installs:

- the package into `/opt/ayvo/lifecycle/<commit12>`, with `current` and `/opt/ayvo/bin/ayvo-dev` pointing to it;
- `core.hooksPath` of the main repository (the post-checkout hook);
- the crontab block;
- a default `config.json` if none exists.

| Path                                                              | Content                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------- |
| `/opt/ayvo/state/lifecycle/registry.json`                         | worktree records (0600, file-locked)                        |
| `/opt/ayvo/state/lifecycle/audit.jsonl`                           | append-only audit log                                       |
| `/opt/ayvo/state/lifecycle/health.json`, `alerts.log`, `cron.log` | monitoring state                                            |
| `/opt/ayvo/lifecycle/config.json`                                 | host configuration (thresholds, kept image IDs, mail relay) |

## 9. Commands

```
ayvo-dev wt create <slug> --owner claude|codex|deploy|night-shift|owner --purpose "…" (--branch B | --detach) [--base REF] [--pr N]
ayvo-dev wt list | audit | touch | lock --reason … | unlock | set <wt> --owner/--purpose/--pr/--state
ayvo-dev wt done [<wt>] [--apply]          ayvo-dev wt clean [--apply]
ayvo-dev wt deployed --unit core|finance|marketing|enquiry|portal [<wt>]     (deployment scripts)
ayvo-dev artifacts clean [--apply]         ayvo-dev db list | db clean [--apply]
ayvo-dev docker retain [--apply]           ayvo-dev space check [--need-gib N]
ayvo-dev health [--report] [--no-notify]   ayvo-dev maintain [--apply]      ayvo-dev env
```

Every command takes `--json`. Exit codes: 0 ok; 1 kept (`wt done`); 2 refused or error; 3 not enough space.
