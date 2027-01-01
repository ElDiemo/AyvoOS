#!/usr/bin/env bash
# Install the AYVO Claude Code guard on the DEV server (audit phase 1). Run by the owner:
#
#   sudo ops/claude-guard/install.sh --check  <commit>   validate and show the plan (writes nothing)
#   sudo ops/claude-guard/install.sh --apply  <commit>   install exactly that commit (full SHA on origin/main)
#   sudo /usr/local/lib/ayvo-claude-guard/install.sh --remove   uninstall (needs no checkout or git)
#
# Trust: the owner approves one commit (compared with the merge commit on GitHub) and checks before
# sudo that this checkout's ops/claude-guard equals origin/main, because root runs this script from
# the agent-owned checkout. Root then runs code of that commit only: this script and, from the
# verified archive, settings_merge.py (the hook itself runs as the agent user). Git runs only as the
# agent user (no git as root, no change of git's safe.directory, replace objects ignored); the
# commit must be on origin/main and ops/claude-guard must equal it, so the running installer is the
# approved one. Root verifies the unpacked archive itself: every file's git blob hash must equal the
# commit's tree (no links, no export substitutions, nothing extra or missing). The tests run as the
# agent user on a separate copy. Every check happens before the first write.
#
# State (root-only record, /var/lib/ayvo-claude-guard): whether managed settings existed before the
# first installation (+ an exact copy with owner, mode and times), and one metadata file with the
# hash of the managed settings this installer wrote and its commit (replaced in one rename). The
# administrator's existing settings are merged, never dropped (settings_merge.py; a conflicting
# value stops the installation), and keep their owner, group and mode; existing directories are
# never changed; a layout the agent user cannot read is refused before any write. An update keeps
# the last working program, settings and metadata until the new pair passed its smoke test; any
# failure after the first write restores the previous state (or, on a first installation, the state
# before it). --remove restores the original settings only when the installed ones are unchanged; a
# missing record means "not installed" (nothing touched); anything ambiguous is refused with the
# reason, nothing changed.
#
# Installed: /usr/local/lib/ayvo-claude-guard/ (guard.py, claude_guard/, install.sh; root:root),
# /etc/claude-code/managed-settings.json, /etc/ayvo/claude-guard/{approvals/,public-denylist.txt}
# (kept on removal), /opt/ayvo/state/claude-guard/ (audit log, agent user; kept on removal).
#
# Tests: AYVO_GUARD_TEST_ROOT=<dir> (unprivileged callers only) prefixes every system path with
# <dir>; AYVO_GUARD_TEST_FAIL=copy|managed-tmp|managed|smoke|metadata injects a failure and
# AYVO_GUARD_TEST_TRACE=<file> records modes at those points (tests/test_install.py).
set -euo pipefail
umask 022
MODE="${1:-}"; COMMIT="${2:-}"
SELF="$(readlink -f "${BASH_SOURCE[0]}")"
SRC="$(dirname "$SELF")"
AGENT_USER="${AYVO_AGENT_USER:-ayvo}"

T="${AYVO_GUARD_TEST_ROOT:-}"
if [[ -n $T ]]; then
  [[ $EUID -ne 0 ]] || { echo "AYVO_GUARD_TEST_ROOT is for unprivileged tests only" >&2; exit 2; }
  [[ $T == /* && -d $T ]] || { echo "AYVO_GUARD_TEST_ROOT must be an existing absolute directory" >&2; exit 2; }
  OWN=(); FAIL_AT="${AYVO_GUARD_TEST_FAIL:-}"; TRACE="${AYVO_GUARD_TEST_TRACE:-}"
else
  OWN=(-o root -g root); FAIL_AT=""; TRACE=""
fi
DEST=$T/usr/local/lib/ayvo-claude-guard
MANAGED_DIR=$T/etc/claude-code
MANAGED=$MANAGED_DIR/managed-settings.json
CONF=$T/etc/ayvo/claude-guard
STATE=$T/opt/ayvo/state/claude-guard
RECORD=$T/var/lib/ayvo-claude-guard
META=$RECORD/installed            # line 1: sha256 of the installed managed settings, line 2: commit,
                                  # line 3: their mode, owner and group ("640 0 0")

die() { echo "$*" >&2; exit 1; }
sha() { sha256sum "$1" | cut -d' ' -f1; }
as_agent() {  # root runs nothing of the agent's as root; tests and unprivileged callers run as themselves
  if [[ $EUID -eq 0 && -z $T ]]; then runuser -u "$AGENT_USER" -- "$@"; else "$@"; fi
}
point() {  # test hooks: trace the modes of the settings, then maybe fail here
  if [[ -n $TRACE ]]; then
    local f; for f in "$MANAGED_DIR" "$MANAGED" "$MANAGED.guard-tmp"; do
      if [[ -e $f ]]; then echo "$1 $(stat -c '%a %u %g' "$f") $f" >> "$TRACE"; fi
    done
  fi
  [[ $FAIL_AT != "$1" ]] || { echo "test: injected failure at $1" >&2; return 1; }
}
copy_atomic() {  # exact copy (content, owner, mode, times) that replaces $2 in one rename
  cp -p "$1" "$2.guard-tmp" || return 1
  mv -f "$2.guard-tmp" "$2"
}
meta() { sed -n "${1}p" "$META" 2>/dev/null || true; }
perms() { stat -c '%a %u %g' "$1"; }

# --- the installation's current state (sets KIND=none|installed|ambiguous, WHY, MANAGED_IS) -----
inspect() {
  WHY=(); MANAGED_IS=other
  if [[ -e $RECORD && ! -r $RECORD ]]; then die "run with sudo: $RECORD is readable by root only"; fi
  local leftover
  for leftover in "$DEST.new" "$DEST.prev" "$MANAGED.guard-tmp" "$MANAGED.pre-guard" \
                  "$RECORD/managed.prev" "$RECORD/managed.prev.guard-tmp" "$META.guard-tmp"; do
    [[ ! -e $leftover && ! -L $leftover ]] || WHY+=("leftover of an interrupted or older run: $leftover")
  done
  [[ ! -L $MANAGED ]] || WHY+=("$MANAGED is a symbolic link")
  if [[ ! -e $RECORD ]]; then
    [[ ! -e $DEST ]] || WHY+=("$DEST exists without an installation record")
    if ((${#WHY[@]})); then KIND=ambiguous; else KIND=none; fi
    return 0
  fi
  local orig; orig="$(cat "$RECORD/original" 2>/dev/null || true)"
  case "$orig" in
    absent) ;;
    present)
      if [[ ! -f $RECORD/original.json || "$(sha "$RECORD/original.json")" != "$(cat "$RECORD/original.sha256" 2>/dev/null)" ]]; then
        WHY+=("the copy of the original managed settings is missing or damaged ($RECORD/original.json)")
      fi ;;
    *) WHY+=("the record does not say whether managed settings existed before ($RECORD/original)") ;;
  esac
  [[ "$(meta 1)" =~ ^[0-9a-f]{64}$ && "$(meta 2)" =~ ^[0-9a-f]{40}$ && "$(meta 3)" =~ ^[0-7]{3,4}\ [0-9]+\ [0-9]+$ ]] || WHY+=("the record's metadata ($META) are missing or damaged")
  if [[ -f $MANAGED && ! -L $MANAGED ]]; then
    local now; now="$(sha "$MANAGED")"
    # Content and owner, group and mode must all be as recorded: a narrower mode set by an
    # administrator after the installation must never be widened again by an update or removal.
    if [[ $now == "$(meta 1)" && "$(perms "$MANAGED")" == "$(meta 3)" ]]; then MANAGED_IS=installed
    elif [[ $orig == present && $now == "$(cat "$RECORD/original.sha256" 2>/dev/null)" \
            && "$(perms "$MANAGED")" == "$(perms "$RECORD/original.json")" ]]; then MANAGED_IS=original
    fi
  elif [[ ! -e $MANAGED && $orig == absent ]]; then MANAGED_IS=original
  fi
  if ((${#WHY[@]})); then KIND=ambiguous; else KIND=installed; fi
}
explain() { local w; echo "$1" >&2; for w in "${WHY[@]}"; do echo "  - $w" >&2; done; }
changed_by_other() {
  WHY=("$MANAGED changed since the installation: content, owner, group or mode (another administrator's edit?)")
  explain "refused — nothing changed. Restore the installed file or reconcile by hand (INSTALL.md):"
  exit 1
}

restore_original() {  # managed settings back to the state before the first installation
  if [[ "$(cat "$RECORD/original")" == present ]]; then
    copy_atomic "$RECORD/original.json" "$MANAGED" || return 1
    [[ "$(sha "$MANAGED")" == "$(cat "$RECORD/original.sha256")" ]]
  else
    rm -f "$MANAGED"
  fi
}
drop_created_dir() {  # /etc/claude-code only if this installer created it and it is empty again
  if [[ "$(cat "$RECORD/managed-dir" 2>/dev/null)" == created ]]; then rmdir "$MANAGED_DIR" 2>/dev/null || true; fi
}
ensure_dir() {  # create a missing directory; an existing one keeps its owner, group and mode
  local mode=$1; shift
  local d; for d in "$@"; do [[ -d $d ]] || install -d "${OWN[@]}" -m "$mode" "$d"; done
}

# --- remove: needs no checkout, git or argument ---------------------------------------------------
if [[ $MODE == --remove ]]; then
  [[ $EUID -eq 0 || -n $T ]] || die "run with sudo"
  inspect
  case "$KIND" in
    none) echo "not installed (no record in $RECORD) — nothing changed"; exit 0 ;;
    ambiguous) explain "the installation state is ambiguous — nothing changed:"; exit 1 ;;
  esac
  case "$MANAGED_IS" in
    installed) restore_original ;;
    original) ;;  # an earlier removal stopped after restoring; finish it
    *) changed_by_other ;;
  esac
  rm -rf "$DEST"
  drop_created_dir
  rm -rf "$RECORD"
  echo "removed: managed settings are as before the first installation (approvals, denylist and audit kept)"
  exit 0
fi

case "$MODE" in
  --check|--apply) ;;
  *) echo "usage: $0 --check <commit> | --apply <commit> | --remove" >&2; exit 2 ;;
esac
[[ $MODE == --check || $EUID -eq 0 || -n $T ]] || die "run with sudo"
[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || die "name the approved commit as a full 40-character SHA (the merge commit on origin/main)"

# --- validation: everything before the first write -----------------------------------------------
REPO="$(cd "$SRC/../.." && pwd -P)"
git_() { as_agent env GIT_NO_REPLACE_OBJECTS=1 git -C "$REPO" "$@"; }
PATHS=(ops/claude-guard ops/dev-lifecycle/ayvo_dev/databases.py)
[[ "$(git_ rev-parse --show-toplevel)" == "$REPO" ]] || die "$SRC is not inside a git checkout"
git_ cat-file -e "$COMMIT^{commit}" 2>/dev/null || die "commit $COMMIT is not in this checkout (git fetch first)"
git_ merge-base --is-ancestor "$COMMIT" refs/remotes/origin/main || die "commit $COMMIT is not on origin/main — install only a merged commit"
[[ -z "$(git_ status --porcelain --untracked-files=all -- ops/claude-guard)" ]] \
  && git_ diff --quiet "$COMMIT" -- ops/claude-guard \
  || die "ops/claude-guard in this checkout differs from $COMMIT — check out that commit (the installer must be the approved one)"

inspect
case "$KIND" in
  none) ACTION=first ;;
  installed) [[ $MANAGED_IS == installed ]] || changed_by_other; ACTION=update ;;
  *) explain "the installation state is ambiguous — nothing changed:"; exit 1 ;;
esac
[[ ! -L $MANAGED_DIR ]] || die "$MANAGED_DIR is a symbolic link — refused"
[[ ! -e $MANAGED || -f $MANAGED ]] || die "$MANAGED is not a regular file — refused"
# Claude Code runs as the agent user and must be able to read the managed settings; their existing
# owner, group and mode are kept, so a layout it cannot read is refused instead of being changed.
if [[ -e $MANAGED_DIR ]] && ! as_agent test -x "$MANAGED_DIR"; then
  die "unsupported layout: $AGENT_USER cannot enter $MANAGED_DIR — refused, nothing changed (adjust it by hand first)"
fi
if [[ -e $MANAGED ]] && ! as_agent test -r "$MANAGED"; then
  die "unsupported layout: $AGENT_USER cannot read $MANAGED — refused, nothing changed (adjust it by hand first)"
fi

ROOT_TMP="$(mktemp -d)"; chmod 0700 "$ROOT_TMP"          # root only: the copy that is installed
TEST_TMP="$(mktemp -d)"                                   # agent-owned: the copy that is tested
CHANGED=0; CODE_SWAPPED=0; MANAGED_TOUCHED=0

rollback() {
  set +e
  local ok=1
  if [[ -e $DEST.prev ]]; then
    rm -rf "$DEST"; mv "$DEST.prev" "$DEST" || ok=0
  elif ((CODE_SWAPPED)) && [[ $ACTION == first ]]; then
    rm -rf "$DEST" || ok=0
  fi
  rm -rf "$DEST.new"; rm -f "$MANAGED.guard-tmp" "$RECORD/managed.prev.guard-tmp" "$META.guard-tmp"
  if [[ $ACTION == update ]]; then
    if ((MANAGED_TOUCHED)); then copy_atomic "$RECORD/managed.prev" "$MANAGED" || ok=0; fi
    if ((ok)); then rm -f "$RECORD/managed.prev"; fi
  else
    if ((MANAGED_TOUCHED)); then restore_original || ok=0; fi
    if ((ok)); then drop_created_dir; rm -rf "$RECORD"; fi
  fi
  if ((ok)); then echo "rolled back: the previous program, managed settings and record are in place" >&2
  else echo "ROLLBACK INCOMPLETE — record kept in $RECORD; restore by hand (INSTALL.md)" >&2; fi
}
on_exit() {
  local rc=$?
  if ((rc != 0 && CHANGED)); then rollback; fi
  rm -rf "$ROOT_TMP" "$TEST_TMP"
  exit "$rc"
}
trap on_exit EXIT

git_ archive "$COMMIT" "${PATHS[@]}" > "$ROOT_TMP/guard.tar"
git_ ls-tree -r -z --full-tree "$COMMIT" -- "${PATHS[@]}" > "$ROOT_TMP/tree.lst"
FORMAT="$(git_ rev-parse --show-object-format)"
if tar -tvf "$ROOT_TMP/guard.tar" | grep -qvE '^[-d]'; then die "the archive contains links or special files — refused"; fi
mkdir "$ROOT_TMP/src"
tar -x --no-same-owner --no-same-permissions -C "$ROOT_TMP/src" -f "$ROOT_TMP/guard.tar"
# Root's own check that the unpacked files are exactly the commit's blobs (by content hash).
/usr/bin/python3 -I - "$ROOT_TMP/src" "$ROOT_TMP/tree.lst" "$FORMAT" <<'PY' || die "the archive does not match commit $COMMIT — refused"
import hashlib, os, sys
root, listing, algo = sys.argv[1], sys.argv[2], sys.argv[3]
if algo not in ("sha1", "sha256"):
    sys.exit(f"unknown object format {algo}")
want = {}
for entry in open(listing, "rb").read().split(b"\0"):
    if not entry:
        continue
    meta, path = entry.split(b"\t", 1)
    mode, kind, oid = meta.decode().split()
    if kind != "blob" or mode not in ("100644", "100755"):
        sys.exit(f"unsupported tree entry {mode} {kind} {path!r}")
    want[os.fsdecode(path)] = oid
have = {}
for d, dirs, files in os.walk(root):
    for f in files:
        p = os.path.join(d, f)
        if os.path.islink(p) or not os.path.isfile(p):
            sys.exit(f"not a regular file: {p}")
        data = open(p, "rb").read()
        have[os.path.relpath(p, root)] = hashlib.new(algo, b"blob %d\0" % len(data) + data).hexdigest()
if have != want:
    diff = sorted(set(have.items()) ^ set(want.items()))
    sys.exit(f"archive and commit differ: {diff[:5]}")
PY
tar -x --no-same-owner --no-same-permissions -C "$TEST_TMP" -f "$ROOT_TMP/guard.tar"
if [[ $EUID -eq 0 && -z $T ]]; then chown -R "$AGENT_USER" "$TEST_TMP"; fi
# From inside the test copy: `python -m` puts the working directory first on the module path.
if ! (cd "$TEST_TMP/ops/claude-guard/tests" && as_agent env -i PATH=/usr/bin:/bin PYTHONDONTWRITEBYTECODE=1 \
  PYTHONPATH="$TEST_TMP/ops/claude-guard:$TEST_TMP/ops/claude-guard/tests" \
  /usr/bin/python3 -m unittest discover -s "$TEST_TMP/ops/claude-guard/tests" -t "$TEST_TMP/ops/claude-guard/tests" \
  -p 'test_rules.py') > "$ROOT_TMP/tests.log" 2>&1; then
  tail -n 20 "$ROOT_TMP/tests.log" >&2
  die "guard tests fail at $COMMIT — nothing changed"
fi
G="$ROOT_TMP/src/ops/claude-guard"

# The settings to install: the administrator's original (if any) merged with the guard's. The
# result keeps the original's owner, group and mode (REF); without one it is root:root 0644.
if [[ $ACTION == first ]]; then REF="$MANAGED"; else REF="$RECORD/original.json"; fi
[[ -f $REF ]] || REF=""
/usr/bin/python3 -I "$G/claude_guard/settings_merge.py" "${REF:--}" "$G/managed-settings.json" > "$ROOT_TMP/managed.json" \
  || die "the existing managed settings cannot be merged — nothing changed"
TARGET_SHA="$(sha "$ROOT_TMP/managed.json")"

echo "Commit:     $COMMIT ($(git_ log -1 --format=%s "$COMMIT" | cut -c1-60))"
echo "Action:     $ACTION installation"
echo "Guard:      $DEST (root-owned copy of that commit, verified blob by blob)"
if [[ -z $REF ]]; then echo "Managed:    $MANAGED = the guard's settings (no earlier managed settings)"
else echo "Managed:    $MANAGED = the earlier managed settings + the guard's (merged, nothing dropped; owner and mode kept; original kept in $RECORD)"; fi
echo "Kept:       existing directories unchanged; $CONF/approvals, $CONF/public-denylist.txt, audit $STATE"
if [[ $MODE == --check ]]; then echo "check only — nothing changed"; exit 0; fi

# --- installation: from here on, any failure rolls back ------------------------------------------
CHANGED=1
if [[ $ACTION == first ]]; then
  install -d "${OWN[@]}" -m 0700 "$RECORD"
  if [[ -e $MANAGED_DIR ]]; then echo existed > "$RECORD/managed-dir"; else echo created > "$RECORD/managed-dir"; fi
  if [[ -f $MANAGED ]]; then
    cp -p "$MANAGED" "$RECORD/original.json"
    sha "$RECORD/original.json" > "$RECORD/original.sha256"
    echo present > "$RECORD/original"
  else
    echo absent > "$RECORD/original"
  fi
else
  copy_atomic "$MANAGED" "$RECORD/managed.prev"
fi

install -d "${OWN[@]}" -m 0755 "$DEST.new" "$DEST.new/claude_guard"
install "${OWN[@]}" -m 0755 "$G/guard.py" "$G/install.sh" "$DEST.new/"
install "${OWN[@]}" -m 0644 "$G"/claude_guard/*.py "$DEST.new/claude_guard/"
point copy
ensure_dir 0755 "$MANAGED_DIR" "$CONF" "$CONF/approvals"
[[ -e $CONF/public-denylist.txt ]] || install "${OWN[@]}" -m 0644 /dev/null "$CONF/public-denylist.txt"
if [[ ! -d $STATE ]]; then
  if [[ -n $T ]]; then install -d -m 0750 "$STATE"; else install -d -o "$AGENT_USER" -g "$AGENT_USER" -m 0750 "$STATE"; fi
fi

CODE_SWAPPED=1
if [[ -e $DEST ]]; then mv "$DEST" "$DEST.prev"; fi
mv "$DEST.new" "$DEST"

# The new settings file is private (0600) until it carries the original's owner, group and mode.
MANAGED_TOUCHED=1
install "${OWN[@]}" -m 0600 "$ROOT_TMP/managed.json" "$MANAGED.guard-tmp"
if [[ -n $REF ]]; then
  chown --reference="$REF" "$MANAGED.guard-tmp"
  chmod --reference="$REF" "$MANAGED.guard-tmp"
else
  chmod 0644 "$MANAGED.guard-tmp"
fi
point managed-tmp
mv -f "$MANAGED.guard-tmp" "$MANAGED"
point managed

# Smoke test of the installed pair as the agent user: a secret read is blocked, ls is allowed.
PROBE_ENV=(PATH=/usr/bin:/bin)
if [[ -n $T ]]; then PROBE_ENV+=("AYVO_GUARD_AUDIT=$STATE/audit.jsonl"); fi
probe() {
  local rc=0
  printf '%s' "$1" | as_agent env -i "${PROBE_ENV[@]}" /usr/bin/python3 -I "$DEST/guard.py" pre >/dev/null 2>&1 || rc=$?
  echo "$rc"
}
blocked=$(probe '{"tool_name":"Bash","tool_input":{"command":"cat /opt/ayvo/secrets/x"},"cwd":"/tmp"}')
allowed=$(probe '{"tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}')
if [[ $FAIL_AT == smoke ]]; then allowed=injected; fi
if [[ $blocked != 2 || $allowed != 0 || "$(sha "$MANAGED")" != "$TARGET_SHA" ]] || ! as_agent test -r "$MANAGED"; then
  die "smoke test failed (blocked=$blocked allowed=$allowed)"
fi

# Commit the new pair: the metadata change in one rename (the previous stay valid until then),
# then drop the previous program and settings.
printf '%s\n%s\n%s\n' "$TARGET_SHA" "$COMMIT" "$(perms "$MANAGED")" > "$META.guard-tmp"
point metadata
mv -f "$META.guard-tmp" "$META"
CHANGED=0
rm -rf "$DEST.prev"
rm -f "$RECORD/managed.prev"
echo "installed $COMMIT; smoke test OK. Start new Claude Code sessions to load the managed settings."
echo "Uninstall: sudo $DEST/install.sh --remove"
