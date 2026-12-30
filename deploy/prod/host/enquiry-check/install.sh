#!/usr/bin/env bash
# AYVO OS — install the PROD enquiry intake check (ADR 0054, docs/036 §11). Root, on AyvoOS-PROD only:
#   sudo bash deploy/prod/host/enquiry-check/install.sh --check   # prerequisites only, changes nothing
#   sudo bash deploy/prod/host/enquiry-check/install.sh           # installs and enables the timer
# Installs /usr/local/sbin/ayvo-prod-enquiry-check and its service + timer; touches no container, no
# firewall and no other unit. Idempotent. Undo: sudo bash deploy/prod/host/enquiry-check/install.sh --remove
set -Eeuo pipefail
umask 022
[[ $(id -u) == 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../prod-host.sh
source "$HERE/../prod-host.sh"
assert_prod_host || exit 1
fail() { echo "enquiry-check/install.sh: $*" >&2; exit 1; }
for cmd in docker jq systemctl awk; do command -v "$cmd" >/dev/null || fail "$cmd is missing"; done
readonly UNITS="ayvo-prod-enquiry-check.service ayvo-prod-enquiry-check.timer"
case ${1:-} in
  --check)
    echo "prerequisites OK"
    exit 0
    ;;
  --remove)
    systemctl disable --now ayvo-prod-enquiry-check.timer 2>/dev/null || true
    for u in $UNITS; do rm -f "/etc/systemd/system/$u"; done
    rm -f /usr/local/sbin/ayvo-prod-enquiry-check
    systemctl daemon-reload
    echo "removed the enquiry check"
    exit 0
    ;;
  '') ;;
  *) fail "unknown argument: $1" ;;
esac
install -m 755 "$HERE/ayvo-prod-enquiry-check" /usr/local/sbin/ayvo-prod-enquiry-check
for u in $UNITS; do install -m 644 "$HERE/$u" "/etc/systemd/system/$u"; done
systemctl daemon-reload
systemctl enable --now ayvo-prod-enquiry-check.timer
systemctl start ayvo-prod-enquiry-check.service || true
systemctl --no-pager status ayvo-prod-enquiry-check.service | tail -n 3 || true
echo "Failures show in: systemctl --failed; journalctl -u ayvo-prod-enquiry-check -p err"
