#!/usr/bin/env bash
# Install AYVO DEV lifecycle management on the DEV server (doc 075, ADR 0057). As user `ayvo`, no
# sudo. Installs exactly the given commit of origin/main (never a working copy):
#   - /opt/ayvo/lifecycle/<commit12>/  (package, hooks, bin/ayvo-dev), /opt/ayvo/lifecycle/current
#   - /opt/ayvo/bin/ayvo-dev  -> current/bin/ayvo-dev
#   - core.hooksPath of the main repository -> current/hooks (post-checkout records unmanaged worktrees)
#   - a managed crontab block (health every 5 min, daily report, weekly audit, maintenance)
#   - /opt/ayvo/lifecycle/config.json is created only if missing (never overwritten)
# Usage: ops/dev-lifecycle/install.sh --commit <sha> [--apply-maintenance]
#   --apply-maintenance  the scheduled maintenance applies its safe cleanups at ≥ 80 % disk
#                        (default: it only reports what it would do)
set -Eeuo pipefail
REPO=${AYVO_DEV_REPO:-/opt/ayvo/repos/AyvoOS}
BASE=/opt/ayvo/lifecycle
commit="" apply=""
while (($#)); do
  case $1 in
    --commit) commit=${2:?}; shift 2 ;;
    --apply-maintenance) apply=" --apply"; shift ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
[[ $commit =~ ^[0-9a-f]{40}$ ]] || { echo "--commit <40-char sha> required" >&2; exit 2; }
[[ $(id -un) == ayvo ]] || { echo "run as ayvo" >&2; exit 2; }
git -C "$REPO" fetch -q origin main
git -C "$REPO" merge-base --is-ancestor "$commit" origin/main ||
  { echo "$commit is not on origin/main: only merged code is installed" >&2; exit 2; }

dest=$BASE/${commit:0:12}
if [[ ! -d $dest ]]; then
  tmp=$(mktemp -d "$BASE/.new.XXXXXX")
  git -C "$REPO" archive "$commit" ops/dev-lifecycle/ayvo_dev ops/dev-lifecycle/hooks scripts/ayvo-dev |
    tar -x -C "$tmp"
  mkdir -p "$tmp/pkg/bin"
  mv "$tmp/ops/dev-lifecycle/ayvo_dev" "$tmp/ops/dev-lifecycle/hooks" "$tmp/pkg/"
  mv "$tmp/scripts/ayvo-dev" "$tmp/pkg/bin/ayvo-dev"
  chmod -R go-w "$tmp/pkg"
  mv "$tmp/pkg" "$dest"
  rm -rf "$tmp"
fi
ln -sfn "$dest" "$BASE/current.new" && mv -T "$BASE/current.new" "$BASE/current"
mkdir -p /opt/ayvo/bin /opt/ayvo/state/lifecycle
chmod 700 /opt/ayvo/state/lifecycle
ln -sfn "$BASE/current/bin/ayvo-dev" /opt/ayvo/bin/ayvo-dev
git -C "$REPO" config core.hooksPath "$BASE/current/hooks"

if [[ ! -f $BASE/config.json ]]; then
  umask 077
  cat >"$BASE/config.json" <<'JSON'
{
  "keep_releases": 3,
  "min_age_days": 7,
  "artifact_min_age_days": 14,
  "db_min_age_hours": 24,
  "build_min_free_gib": 10,
  "thresholds": [70, 80, 90],
  "auto_apply": false,
  "keep_image_ids": [],
  "alert_to": null,
  "alert_from": null,
  "smtp_host": null
}
JSON
fi

log=/opt/ayvo/state/lifecycle/cron.log
block=$(cat <<CRON
# AYVO DEV lifecycle — managed block (ops/dev-lifecycle/install.sh; doc 075)
*/5 * * * * AYVO_DEV_ACTOR=cron /opt/ayvo/bin/ayvo-dev health >>$log 2>&1
17 6 * * * AYVO_DEV_ACTOR=cron /opt/ayvo/bin/ayvo-dev health --report >>$log 2>&1
41 6 * * 1 AYVO_DEV_ACTOR=cron /opt/ayvo/bin/ayvo-dev wt audit >>$log 2>&1
*/30 * * * * AYVO_DEV_ACTOR=cron /opt/ayvo/bin/ayvo-dev maintain$apply >>$log 2>&1
# AYVO DEV lifecycle — end
CRON
)
current=$(crontab -l 2>/dev/null || true)
cleaned=$(awk '/^# AYVO DEV lifecycle — managed block/{skip=1} !skip{print} /^# AYVO DEV lifecycle — end/{skip=0}' <<<"$current")
printf '%s\n%s\n' "$cleaned" "$block" | sed '/^$/N;/^\n$/D' | crontab -
echo "installed ${commit:0:12}: /opt/ayvo/bin/ayvo-dev, hooksPath, crontab block (maintenance:${apply:- dry run})"
