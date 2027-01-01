#!/usr/bin/env python3
"""Claude Code hook entry point of the AYVO guard (installed root-owned; see INSTALL.md).

  guard.py pre      PreToolUse: reads the hook event (JSON) on stdin; exit 2 + reason on stderr
                    blocks the tool call, exit 0 allows it. Fails closed: an internal error blocks.
  guard.py session  SessionStart: prints a warning when the checkout is behind origin/main
                    (context for the model; never blocks).

Every block is appended to the audit log (one JSON line, no tool input beyond the tool name and
the reason) so blocked attempts can be counted (audit metric).
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from claude_guard.rules import Context, evaluate, staged_diff_in  # noqa: E402

INSTALLED = os.path.dirname(os.path.abspath(__file__)).startswith("/usr/local/lib/")
# The installed copy ignores the environment (a session must not redirect its own audit log).
AUDIT = ("/opt/ayvo/state/claude-guard/audit.jsonl" if INSTALLED
         else os.environ.get("AYVO_GUARD_AUDIT", "/opt/ayvo/state/claude-guard/audit.jsonl"))


def audit(tool: str, reason: str, session: str) -> None:
    try:
        os.makedirs(os.path.dirname(AUDIT), exist_ok=True)
        with open(AUDIT, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                                 "tool": tool, "reason": reason, "session": session[:12]}) + "\n")
    except OSError:
        pass


def pre() -> int:
    try:
        event = json.load(sys.stdin)
        cwd = event.get("cwd") or os.getcwd()
        ctx = Context(cwd=cwd, staged_diff=staged_diff_in(cwd))
        reason = evaluate(event, ctx)
    except Exception as exc:  # fail closed
        print(f"AYVO guard: internal error ({type(exc).__name__}); the call is blocked", file=sys.stderr)
        return 2
    if reason:
        audit(event.get("tool_name", ""), reason, str(event.get("session_id", "")))
        print(f"AYVO guard: {reason}.", file=sys.stderr)
        return 2
    return 0


def session() -> int:
    try:
        event = json.load(sys.stdin)
    except Exception:
        event = {}
    cwd = event.get("cwd") or os.getcwd()
    try:
        out = subprocess.run(["git", "rev-list", "--count", "HEAD..origin/main"], cwd=cwd,
                             capture_output=True, text=True, timeout=10)
        branch = subprocess.run(["git", "branch", "--show-current"], cwd=cwd,
                                capture_output=True, text=True, timeout=10).stdout.strip()
        behind = int(out.stdout.strip() or 0) if out.returncode == 0 else 0
    except (OSError, ValueError, subprocess.SubprocessError):
        return 0
    if branch == "main" and behind > 0:
        print(f"AYVO guard: this main checkout is {behind} commits behind origin/main — its CLAUDE.md "
              f"may be outdated; fast-forward it (git merge --ff-only origin/main) before relying on it.")
    return 0


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    sys.exit(pre() if mode == "pre" else session() if mode == "session" else 0)
