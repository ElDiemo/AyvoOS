#!/usr/bin/env bash
# Install the AYVO Claude Code guard on the DEV server (audit phase 1). Run by the owner:
#
#   sudo ops/claude-guard/install.sh --check    show what would change (default; changes nothing)
#   sudo ops/claude-guard/install.sh --apply    install
#   sudo ops/claude-guard/install.sh --remove   uninstall (restores the previous managed settings)
#
# Installs root-owned copies, so an agent session can neither edit nor disable them:
#   /opt/ayvo/claude-guard/            guard.py + claude_guard/ (root:root, 0755/0644)
#   /etc/claude-code/managed-settings.json  deny rules + hooks (highest settings precedence)
#   /etc/ayvo/claude-guard/approvals/  root-owned approval files the owner creates for one consented
#                                      change, e.g. `ci-edit` (remove it when the change is merged)
#   /etc/ayvo/claude-guard/public-denylist.txt  private terms that must never reach GitHub (0644;
#                                      one per line, # comments) — filled by the owner, never in git
#   /opt/ayvo/state/claude-guard/      audit log of blocked calls (owned by the agent user)
set -euo pipefail
MODE="${1:---check}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_USER="${AYVO_AGENT_USER:-ayvo}"
DEST=/opt/ayvo/claude-guard
MANAGED=/etc/claude-code/managed-settings.json
CONF=/etc/ayvo/claude-guard
STATE=/opt/ayvo/state/claude-guard

plan() {
  echo "Source:        $SRC"
  echo "Guard:         $DEST (root-owned copy of guard.py, claude_guard/)"
  if [[ -e $MANAGED ]]; then echo "Managed:       $MANAGED EXISTS — will be backed up to $MANAGED.pre-guard and replaced"
  else echo "Managed:       $MANAGED (new)"; fi
  echo "Approvals:     $CONF/approvals (root, 0755)"
  echo "Denylist:      $CONF/public-denylist.txt (kept if present)"
  echo "Audit:         $STATE (owner $AGENT_USER)"
  echo "Self-test:     python3 unittest of the installed copy"
}

case "$MODE" in
  --check) plan; exit 0 ;;
  --apply|--remove) [[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; } ;;
  *) echo "usage: $0 --check|--apply|--remove" >&2; exit 2 ;;
esac

if [[ $MODE == --remove ]]; then
  if [[ -e $MANAGED.pre-guard ]]; then mv -f "$MANAGED.pre-guard" "$MANAGED"; else rm -f "$MANAGED"; fi
  rm -rf "$DEST"
  echo "removed (approvals, denylist and audit kept)"; exit 0
fi

plan
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$SRC:$SRC/tests" python3 -m unittest discover -s "$SRC/tests" -t "$SRC/tests" >/dev/null 2>&1 \
  || { echo "guard tests fail — nothing installed" >&2; exit 1; }
python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$SRC/managed-settings.json"

install -d -o root -g root -m 0755 "$DEST" "$DEST/claude_guard" /etc/claude-code "$CONF" "$CONF/approvals"
install -o root -g root -m 0755 "$SRC/guard.py" "$DEST/guard.py"
install -o root -g root -m 0644 "$SRC"/claude_guard/*.py "$DEST/claude_guard/"
[[ -e $CONF/public-denylist.txt ]] || install -o root -g root -m 0644 /dev/null "$CONF/public-denylist.txt"
install -d -o "$AGENT_USER" -g "$AGENT_USER" -m 0750 "$STATE"
[[ -e $MANAGED && ! -e $MANAGED.pre-guard ]] && cp -p "$MANAGED" "$MANAGED.pre-guard"
install -o root -g root -m 0644 "$SRC/managed-settings.json" "$MANAGED"

# Smoke test of the installed hook as the agent user: a secret read is blocked, ls is allowed.
blocked=$(printf '%s' '{"tool_name":"Bash","tool_input":{"command":"cat /opt/ayvo/secrets/x"},"cwd":"/tmp"}' \
  | runuser -u "$AGENT_USER" -- /usr/bin/python3 "$DEST/guard.py" pre >/dev/null 2>&1; echo $?)
allowed=$(printf '%s' '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}' \
  | runuser -u "$AGENT_USER" -- /usr/bin/python3 "$DEST/guard.py" pre >/dev/null 2>&1; echo $?)
[[ $blocked == 2 && $allowed == 0 ]] || { echo "smoke test failed (blocked=$blocked allowed=$allowed)" >&2; exit 1; }
echo "installed; smoke test OK. Start a new Claude Code session (or /hooks) to load the managed settings."
