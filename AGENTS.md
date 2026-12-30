# AGENTS.md — AYVO OS (for Codex and other agents)

The working rules are the same for every agent and live in one place:

- **`CLAUDE.md`** — the canonical rules of this repository (architecture, hard rules, engineering
  principles, workflow).
- **`docs/075-dev-lifecycle.md`** (ADR 0057) — the one standard for DEV working environments:
  worktrees only through `scripts/ayvo-dev wt create … --owner codex --purpose …`, finished with
  `ayvo-dev wt done --apply`; no forced removals or blanket prunes; secrets only through
  `AYVO_ENV_FILE`, never copied; `ayvo-dev space check` before builds and deployments. Scope (doc 075 §3): record new findings in `docs/backlog.md`
  instead of starting new tasks; stop when the acceptance criteria are met; keep decisions traceable and close finished tasks.

This file is written by hand and only points to those documents (Turborepo's generated
AGENTS.md stays disabled, ADR 0012). Do not duplicate rules here.
