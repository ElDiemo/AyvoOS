#!/usr/bin/env bash
# Install the AYVO Claude Code guard on the DEV server (audit phase 1). Run by the owner:
#
#   sudo ops/claude-guard/install.sh --check    show the plan and the commit (changes nothing)
#   sudo ops/claude-guard/install.sh --apply    install from the committed HEAD of this checkout
#   sudo ops/claude-guard/install.sh --remove   uninstall (restores the previous managed settings)
#
# The agent user owns the repository and /opt/ayvo, so nothing from there runs as root: git itself
# runs as the agent user (its config is agent-controlled), root only unpacks the archive (no owners,
# no modes, no symlinks) into a root-only directory that is installed, while the tests run as the
# agent user on a separate copy. The installed copy lives under root-owned parents:
#   /usr/local/lib/ayvo-claude-guard/       guard.py + claude_guard/ (root:root)
#   /etc/claude-code/managed-settings.json  deny rules + hooks (highest settings precedence)
#   /etc/ayvo/claude-guard/approvals/       root-owned approval files for one consented change
#   /etc/ayvo/claude-guard/public-denylist.txt  private terms that must never reach GitHub
#   /opt/ayvo/state/claude-guard/           audit log of blocked calls (written by the agent user)
set -euo pipefail
MODE="${1:---check}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(git -C "$SRC" rev-parse --show-toplevel)"
AGENT_USER="${AYVO_AGENT_USER:-ayvo}"
DEST=/usr/local/lib/ayvo-claude-guard
MANAGED=/etc/claude-code/managed-settings.json
CONF=/etc/ayvo/claude-guard
STATE=/opt/ayvo/state/claude-guard
git_() {  # as the agent user when root (its git config is agent-controlled), else as the caller
  if [[ $EUID -eq 0 ]]; then runuser -u "$AGENT_USER" -- git -C "$REPO" "$@"; else git -C "$REPO" "$@"; fi
}

plan() {
  echo "Commit:        $(git_ rev-parse HEAD) ($(git_ log -1 --format=%s | cut -c1-60))"
  echo "               compare with the merged commit on GitHub before --apply"
  echo "Guard:         $DEST (root-owned, from git archive of that commit)"
  if [[ -e $MANAGED ]]; then echo "Managed:       $MANAGED exists — backed up to $MANAGED.pre-guard, then replaced"
  else echo "Managed:       $MANAGED (new)"; fi
  echo "Approvals:     $CONF/approvals    Denylist: $CONF/public-denylist.txt (kept)"
  echo "Audit:         $STATE (owner $AGENT_USER)"
}

case "$MODE" in
  --check) plan; exit 0 ;;
  --apply|--remove) [[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; } ;;
  *) echo "usage: $0 --check|--apply|--remove" >&2; exit 2 ;;
esac

restore_managed() {
  if [[ -e $MANAGED.pre-guard ]]; then mv -f "$MANAGED.pre-guard" "$MANAGED"; else rm -f "$MANAGED"; fi
}

if [[ $MODE == --remove ]]; then
  restore_managed
  rm -rf "$DEST"
  echo "removed (approvals, denylist and audit kept)"; exit 0
fi

plan
[[ -z "$(git_ status --porcelain -- ops/claude-guard)" ]] \
  || { echo "ops/claude-guard has uncommitted changes — install only a clean, merged commit" >&2; exit 1; }

ROOT_TMP="$(mktemp -d)"; chmod 0700 "$ROOT_TMP"          # root only: the copy that is installed
TEST_TMP="$(mktemp -d)"                                   # agent-owned: the copy that is tested
trap 'rm -rf "$ROOT_TMP" "$TEST_TMP"' EXIT
git_ archive HEAD ops/claude-guard ops/dev-lifecycle/ayvo_dev/databases.py > "$ROOT_TMP/guard.tar"
if tar -tvf "$ROOT_TMP/guard.tar" | grep -qvE '^[-d]'; then
  echo "the archive contains links or special files — refused" >&2; exit 1
fi
tar -x --no-same-owner --no-same-permissions -C "$ROOT_TMP" -f "$ROOT_TMP/guard.tar"
tar -x --no-same-owner --no-same-permissions -C "$TEST_TMP" -f "$ROOT_TMP/guard.tar"
chown -R "$AGENT_USER" "$TEST_TMP"
runuser -u "$AGENT_USER" -- env -i PATH=/usr/bin:/bin PYTHONDONTWRITEBYTECODE=1 \
  PYTHONPATH="$TEST_TMP/ops/claude-guard:$TEST_TMP/ops/claude-guard/tests" \
  /usr/bin/python3 -m unittest discover -s "$TEST_TMP/ops/claude-guard/tests" -t "$TEST_TMP/ops/claude-guard/tests" >/dev/null 2>&1 \
  || { echo "guard tests fail — nothing installed" >&2; exit 1; }
G="$ROOT_TMP/ops/claude-guard"
/usr/bin/python3 -I -c 'import json,sys; json.load(open(sys.argv[1]))' "$G/managed-settings.json"

install -d -o root -g root -m 0755 "$DEST" "$DEST/claude_guard" /etc/claude-code "$CONF" "$CONF/approvals"
install -o root -g root -m 0755 "$G/guard.py" "$DEST/guard.py"
install -o root -g root -m 0644 "$G"/claude_guard/*.py "$DEST/claude_guard/"
[[ -e $CONF/public-denylist.txt ]] || install -o root -g root -m 0644 /dev/null "$CONF/public-denylist.txt"
install -d -o "$AGENT_USER" -g "$AGENT_USER" -m 0750 "$STATE"
if [[ -e $MANAGED && ! -e $MANAGED.pre-guard ]]; then cp -p "$MANAGED" "$MANAGED.pre-guard"; fi
install -o root -g root -m 0644 "$G/managed-settings.json" "$MANAGED"

# Smoke test of the installed hook as the agent user: a secret read is blocked, ls is allowed.
probe() { printf '%s' "$1" | runuser -u "$AGENT_USER" -- /usr/bin/python3 -I "$DEST/guard.py" pre >/dev/null 2>&1; echo $?; }
blocked=$(probe '{"tool_name":"Bash","tool_input":{"command":"cat /opt/ayvo/secrets/x"},"cwd":"/tmp"}')
allowed=$(probe '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}')
if [[ $blocked != 2 || $allowed != 0 ]]; then
  restore_managed
  echo "smoke test failed (blocked=$blocked allowed=$allowed) — previous managed settings restored" >&2
  exit 1
fi
echo "installed; smoke test OK. Start new Claude Code sessions to load the managed settings."
