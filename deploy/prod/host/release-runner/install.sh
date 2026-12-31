#!/usr/bin/env bash
# AYVO OS — install the PROD release runner (ADR 0056). Root, on AyvoOS-PROD only, once:
#   sudo bash deploy/prod/host/release-runner/install.sh '<the DEV deploy public key line>'
#   sudo bash deploy/prod/host/release-runner/install.sh --remove
# Installs /usr/local/sbin/ayvo-prod-release and /usr/local/sbin/ayvo-prod-gate (root:root 755),
# /etc/sudoers.d/ayvo-prod-release (checked with visudo before it is used) and adds the DEV deploy key
# to ~ayvo/.ssh/authorized_keys: only from DEV's tailnet address, `restrict` (no shell, pty or
# forwarding) and the forced command ayvo-prod-gate (release | upload | status). Touches no
# container, no firewall and no other sudo rule. Idempotent.
set -Eeuo pipefail
umask 022
[[ $(id -u) == 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../prod-host.sh
source "$HERE/../prod-host.sh"
assert_prod_host || exit 1
fail() { echo "release-runner/install.sh: $*" >&2; exit 1; }
for cmd in visudo runuser git getent install; do command -v "$cmd" >/dev/null || fail "$cmd is missing"; done
readonly DEV_TAILNET=100.96.86.50
readonly OWNER=ayvo
home="$(getent passwd "$OWNER" | cut -d: -f6)"
keys="$home/.ssh/authorized_keys"
if [[ ${1:-} == --remove ]]; then
  rm -f /etc/sudoers.d/ayvo-prod-release /usr/local/sbin/ayvo-prod-release /usr/local/sbin/ayvo-prod-gate
  [[ -f $keys ]] && sed -i '/ ayvo-dev-deploy$/d' "$keys"
  echo "release runner removed (sudo rule, command and the DEV deploy key)"
  exit 0
fi
key=${1:-}
[[ $key =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]] || fail "pass the DEV deploy public key (ssh-ed25519 …) as the only argument"
key="${key%% ayvo-dev-deploy*}"
key="$(awk '{ print $1, $2 }' <<<"$key")"
tmp="$(mktemp)"
install -m 0440 "$HERE/sudoers" "$tmp"
visudo -cf "$tmp" >/dev/null || { rm -f "$tmp"; fail "the sudo rule does not validate"; }
install -o root -g root -m 0755 "$HERE/ayvo-prod-release" /usr/local/sbin/ayvo-prod-release
install -o root -g root -m 0755 "$HERE/ayvo-prod-gate" /usr/local/sbin/ayvo-prod-gate
install -o root -g root -m 0440 "$tmp" /etc/sudoers.d/ayvo-prod-release
rm -f "$tmp"
install -d -o "$OWNER" -g "$OWNER" -m 0700 "$home/.ssh"
touch "$keys" && chown "$OWNER:$OWNER" "$keys" && chmod 0600 "$keys"
sed -i '/ ayvo-dev-deploy$/d' "$keys"
printf 'command="/usr/local/sbin/ayvo-prod-gate",restrict,from="%s" %s ayvo-dev-deploy\n' "$DEV_TAILNET" "$key" >>"$keys"
visudo -c >/dev/null || fail "sudo configuration does not validate after the change"
echo "release runner installed: sudo /usr/local/sbin/ayvo-prod-release <commit40> <deploy-prod args>"
echo "DEV deploy key: only from $DEV_TAILNET, forced command ayvo-prod-gate (no shell)"
