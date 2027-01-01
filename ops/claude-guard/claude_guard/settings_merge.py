"""Merge the guard's managed settings into the administrator's existing ones (used by install.sh).

  python3 -I settings_merge.py <existing.json | -> <guard.json>   merged JSON on stdout

Nothing of the existing file is dropped: objects are merged key by key, lists keep every existing
entry and get the guard's missing entries appended (deny rules, hook matchers), and an equal value
stays. A value that differs from the guard's (e.g. another `disableBypassPermissionsMode`) is a
conflict: exit 3 with the path on stderr, so the installer stops before its first write.
Standard library only; no imports from this package (it runs with -I from the archived copy).
"""
from __future__ import annotations

import json
import sys


class Conflict(Exception):
    pass


def merge(base, ours, path="$"):
    if isinstance(base, dict) and isinstance(ours, dict):
        out = dict(base)
        for key, value in ours.items():
            out[key] = merge(base[key], value, f"{path}.{key}") if key in base else value
        return out
    if isinstance(base, list) and isinstance(ours, list):
        return base + [item for item in ours if item not in base]
    if type(base) is type(ours) and base == ours:
        return base
    raise Conflict(f"{path}: the existing value differs from the guard's")


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print("usage: settings_merge.py <existing.json|-> <guard.json>", file=sys.stderr)
        return 2
    with open(argv[2], encoding="utf-8") as fh:
        ours = json.load(fh)
    base = {}
    if argv[1] != "-":
        with open(argv[1], encoding="utf-8") as fh:
            base = json.load(fh)
    try:
        if not isinstance(base, dict):
            raise Conflict("$: the existing managed settings are not a JSON object")
        merged = merge(base, ours)
    except Conflict as exc:
        print(f"conflict with the existing managed settings: {exc}", file=sys.stderr)
        return 3
    json.dump(merged, sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
