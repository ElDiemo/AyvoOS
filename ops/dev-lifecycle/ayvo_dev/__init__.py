"""AYVO DEV lifecycle management (doc 075, ADR 0055).

One tool for Claude, Codex, the deployment scripts and the scheduled maintenance: it creates and
records worktrees, removes only what is provably reproducible or merged, keeps test databases,
Docker images and build cache within a retention policy, checks free space before heavy work and
watches the host. Destructive commands are dry runs unless --apply is given; every action is
re-checked immediately before it runs and written to an append-only audit log.
"""

VERSION = "1.0.0"
