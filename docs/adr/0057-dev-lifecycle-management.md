# ADR 0057 — Central DEV lifecycle management

Status: accepted by the owner (2026-12-30). Rules: doc 075.

## Context

The DEV server is shared by Claude, Codex, the deployment scripts and night-shift. Each created
worktrees, images, test databases and `.env` copies by hand, and nothing ever removed them. By
2026-12-30 the disk was 95 % full:

- 309 worktrees (214 merged and idle);
- 140 old images;
- 53 abandoned test databases;
- 177 `.env` copies.

There was no record of owners or purposes and no monitoring. Rules lived in several places (memory files, runbooks, `CLAUDE.md`) and did not agree.

## Decision

1. **One tool, `scripts/ayvo-dev`** (Python standard library, `ops/dev-lifecycle`, tests in `pnpm test`), is the only supported way to:
   - create, record and remove worktrees;
   - clean test databases, images, build cache and build artifacts;
   - check space;
   - monitor the host.

   Claude, Codex, the DEV deployment scripts and the scheduled maintenance use it.

2. **One standard, doc 075.** `CLAUDE.md` and `AGENTS.md` only point to it. It also holds the scope rule: a new finding is recorded in the backlog, not started as a new task; work ends when its acceptance criteria are met.
3. **Enforcement by code where possible:**
   - deployment scripts call `space check` before a build and `wt deployed` after success;
   - a git `post-checkout` hook records every worktree made without the tool;
   - removal paths re-check all safety conditions immediately before acting, under a global lock;
   - tests fail if a forced or blanket removal (`--force`, `system/volume prune`, `DROP DATABASE … FORCE`) appears in the tool.
4. **Dry run by default; append-only audit log; never volumes; never unique data.**
   - A worktree with unique work (`DECIDE`) is never removed by a tool.
5. **Secrets:**
   - one central DEV env file (`/opt/ayvo/secrets/dev-local.env`, 0600) read through `AYVO_ENV_FILE`;
   - worktrees get no copies;
   - PROD secrets never on DEV (unchanged).
6. **Monitoring:**
   - systemd user timers of `ayvo` when lingering is enabled, otherwise the user's crontab (no new infrastructure, no root);
   - alerts on change by e-mail through the configured relay and into a local log;
   - thresholds 70/80/90 %; at 90 % builds and deployments are refused.

## Consequences

- Agents run `ayvo-dev wt create` and `ayvo-dev wt done` instead of raw git.
- A raw `git worktree add` still works, but is recorded `UNMANAGED` and reported until someone records it.
- Old branches without `AYVO_ENV_FILE` support get a symlink to the central file, never a copy.
- Night-shift keeps its own worktrees under `/opt/ayvo/worktrees`. They are inventoried and protected by the same checks; moving night-shift onto `wt create` is a separate change of its live installation (owner).
- PROD is unaffected. Its retention and monitoring are a separate owner decision.
