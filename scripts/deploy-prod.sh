#!/usr/bin/env bash
# AYVO OS — deploy PRODUCTION (https://os.ayvo.co) on AyvoOS-PROD. Doc 036, ADR 0033; the public
# QR edge (https://<QR host>/<token>): doc 037, ADR 0035.
#
# Manual, by the owner, one approved release at a time. There is no CI/CD.
#
# Usage:
#   scripts/deploy-prod.sh --check   --release <commit>   verify host, env files, release and Compose
#                                                         configuration (exports the release; starts,
#                                                         builds and migrates nothing)
#   scripts/deploy-prod.sh --release <commit>             export, build, back up, migrate, start, verify
#   scripts/deploy-prod.sh --rollback <release>           start the images of an earlier release again
#                                                         (no build, no migration; doc 036 §7); over
#                                                         the bottle-cycle chain only before its first
#                                                         write (api/web paused while it is read)
#   scripts/deploy-prod.sh --bootstrap-admin --email <e-mail> --name "<name>"
#                                                         the one-time first administrator (doc 021 §8)
#   scripts/deploy-prod.sh --activate-bootstrap --email <e-mail> [--resend]
#                                                         e-mail the native activation link to that
#                                                         existing, not yet activated bootstrap ADMIN
#                                                         (doc 038 §4; nobody else, nothing created);
#                                                         --resend: a new link, the old one stops
#   scripts/deploy-prod.sh --marketing --image-archive <file> --expect-image <sha256:id>
#                          --expect-digest <sha256>       the public marketing site alone (ADR 0040):
#                                                         load EXACTLY the image accepted on DEV (its
#                                                         archive from deploy-marketing-dev.sh), refuse
#                                                         any other image ID or content digest, replace
#                                                         only the `marketing` container (previous one
#                                                         restored if the new one fails), then require
#                                                         the released site over valid HTTPS (apex+www)
#   scripts/deploy-prod.sh --marketing-rollback <release> start an earlier marketing image again (the
#                                                         same strict checks); <release> =
#                                                         <revision12>-<image12> from marketing.log
#   scripts/deploy-prod.sh --portal --image-archive <file> --expect-image <sha256:id>
#                          --expect-archive <sha256:hex>
#                                                         the hotel portal unit alone (doc 064 A1):
#                                                         load EXACTLY the portal-web image accepted on
#                                                         DEV, replace only `portal-web` (previous one
#                                                         restored if it fails), verify it privately and
#                                                         — with PORTAL_PUBLIC=on — over valid HTTPS
#   scripts/deploy-prod.sh --portal-rollback <release>    start an earlier portal-web image again;
#                                                         <release> = <revision12>-<image12> (portal.log)
#   scripts/deploy-prod.sh --portal-stop                  stop and remove only `portal-web` (the fast
#                                                         stop; the complete disable is doc 064 §3)
#   scripts/deploy-prod.sh --enquiry --image-archive <file> --expect-image <sha256:id>
#                          --expect-archive <sha256:hex>
#                                                         the website's enquiry intake alone (ADR 0054):
#                                                         load EXACTLY the image accepted on DEV (archive
#                                                         from deploy-enquiry-dev.sh), replace only
#                                                         `enquiry` (previous one restored, else stopped),
#                                                         verify it over valid HTTPS; sends no e-mail
#   scripts/deploy-prod.sh --enquiry-rollback <release>   start an earlier enquiry image again;
#                                                         <release> = <revision12>-<image12> (enquiry.log)
#   scripts/deploy-prod.sh --enquiry-stop                 stop and remove only `enquiry` (the form then
#                                                         offers e-mail); its spool volume stays
#   scripts/deploy-prod.sh --enquiry-status               the intake's health and its last records;
#                                                         changes nothing
#   scripts/deploy-prod.sh --finance --release <commit>   the Finance unit alone (ADR 0039): the SAME
#                                                         commit the OS runs, its api image (never
#                                                         built again); back up, set up the Finance
#                                                         roles/schema, migrate schema finance as its
#                                                         owner, replace only the `finance` container,
#                                                         verify (prod.env FINANCE_* + prod-finance-s3.env)
#   scripts/deploy-prod.sh --finance-rollback <release>   start the Finance unit of an earlier release
#                                                         again (no migration); <release> = 12 chars
#
# <commit> is a full 40-character commit that is already on origin/main (merged = approved). The
# images are built from a clean `git archive` of exactly that commit — never from a working copy.
#
# Run it with sudo (doc 036 §6: `ayvo` is not in the docker group). The approved owner of the
# repository and of the env files stays `ayvo`; git runs as that user (its read-only deploy key
# and known_hosts), never as root and never with safe.directory or relaxed host key checking.
#
# Environment (optional):
#   AYVO_PROD_OWNER        approved owner of the checkout and the env files (default ayvo)
#   AYVO_PROD_SECRETS_DIR  server-only env files          (default /opt/ayvo/secrets)
#   AYVO_PROD_DIR          releases, pre-migration dumps,
#                          state, lock and log            (default /opt/ayvo/prod)
#
# Safety guarantees:
#   - Refuses to run on the DEV server, without the host guard, with Tailscale SNAT on, with env
#     files readable by others, or with a missing required key (names are reported, values never).
#   - Never runs `down`, `down -v`, `volume rm`, `system prune` or `image prune`; data volumes stay.
#     After a successful release only this project's own images of releases older than the three
#     newest are removed, by name, and never one that a container uses.
#   - Migrations run only after a verified dump of a non-empty database (and, when the backup tool
#     of doc 035 is installed, a verified upload to S3). A database is never restored automatically.
#   - Never prints the resolved Compose configuration (it would contain secrets): `config --quiet`.
#   - Any failure stops immediately with the failed step and what to do; nothing is undone silently.
set -Eeuo pipefail
umask 077

readonly PROJECT=ayvo-prod
readonly DOMAIN=os.ayvo.co
readonly IMAGE_PREFIX=ayvo-prod
readonly GUARD_UNIT=ayvo-prod-docker-guard.service
# The Finance process's UID (user `node` of the api image): owner of its bank connection files.
readonly FINANCE_UID=1000
readonly SECRETS="${AYVO_PROD_SECRETS_DIR:-/opt/ayvo/secrets}"
readonly DEPLOY_OWNER="${AYVO_PROD_OWNER:-ayvo}"
readonly PROD_DIR="${AYVO_PROD_DIR:-/opt/ayvo/prod}"
readonly REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly MIN_FREE_GB=8
readonly KEEP_RELEASES=3
# Finance releases kept beside the OS ones (PROD78-R2): the running one and the previous verified.
readonly KEEP_FINANCE_RELEASES=2

# Required and allowed keys per env file (doc 036 §4). Anything else is refused: a file given to a
# container through `env_file` must not inject e.g. NODE_OPTIONS, AWS_ENDPOINT_URL or a test
# switch. Values are never printed.
# CORE_DB_PASSWORD: the running core's own non-superuser role (ADR 0041), never POSTGRES_PASSWORD.
readonly KEYS_PROD="POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB CORE_DB_PASSWORD ACME_EMAIL PUBLIC_QR_BASE_URL"
# The physically validated QR label settings are optional (ADR 0034): both or neither.
readonly QR_LABEL_KEYS="LABEL_QR_MIN_SIZE_MM LABEL_QR_ERROR_CORRECTION"
# ID_DOMAIN (optional): the public employee-card host; unset = no ID edge at all (compose.id.yml).
# MARKETING_DOMAIN (optional): the public marketing site's apex (served with www.<apex>); unset = no
# marketing site at all (compose.marketing.yml, ADR 0040).
# The Finance unit (ADR 0039, optional until it is installed): all four or none. Its runtime and
# owner roles' passwords, its service token and that token's SHA-256 (the only form the API gets).
readonly FINANCE_KEYS="FINANCE_DB_PASSWORD FINANCE_DB_OWNER_PASSWORD FINANCE_SERVICE_TOKEN FINANCE_SERVICE_TOKEN_SHA256"
# The hotel portal (doc 064 option A1, optional): all five or none — its host, portal-web's two
# tokens (one per receiver) and their SHA-256s (the only form the core and Finance get).
# PORTAL_PUBLIC=on adds the public site on the public edge; unset = the portal stays private.
readonly PORTAL_KEYS="PORTAL_DOMAIN PORTAL_CORE_TOKEN PORTAL_FINANCE_TOKEN PORTAL_SERVICE_TOKEN_SHA256 PORTAL_FINANCE_TOKEN_SHA256"
readonly ALLOW_PROD="$KEYS_PROD $QR_LABEL_KEYS CARRIER_CREDENTIALS_KEY ID_DOMAIN MARKETING_DOMAIN ENQUIRY_MAIL_FROM $FINANCE_KEYS FINANCE_INVOICE_MAIL FINANCE_MAIL_TEST_RECIPIENTS $PORTAL_KEYS PORTAL_PUBLIC RB_PREMIUM_ACCOUNTS"
readonly KEYS_AUTH="AUTH_ENCRYPTION_KEY AUTH_MAIL_DRIVER AUTH_MAIL_FROM"
readonly ALLOW_AUTH="$KEYS_AUTH AUTH_SMTP_HOST AUTH_SMTP_PORT AUTH_SMTP_USER AUTH_SMTP_PASSWORD"
readonly KEYS_S3="AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY"
# Region, bucket and owner may be in the file too; compose.yml's fixed values take precedence.
readonly ALLOW_S3="$KEYS_S3 AWS_REGION S3_BUCKET S3_EXPECTED_BUCKET_OWNER"

# The bottle-cycle chain (R3-a, R3-b, R1.1; doc 058, doc 070 §5): a release older than these
# migrations runs on their schema only until the first write of the chain. Whether a rollback must
# check that comes from the migration history (rollback_first_write_guard), never from a file.
readonly FIRST_WRITE_MIGRATIONS="20261119090000_bottle_fill_circulations 20261119090100_reuse_placement_enum_values 20261119090200_reuse_placement_filling 20261119090300_returns_r1_1_enum_values 20261119090400_returns_r1_1 20261119090500_returns_r1_issue_freed_crate"
# The read-only detector exactly as reviewed and run on DEV (#207 f3109820, 2026-11-23): any other
# content is a stop. Its header still names the DEV base of that trial; the queries are the point.
readonly FIRST_WRITE_DETECTOR=scripts/sql/bottle-cycle-first-write-detector.sql
readonly FIRST_WRITE_DETECTOR_SHA256=c246e06698a969b621dc9102490e903a62c8b8b398484b554773adaff5d9d601
readonly FIRST_WRITE_NONE='0|0|0|0|0|0|0|'

MODE=deploy
RELEASE=""
ROLLBACK=""
ADMIN_EMAIL=""
ADMIN_NAME=""
RESEND=""
STEP="start"
BACKUP_FILE=""
MIGRATED=false
PREVIOUS=""
EXPECT_DIGEST=""
EXPECT_IMAGE=""
EXPECT_ARCHIVE=""
PORTAL_ARCHIVE_TAG=""
PORTAL_ARCHIVE_COPY=""
ENQUIRY_ARCHIVE_TAG=""
ENQUIRY_ARCHIVE_COPY=""
ENQUIRY_RELEASE=""
ENQUIRY_ROLLBACK=""
ENQUIRY_MAIL_FROM=""
ENQUIRY_PREVIOUS_IMAGE=""
IMAGE_ARCHIVE=""
MARKETING_ROLLBACK=""
MARKETING_RELEASE=""
FINANCE_ROLLBACK=""
PORTAL_ROLLBACK=""
PORTAL_RELEASE=""
PORTAL_ENABLED=false
PORTAL_DOMAIN=""
PORTAL_PUBLIC=""
PORTAL_OUTCOME=""
PORTAL_FAILED=""
PORTAL_PREVIOUS_IMAGE=""
PORTAL_PREVIOUS_PUBLIC=false
FINANCE_RELEASE=""
IMAGES_ACTION="" # preflight_images: reuse | build
FINANCE_IMAGE=""
FINANCE_MIGRATE_IMAGE=""
FINANCE_ENABLED=false
RB_PREMIUM_ACCOUNTS=""
FINANCE_INVOICE_MAIL=""
FINANCE_MAIL_TEST_RECIPIENTS=""
GUARD_PAUSED="" # rollback_first_write_guard: "" | reading | allowed (api/web of $PREVIOUS stopped)
declare -A GUARD_IDS=()  # the image IDs of the api/web containers the guard paused (approved images)
declare -A GUARD_CTRS=() # their container IDs: the same container, never one recreated from that image

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m ok\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m !!\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[1;31mFAILED\033[0m at "%s": %s\n' "$STEP" "$*" >&2
  exit 1
}
usage() { sed -n '2,78p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

on_exit() {
  local code=$?
  trap - ERR
  [[ -z ${PORTAL_ARCHIVE_COPY:-} ]] || rm -f -- "$PORTAL_ARCHIVE_COPY"
  [[ -z ${ENQUIRY_ARCHIVE_COPY:-} ]] || rm -f -- "$ENQUIRY_ARCHIVE_COPY"
  ((code == 0)) && return
  {
    echo
    echo "Production deployment stopped (step: $STEP). Nothing more was changed after it."
    [[ -n $BACKUP_FILE ]] && echo "Pre-migration dump: $BACKUP_FILE"
    if $MIGRATED; then
      echo "Migrations of $RELEASE were started. Starting an older release is safe only if its code works"
      echo "with the new schema (doc 036 §7); otherwise restore deliberately (doc 035 §4) — never"
      echo "automatically."
    fi
    [[ -z $GUARD_PAUSED ]] || guard_exit_note
    if [[ $MODE == finance || $MODE == finance-rollback ]]; then
      echo "Only the Finance unit was touched; the OS (api, web) keeps running $PREVIOUS."
      [[ -n ${FINANCE_PREVIOUS:-} ]] && echo "Previous Finance: scripts/deploy-prod.sh --finance-rollback $FINANCE_PREVIOUS"
    else
      [[ -n $PREVIOUS ]] && echo "Previous release: $PREVIOUS  (scripts/deploy-prod.sh --rollback ${PREVIOUS:0:12})"
    fi
    echo "Logs: docker compose -p $PROJECT logs --tail 200 api web caddy"
  } >&2
}
trap on_exit EXIT
trap 'STEP="$STEP (line $LINENO: $BASH_COMMAND)"' ERR

# --- checks ----------------------------------------------------------------------------------

require_commands() {
  local cmd
  for cmd in docker git curl jq awk flock tar sha256sum stat tailscale ip systemctl sysctl df getent base64 runuser; do
    command -v "$cmd" >/dev/null || die "$cmd is not installed"
  done
  docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing"
}

# Production never runs next to DEV, and DEV material never reaches this host: the declared
# production host (deploy/prod/host/prod-host.sh: hostname, Tailscale IPv4, no DEV traces).
not_dev_server() {
  # shellcheck source=../deploy/prod/host/prod-host.sh
  source "$REPO_ROOT/deploy/prod/host/prod-host.sh"
  assert_prod_host || die "not the production host"
}

# Kept as a second, independent check.
not_dev_preview() {
  [[ ! -e /opt/ayvo/secrets/dev-preview.env ]] || die "this is the DEV server (dev-preview.env exists): production is never deployed here"
  local names
  names="$(docker ps -a --format '{{.Names}}')" || die "cannot list the containers (is Docker running, is $(id -un) in the docker group?)"
  ! grep -q '^ayvo-dev-preview-' <<<"$names" ||
    die "DEV preview containers exist on this host: production is never deployed next to DEV"
}

tailnet_address() {
  local ip4
  ip4="$(tailscale ip -4 2>/dev/null | head -n1)" || true
  [[ $ip4 =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.([0-9]{1,3})\.([0-9]{1,3})$ ]] ||
    die "no Tailscale IPv4 address (tailscale status). Production is published only on the tailnet."
  ip -4 -o addr show dev tailscale0 2>/dev/null | grep -q " inet $ip4/" ||
    die "Tailscale address $ip4 is not on interface tailscale0"
  PROD_TAILNET_IPV4=$ip4
}

# The public QR edge listens only on the server's public IPv4 (never 0.0.0.0, never IPv6).
public_address() {
  local ext
  ext="$(ip -4 route show default | awk '{ for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit } }')"
  [[ -n $ext && $ext != tailscale0 ]] || die "no public default route (or it is the tailnet)"
  PROD_PUBLIC_IPV4="$(ip -4 -o addr show dev "$ext" scope global | awk '{ sub(/\/.*/, "", $4); print $4; exit }')"
  [[ $PROD_PUBLIC_IPV4 =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "no public IPv4 address on $ext"
}

# The QR host is the one of PUBLIC_QR_BASE_URL (the API accepts only the production QR host there,
# ADR 0014) — never a second, independently configured name.
qr_domain() {
  local base
  base="$(env_value "$SECRETS/prod.env" PUBLIC_QR_BASE_URL)"
  [[ $base =~ ^https://([a-z0-9]([a-z0-9.-]*[a-z0-9])?)$ ]] ||
    die "PUBLIC_QR_BASE_URL must be https://<host> without a path (doc 037)"
  QR_DOMAIN=${BASH_REMATCH[1]}
  [[ $QR_DOMAIN != "$DOMAIN" ]] || die "the QR host must not be $DOMAIN (the internal application)"
}

# The optional public ID host (employee business cards). Unset or empty: nothing of the ID edge is
# created. Its DNS is NOT required to point here: the certificate can be obtained before the DNS
# change through the old server's challenge-only forward (HTTP-01 via public :80).
id_domain() {
  # Absent key = no ID edge (env_value fails when grep finds nothing).
  ID_DOMAIN="$(env_value "$SECRETS/prod.env" ID_DOMAIN || true)"
  [[ -z $ID_DOMAIN ]] && return
  [[ $ID_DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
    die "ID_DOMAIN must be a plain host name (e.g. id.ayvo.co)"
  [[ $ID_DOMAIN != "$DOMAIN" && $ID_DOMAIN != "$QR_DOMAIN" ]] ||
    die "ID_DOMAIN must differ from $DOMAIN and the QR host"
}

# The optional public marketing site (ADR 0040): MARKETING_DOMAIN is its apex; www.<apex> is served
# too (redirected to the apex). Unset or empty: nothing of the marketing site is created. Its DNS
# may still point to the old server (certificates through the challenge-only forward, as for ID).
marketing_domain() {
  MARKETING_DOMAIN="$(env_value "$SECRETS/prod.env" MARKETING_DOMAIN || true)"
  [[ -z $MARKETING_DOMAIN ]] && return
  [[ $MARKETING_DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
    die "MARKETING_DOMAIN must be a plain host name (the apex, e.g. ayvo.co)"
  [[ $MARKETING_DOMAIN != www.* ]] || die "MARKETING_DOMAIN is the apex; www.<apex> is served by itself"
  local other
  for other in "$DOMAIN" "$QR_DOMAIN" "${ID_DOMAIN:-}"; do
    [[ -z $other ]] && continue
    [[ $other != "$MARKETING_DOMAIN" && $other != "www.$MARKETING_DOMAIN" ]] ||
      die "MARKETING_DOMAIN (and www.) must differ from $other"
  done
}

# Information only: where the ID host points now (before the DNS change it is the old server).
id_dns_info() {
  [[ -n $ID_DOMAIN ]] || return 0
  local a
  a="$(getent ahostsv4 "$ID_DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u | tr '\n' ' ')" || true
  if [[ $a == "$PROD_PUBLIC_IPV4 " ]]; then
    ok "$ID_DOMAIN -> $PROD_PUBLIC_IPV4"
  else
    warn "$ID_DOMAIN points to ${a:-nothing} (not this server): its certificate needs the old server's challenge-only forward until the DNS change"
  fi
}

# DNS of the QR host must point at this server (certificate issuance needs it; no AAAA yet).
check_qr_dns() {
  local a aaaa
  a="$(getent ahostsv4 "$QR_DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u | tr '\n' ' ')" || true
  [[ " $a" == *" $PROD_PUBLIC_IPV4 "* ]] ||
    die "$QR_DOMAIN must resolve to $PROD_PUBLIC_IPV4 (A record), found: ${a:-nothing}"
  aaaa="$(getent ahostsv6 "$QR_DOMAIN" 2>/dev/null | awk '$1 ~ /:/ && $1 !~ /^::ffff:/ { print $1 }' | sort -u | tr '\n' ' ')" || true
  [[ -z $aaaa ]] || warn "$QR_DOMAIN has AAAA records ($aaaa): IPv6 is not served (doc 037)"
  ok "$QR_DOMAIN -> $PROD_PUBLIC_IPV4"
}

check_host_guard() {
  systemctl is-active --quiet "$GUARD_UNIT" ||
    die "$GUARD_UNIT is not active: sudo bash deploy/prod/host/install.sh (doc 036 §3)"
  systemctl is-enabled --quiet "$GUARD_UNIT" || die "$GUARD_UNIT is not enabled (it must survive a reboot)"
  [[ $(sysctl -n net.ipv4.ip_nonlocal_bind 2>/dev/null) == 1 ]] ||
    die "net.ipv4.ip_nonlocal_bind must be 1 (deploy/prod/host/60-ayvo-prod-tailnet.conf)"
  [[ "$(tailscale debug prefs 2>/dev/null | jq -r '.NoSNAT')" == true ]] ||
    die "Tailscale SNAT is on: Caddy would see the Docker gateway instead of the tailnet peer (deploy/prod/host/install.sh)"
}

# Keys of a KEY=VALUE file, without ever evaluating or printing a value.
env_keys() { grep -E '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$1" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=.*/\2/'; }
# Authentication mail (doc 038): exactly one explicit mode, the same rules as the API. Values are
# never printed. google-relay = the approved Google Workspace relay (fixed host, TLS, IPv4
# allowlist, no credentials); smtp = authenticated submission with user AND password.
check_auth_mail() {
  local driver=$1 host=$2 user=$3 pass=$4 port=$5
  case $driver in
    google-relay)
      [[ -z $host && -z $user && -z $pass ]] ||
        die "AUTH_MAIL_DRIVER=google-relay uses no SMTP host or credentials: remove AUTH_SMTP_HOST/USER/PASSWORD" ;;
    smtp)
      [[ -n $host && -n $user && -n $pass ]] ||
        die "AUTH_MAIL_DRIVER=smtp needs AUTH_SMTP_HOST, AUTH_SMTP_USER and AUTH_SMTP_PASSWORD"
      [[ ${port:-465} == 465 || ${port:-465} == 587 ]] || die "AUTH_SMTP_PORT must be 465 or 587 (TLS required)" ;;
    *) die "AUTH_MAIL_DRIVER must be smtp or google-relay" ;;
  esac
}

# A generated key has ~16 distinct hex digits; a test key or a typed pattern has few.
check_auth_key() {
  [[ $1 =~ ^[a-fA-F0-9]{64}$ ]] || die "$2: AUTH_ENCRYPTION_KEY must be a separately generated 32-byte hex key"
  (( $(fold -w1 <<<"${1,,}" | sort -u | wc -l) >= 10 )) ||
    die "$2: AUTH_ENCRYPTION_KEY is not random; generate it with: openssl rand -hex 32"
}

# One key's value (unquoted), for comparisons only — never printed, never evaluated.
env_value() {
  grep -E "^[[:space:]]*(export[[:space:]]+)?$2=" "$1" | tail -n1 |
    sed -E "s/^[[:space:]]*(export[[:space:]]+)?$2=[[:space:]]*//; s/[[:space:]]+\$//; s/^\"(.*)\"\$/\\1/; s/^'(.*)'\$/\\1/"
}

# The approved owner's UID; the script runs as root (sudo) or as that owner, nobody else.
owner_uid() { id -u "$DEPLOY_OWNER" 2>/dev/null || die "the approved owner $DEPLOY_OWNER does not exist"; }
check_runner() {
  local me
  me="$(id -u)"
  [[ $me == 0 || $me == "$(owner_uid)" ]] || die "run as root (sudo) or as $DEPLOY_OWNER, not as $(id -un)"
}

# git always as the approved owner: its checkout, its read-only deploy key, its known_hosts.
repo_git() {
  if [[ $(id -u) == 0 ]]; then
    runuser -u "$DEPLOY_OWNER" -- env HOME="$(getent passwd "$DEPLOY_OWNER" | cut -d: -f6)" \
      git -C "$REPO_ROOT" "$@"
  else
    git -C "$REPO_ROOT" "$@"
  fi
}
check_checkout() {
  [[ $(stat -c '%U' "$REPO_ROOT/.git") == "$DEPLOY_OWNER" ]] ||
    die "$REPO_ROOT must belong to $DEPLOY_OWNER (the read-only checkout, doc 036 §6)"
}

check_env_file() {
  local file=$1 required=$2 allowed=$3
  [[ -f $file ]] || die "$file does not exist (doc 036 §4)"
  local mode owner
  mode="$(stat -c '%a' "$file")"
  owner="$(stat -c '%u' "$file")"
  [[ $mode =~ ^[0-7]00$ ]] || die "$file must not be readable by group or others (mode $mode, expected 600)"
  # The approved owner (ayvo, also when the script runs with sudo) or root; nobody else.
  [[ $owner == "$(owner_uid)" || $owner == 0 ]] || die "$file must belong to $DEPLOY_OWNER or root"
  # Every line is a comment, empty, or KEY=VALUE: a bare KEY would be filled from the environment.
  grep -vqE '^[[:space:]]*(#.*)?$|^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$file" &&
    die "$file has a line that is not KEY=VALUE (line $(grep -nvE '^[[:space:]]*(#.*)?$|^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$file" | head -n1 | cut -d: -f1))"
  local keys missing=() bad=() key
  keys="$(env_keys "$file")"
  for key in $required; do grep -qx "$key" <<<"$keys" || missing+=("$key"); done
  while read -r key; do
    [[ -z $key || " $allowed " == *" $key "* ]] || bad+=("$key")
  done <<<"$keys"
  ((${#missing[@]} == 0)) || die "$file lacks ${missing[*]} (doc 036 §4)"
  ((${#bad[@]} == 0)) || die "$file must not set ${bad[*]} (allowed: $allowed; doc 036 §4)"
  for key in $required; do
    [[ -n $(env_value "$file" "$key") ]] || die "$file: $key is empty"
  done
  ok "$file: mode $mode, required keys present, no other keys"
}

# The core runtime role's password (ADR 0041): URL-safe (it is part of DATABASE_URL), the length
# the setup accepts, and never the privileged account's. Values are never printed.
check_core_db_password() {
  [[ $1 =~ ^[A-Za-z0-9_-]{24,128}$ ]] ||
    die "CORE_DB_PASSWORD must be 24-128 characters of [A-Za-z0-9_-] (try: openssl rand -hex 32)"
  [[ $1 != "$2" ]] || die "CORE_DB_PASSWORD must differ from POSTGRES_PASSWORD (ADR 0041)"
  ok "CORE_DB_PASSWORD set (the running core's own role)"
}

# The Finance unit's keys (ADR 0039): all four or none in prod.env; with them, its own S3 identity
# in prod-finance-s3.env — never the application's or the backup's. Values are never printed.
check_finance_env() {
  local file=$SECRETS/prod.env key set=() pw owner token sha
  for key in $FINANCE_KEYS; do [[ -n $(env_value "$file" "$key") ]] && set+=("$key"); done
  if ((${#set[@]} == 0)); then
    ok "Finance keys not set: the Finance unit is not installed (its routes answer 502)"
    return
  fi
  ((${#set[@]} == 4)) || die "prod.env sets only ${set[*]}: set all of $FINANCE_KEYS or none (ADR 0039)"
  pw="$(env_value "$file" FINANCE_DB_PASSWORD)"
  owner="$(env_value "$file" FINANCE_DB_OWNER_PASSWORD)"
  for key in FINANCE_DB_PASSWORD FINANCE_DB_OWNER_PASSWORD; do
    [[ $(env_value "$file" "$key") =~ ^[A-Za-z0-9_-]{24,128}$ ]] ||
      die "$key must be 24-128 characters of [A-Za-z0-9_-] (try: openssl rand -hex 32)"
  done
  [[ $pw != "$owner" ]] || die "FINANCE_DB_PASSWORD and FINANCE_DB_OWNER_PASSWORD must differ"
  for key in POSTGRES_PASSWORD CORE_DB_PASSWORD; do
    [[ $pw != "$(env_value "$file" "$key")" && $owner != "$(env_value "$file" "$key")" ]] ||
      die "the Finance roles' passwords must differ from $key (ADR 0039)"
  done
  token="$(env_value "$file" FINANCE_SERVICE_TOKEN)"
  [[ $token =~ ^[A-Za-z0-9_-]{43,128}$ ]] ||
    die "FINANCE_SERVICE_TOKEN must be 43-128 characters of base64url (try: openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
  sha="$(printf '%s' "$token" | sha256sum | cut -d' ' -f1)"
  [[ $sha == "$(env_value "$file" FINANCE_SERVICE_TOKEN_SHA256)" ]] ||
    die "FINANCE_SERVICE_TOKEN_SHA256 is not the SHA-256 of FINANCE_SERVICE_TOKEN"
  check_env_file "$SECRETS/prod-finance-s3.env" "$KEYS_S3" "$KEYS_S3"
  local id
  id="$(env_value "$SECRETS/prod-finance-s3.env" AWS_ACCESS_KEY_ID)"
  [[ $id != "$(env_value "$SECRETS/prod-s3.env" AWS_ACCESS_KEY_ID)" ]] ||
    die "prod-finance-s3.env holds the application's S3 identity: Finance uses its own (ADR 0039)"
  if [[ -r $SECRETS/prod-s3-backup.env ]] &&
    [[ $id == "$(env_value "$SECRETS/prod-s3-backup.env" AWS_ACCESS_KEY_ID)" ]]; then
    die "prod-finance-s3.env holds the backup identity: Finance uses its own (ADR 0039)"
  fi
  FINANCE_ENABLED=true
  ok "Finance keys set; the token matches its SHA-256; its own S3 identity"
}

# The hotel portal (doc 064 option A1). None of PORTAL_KEYS: no portal at all (the core's and
# Finance's portal contracts refuse every call). All of them: the portal unit may run (privately
# until PORTAL_PUBLIC=on). The host is checked like the other public hosts; each token is checked
# against its SHA-256 and differs from the other one and from Finance's own token (one token per
# receiver, ADR 0045 §6). Values are never printed.
check_portal_env() {
  local file=$SECRETS/prod.env key set=() core fin
  for key in $PORTAL_KEYS; do [[ -n $(env_value "$file" "$key") ]] && set+=("$key"); done
  PORTAL_PUBLIC="$(env_value "$file" PORTAL_PUBLIC || true)"
  if ((${#set[@]} == 0)); then
    [[ -z $PORTAL_PUBLIC ]] || die "PORTAL_PUBLIC is set but the portal keys are not (doc 064)"
    ok "portal keys not set: no hotel portal (its contracts refuse every call)"
    return
  fi
  ((${#set[@]} == 5)) || die "prod.env sets only ${set[*]}: set all of $PORTAL_KEYS or none (doc 064)"
  [[ $FINANCE_ENABLED == true ]] || die "the hotel portal needs the Finance unit (its invoices): set the Finance keys first"
  [[ -z $PORTAL_PUBLIC || $PORTAL_PUBLIC == on ]] || die "PORTAL_PUBLIC must be empty or 'on'"
  PORTAL_DOMAIN="$(env_value "$file" PORTAL_DOMAIN)"
  [[ $PORTAL_DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
    die "PORTAL_DOMAIN must be a plain host name (e.g. portal.ayvo.co)"
  core="$(env_value "$file" PORTAL_CORE_TOKEN)"
  fin="$(env_value "$file" PORTAL_FINANCE_TOKEN)"
  for key in PORTAL_CORE_TOKEN PORTAL_FINANCE_TOKEN; do
    [[ $(env_value "$file" "$key") =~ ^[A-Za-z0-9_-]{43,128}$ ]] ||
      die "$key must be 43-128 characters of base64url (try: openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
  done
  [[ $core != "$fin" ]] || die "PORTAL_CORE_TOKEN and PORTAL_FINANCE_TOKEN must differ (one per receiver)"
  for key in PORTAL_CORE_TOKEN PORTAL_FINANCE_TOKEN; do
    [[ $(env_value "$file" "$key") != "$(env_value "$file" FINANCE_SERVICE_TOKEN)" ]] ||
      die "$key must differ from FINANCE_SERVICE_TOKEN"
  done
  [[ $(printf '%s' "$core" | sha256sum | cut -d' ' -f1) == "$(env_value "$file" PORTAL_SERVICE_TOKEN_SHA256)" ]] ||
    die "PORTAL_SERVICE_TOKEN_SHA256 is not the SHA-256 of PORTAL_CORE_TOKEN"
  [[ $(printf '%s' "$fin" | sha256sum | cut -d' ' -f1) == "$(env_value "$file" PORTAL_FINANCE_TOKEN_SHA256)" ]] ||
    die "PORTAL_FINANCE_TOKEN_SHA256 is not the SHA-256 of PORTAL_FINANCE_TOKEN"
  PORTAL_ENABLED=true
  ok "portal keys set: the two tokens differ and match their SHA-256s (public site: ${PORTAL_PUBLIC:-off})"
}

# The portal host must differ from every other host (after qr_domain / id_domain / marketing_domain).
portal_domain() {
  [[ $PORTAL_ENABLED == true ]] || return 0
  local other
  for other in "$DOMAIN" "$QR_DOMAIN" "${ID_DOMAIN:-}" "${MARKETING_DOMAIN:-}"; do
    [[ -n $other ]] || continue
    [[ $PORTAL_DOMAIN != "$other" ]] || die "PORTAL_DOMAIN must differ from $other"
  done
  [[ -z ${MARKETING_DOMAIN:-} || $PORTAL_DOMAIN != "www.$MARKETING_DOMAIN" ]] ||
    die "PORTAL_DOMAIN must differ from www.$MARKETING_DOMAIN"
}

# Optional: Finance reads bank transactions from RB Premium API (doc 041, doc 036 §10a). Switched
# on only by RB_PREMIUM_ACCOUNTS in prod.env (which accounts — not a secret); the client ID, the
# certificate and its passphrase are files the owner stored in $SECRETS/rb-premium, mounted
# read-only into Finance alone (compose.rb-premium.yml). Only their kind, owner and mode are
# checked here — their contents are never read or printed.
# The same file checks as the DEV bank simulation (scripts/lib/rb-premium-files.sh).
# shellcheck source=lib/rb-premium-files.sh
source "$REPO_ROOT/scripts/lib/rb-premium-files.sh"
check_rb_premium() {
  RB_PREMIUM_ACCOUNTS="$(env_value "$SECRETS/prod.env" RB_PREMIUM_ACCOUNTS || true)"
  if [[ -z $RB_PREMIUM_ACCOUNTS ]]; then
    ok "RB_PREMIUM_ACCOUNTS not set: Finance has no bank connection (its page says so)"
    return
  fi
  $FINANCE_ENABLED || die "RB_PREMIUM_ACCOUNTS is set without the Finance keys: the bank connection belongs to the Finance unit"
  rb_premium_accounts_valid "$RB_PREMIUM_ACCOUNTS" ||
    die "RB_PREMIUM_ACCOUNTS must be number:CUR[,number:CUR...] (the national number without prefix or bank code)"
  # Exactly the three files: a simulation CA never reaches production.
  rb_premium_check_dir "$SECRETS/rb-premium" "$FINANCE_UID" "$RB_PREMIUM_FILES"
  ok "bank connection: $(tr ',' '\n' <<<"$RB_PREMIUM_ACCOUNTS" | wc -l) account(s); files present, owner uid $FINANCE_UID only (contents not read)"
}

# Optional: sending invoices (doc 043 §5), the same check and the same overlay as DEV. Only TEST
# invoices exist and production never sends them, so this sends nothing yet.
# shellcheck source=lib/invoice-mail.sh
source "$REPO_ROOT/scripts/lib/invoice-mail.sh"
check_invoice_mail() {
  local problem
  FINANCE_INVOICE_MAIL="$(env_value "$SECRETS/prod.env" FINANCE_INVOICE_MAIL || true)"
  FINANCE_MAIL_TEST_RECIPIENTS="$(env_value "$SECRETS/prod.env" FINANCE_MAIL_TEST_RECIPIENTS || true)"
  if [[ -z $FINANCE_INVOICE_MAIL ]]; then
    ok "FINANCE_INVOICE_MAIL not set: invoices cannot be sent (the page says so)"
    return
  fi
  $FINANCE_ENABLED || die "FINANCE_INVOICE_MAIL is set without the Finance keys"
  problem="$(invoice_mail_settings_problem "$FINANCE_INVOICE_MAIL" "$FINANCE_MAIL_TEST_RECIPIENTS" true)" ||
    die "$problem"
  ok "invoice mail: $FINANCE_INVOICE_MAIL"
}

# Both QR label settings, or neither (then only our QR label operations are refused, ADR 0034).
# Never a default, never a value from DEV: only the recorded physical validation (doc 036 §8).
check_qr_label_settings() {
  local file=$1 key set=()
  for key in $QR_LABEL_KEYS; do [[ -n $(env_value "$file" "$key") ]] && set+=("$key"); done
  case ${#set[@]} in
    0) ok "QR label settings not set: the application runs, our QR labels are refused (ADR 0034)" ;;
    2) ok "QR label settings set (the owner's recorded physical validation)" ;;
    *) die "$file sets only ${set[*]}: set both $QR_LABEL_KEYS or neither (ADR 0034)" ;;
  esac
}

check_env_files() {
  STEP="check the server-only env files"
  log "$STEP"
  check_env_file "$SECRETS/prod.env" "$KEYS_PROD" "$ALLOW_PROD"
  check_core_db_password "$(env_value "$SECRETS/prod.env" CORE_DB_PASSWORD)" \
    "$(env_value "$SECRETS/prod.env" POSTGRES_PASSWORD)"
  check_qr_label_settings "$SECRETS/prod.env"
  check_env_file "$SECRETS/prod-auth.env" "$KEYS_AUTH" "$ALLOW_AUTH"
  local auth="$SECRETS/prod-auth.env"
  check_auth_key "$(env_value "$auth" AUTH_ENCRYPTION_KEY)" prod-auth.env
  check_auth_mail "$(env_value "$auth" AUTH_MAIL_DRIVER)" "$(env_value "$auth" AUTH_SMTP_HOST)" \
    "$(env_value "$auth" AUTH_SMTP_USER)" "$(env_value "$auth" AUTH_SMTP_PASSWORD)" \
    "$(env_value "$auth" AUTH_SMTP_PORT)"
  check_env_file "$SECRETS/prod-s3.env" "$KEYS_S3" "$ALLOW_S3"
  # The backup identity is never given to the application (doc 035).
  if [[ -r $SECRETS/prod-s3-backup.env ]] &&
    [[ $(env_value "$SECRETS/prod-s3.env" AWS_ACCESS_KEY_ID) == "$(env_value "$SECRETS/prod-s3-backup.env" AWS_ACCESS_KEY_ID)" ]]; then
    die "prod-s3.env holds the backup identity: the application uses its own S3 identity (ADR 0032)"
  fi
  check_finance_env
  check_portal_env
  check_rb_premium
  check_invoice_mail
  if [[ -f $SECRETS/prod-workos-client.env ]]; then
    ok "prod-workos-client.env is not read by this release (keys: $(env_keys "$SECRETS/prod-workos-client.env" | tr '\n' ' '))"
  fi
}

check_release() {
  STEP="check the release $RELEASE"
  log "$STEP"
  check_checkout
  [[ $RELEASE =~ ^[0-9a-f]{40}$ ]] || die "--release needs a full 40-character commit"
  repo_git fetch --quiet origin main || die "cannot fetch origin/main"
  repo_git cat-file -e "$RELEASE^{commit}" 2>/dev/null || die "commit $RELEASE is not in the repository"
  repo_git merge-base --is-ancestor "$RELEASE" origin/main ||
    die "$RELEASE is not on origin/main: only a merged (approved) commit is released"
  repo_git cat-file -e "$RELEASE:deploy/prod/compose.yml" 2>/dev/null ||
    die "$RELEASE has no deploy/prod/compose.yml"
  # Read the whole file first: `git show | grep -q` under pipefail fails when grep stops at the first
  # match and git gets SIGPIPE — a valid release was refused (PROD GO-2, 2026-11-13).
  local env_ts
  env_ts="$(repo_git show "$RELEASE:apps/api/src/config/env.ts")" ||
    die "$RELEASE: cannot read apps/api/src/config/env.ts"
  grep -q "'s3'" <<<"$env_ts" ||
    die "$RELEASE has no S3 file storage (ADR 0032, #47): production cannot start on local storage"
  ok "$RELEASE is on origin/main ($(repo_git log -1 --format='%cs %s' "$RELEASE"))"
}

check_resources() {
  STEP="check disk and memory"
  local free_gb mem_mb swap_mb
  free_gb="$(df -BG --output=avail /var/lib/docker 2>/dev/null | tail -1 | tr -dc 0-9)"
  [[ -n $free_gb ]] || free_gb="$(df -BG --output=avail / | tail -1 | tr -dc 0-9)"
  ((free_gb >= MIN_FREE_GB)) || die "only ${free_gb} GB free for Docker (at least $MIN_FREE_GB GB before a build)"
  mem_mb="$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)"
  swap_mb="$(awk '/^SwapFree:/ { print int($2 / 1024) }' /proc/meminfo)"
  ((mem_mb + swap_mb >= 3000)) ||
    die "only ${mem_mb} MB RAM + ${swap_mb} MB swap available: the web build needs about 3 GB (doc 036 §2: swap)"
  ok "disk ${free_gb} GB free, memory ${mem_mb} MB + swap ${swap_mb} MB"
}

# --- Compose ----------------------------------------------------------------------------------

release_dir() { printf '%s/releases/%s' "$PROD_DIR" "${1:0:12}"; }

# The compose files of a release: compose.yml, plus compose.id.yml only when ID_DOMAIN is set and
# that release has it (an older release rolled back to simply runs without the ID edge).
compose_files() {
  local dir=$1
  printf '%s\n' -f "$dir/deploy/prod/compose.yml"
  if [[ -n ${ID_DOMAIN:-} && -f $dir/deploy/prod/compose.id.yml ]]; then
    printf '%s\n' -f "$dir/deploy/prod/compose.id.yml"
  fi
  # Finance's bank connection (doc 041) only when RB_PREMIUM_ACCOUNTS is set and the release has it
  # (the Finance deployment refuses a release without it, verify_rb_premium).
  if [[ -n ${RB_PREMIUM_ACCOUNTS:-} && -f $dir/deploy/prod/compose.rb-premium.yml ]]; then
    printf '%s\n' -f "$dir/deploy/prod/compose.rb-premium.yml"
  fi
  # Sending invoices (doc 043 §5) only when FINANCE_INVOICE_MAIL is set and the release has it.
  if [[ -n ${FINANCE_INVOICE_MAIL:-} && -f $dir/deploy/prod/compose.invoice-mail.yml ]]; then
    printf '%s\n' -f "$dir/deploy/prod/compose.invoice-mail.yml"
  fi
  # The marketing site (ADR 0040) only when MARKETING_DOMAIN is set and the release has it.
  if [[ -n ${MARKETING_DOMAIN:-} && -f $dir/deploy/prod/compose.marketing.yml ]]; then
    printf '%s\n' -f "$dir/deploy/prod/compose.marketing.yml"
  fi
  # The hotel portal (doc 064): its private unit only when its keys are set and the release has it;
  # its public site on top only with PORTAL_PUBLIC=on.
  if [[ $PORTAL_ENABLED == true && -f $dir/deploy/prod/compose.portal.yml ]]; then
    printf '%s\n' -f "$dir/deploy/prod/compose.portal.yml"
    if [[ $PORTAL_PUBLIC == on && -f $dir/deploy/prod/compose.portal-edge.yml ]]; then
      printf '%s\n' -f "$dir/deploy/prod/compose.portal-edge.yml"
    fi
  fi
}

compose() {
  local dir files
  dir="$(release_dir "$AYVO_RELEASE")"
  mapfile -t files < <(compose_files "$dir")
  PROD_DOMAIN=$DOMAIN PROD_TAILNET_IPV4=$PROD_TAILNET_IPV4 AYVO_RELEASE=$AYVO_RELEASE \
    PROD_PUBLIC_IPV4=$PROD_PUBLIC_IPV4 QR_DOMAIN=$QR_DOMAIN ID_DOMAIN=${ID_DOMAIN:-} \
    MARKETING_DOMAIN=${MARKETING_DOMAIN:-} MARKETING_RELEASE=${MARKETING_RELEASE:-none} \
    PORTAL_DOMAIN=${PORTAL_DOMAIN:-} PORTAL_RELEASE=${PORTAL_RELEASE:-none} \
    ENQUIRY_RELEASE=${ENQUIRY_RELEASE:-none} ENQUIRY_MAIL_FROM=${ENQUIRY_MAIL_FROM:-} \
    FINANCE_IMAGE=${FINANCE_IMAGE:-$IMAGE_PREFIX/api:none} \
    FINANCE_MIGRATE_IMAGE=${FINANCE_MIGRATE_IMAGE:-$IMAGE_PREFIX/api-migrate:none} \
    AYVO_RELEASE_DIR=$dir AYVO_PROD_SECRETS_DIR=$SECRETS \
    docker compose -p "$PROJECT" --project-directory "$dir/deploy/prod" \
    "${files[@]}" --env-file "$SECRETS/prod.env" "$@"
}

export_release() {
  STEP="export the release"
  local dir
  dir="$(release_dir "$RELEASE")"
  if [[ -f $dir/.ayvo-release ]] && [[ $(<"$dir/.ayvo-release") == "$RELEASE" ]]; then
    ok "release already exported: $dir"
    return
  fi
  log "$STEP -> $dir"
  rm -rf "$dir.partial"
  # Readable modes: the images copy the files with their modes and run as a non-root user, and
  # CoreDNS reads its Corefile as non-root (the script's own umask is 077 for its secrets' sake).
  (
    umask 022
    mkdir -p "$dir.partial"
    repo_git archive --format=tar "$RELEASE" | tar -x --no-same-owner -C "$dir.partial"
    printf '%s\n' "$RELEASE" >"$dir.partial/.ayvo-release"
  )
  chmod -R a+rX,go-w "$dir.partial"
  [[ ! -e $dir ]] || die "$dir exists but is not a complete export of $RELEASE: inspect and remove it by hand"
  mv "$dir.partial" "$dir"
  ok "exported $RELEASE (no .git, no .env)"
}

validate_compose() {
  STEP="validate the Compose configuration"
  compose config --quiet || die "deploy/prod/compose.yml does not validate with the env files (see the message above)"
  ok "Compose configuration valid (not printed: it contains secrets)"
}

current_release() { docker inspect --format '{{.Config.Image}}' "$PROJECT-api-1" 2>/dev/null | sed -n "s|^$IMAGE_PREFIX/api:||p"; }
# The Finance release that runs: the last one recorded with the image ID its container runs.
current_finance() {
  local id
  id="$(docker inspect --format '{{.Image}}' "$PROJECT-finance-1" 2>/dev/null)" || return 0
  awk -v id="$id" '$2 == id { r = $1 } END { if (r) print r }' "$PROD_DIR/state/finance.log" 2>/dev/null
}
current_portal() { docker inspect --format '{{.Config.Image}}' "$PROJECT-portal-web-1" 2>/dev/null | sed -n "s|^$IMAGE_PREFIX/portal-web:||p"; }
current_marketing() { docker inspect --format '{{.Config.Image}}' "$PROJECT-marketing-1" 2>/dev/null | sed -n "s|^$IMAGE_PREFIX/marketing:||p"; }

# --- the marketing site (ADR 0040) -------------------------------------------------------------

# The image accepted on DEV (ADR 0040, review MKT70-R1): a `docker save` archive made by
# scripts/deploy-marketing-dev.sh, transferred as a file (no registry). Its image ID is the identity
# of the tested build — base image, Dockerfile, Caddyfile and site together; the content digest is an
# additional check of the served files. Nothing is built here.
load_marketing_image() {
  local archive=$1 expected=$2 loaded id revision
  STEP="load the accepted marketing image"
  [[ -f $archive && ! -L $archive ]] || die "--image-archive: $archive is not a regular file"
  local mode
  mode="$(stat -c '%a' "$archive")"
  (((8#$mode & 8#022) == 0)) || die "--image-archive: $archive must not be writable by group or others"
  loaded="$(docker load -i "$archive" | sed -n 's/^Loaded image: //p' | head -n1)" ||
    die "docker load of $archive failed"
  [[ -n $loaded ]] || die "$archive contains no tagged image"
  id="$(docker image inspect --format '{{.Id}}' "$loaded")" || die "cannot inspect $loaded"
  [[ $id == "$expected" ]] || die "the archive holds image $id, not the accepted $expected: refused"
  revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$loaded")"
  [[ $revision =~ ^[0-9a-f]{40}$ ]] || die "the image carries no source revision label"
  MARKETING_IMAGE_REVISION=$revision
  # The tag names the revision AND the image (review MKT70-R3): another build of the same revision
  # never takes over an existing tag; an existing tag of another image is refused before any change.
  MARKETING_RELEASE="${revision:0:12}-${id:7:12}"
  local existing
  existing="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/marketing:$MARKETING_RELEASE" 2>/dev/null || true)"
  [[ -z $existing || $existing == "$id" ]] ||
    die "$IMAGE_PREFIX/marketing:$MARKETING_RELEASE already names image $existing: refused"
  docker tag "$id" "$IMAGE_PREFIX/marketing:$MARKETING_RELEASE" || die "cannot tag the accepted image"
  ok "image $id (revision $revision) loaded as $IMAGE_PREFIX/marketing:$MARKETING_RELEASE"
}

# The content digest of the files served by the running container (apps/marketing/site-digest.sh).
running_marketing_digest() { docker exec "$PROJECT-marketing-1" site-digest /etc/caddy/Caddyfile /srv; }

record_marketing() {
  mkdir -p "$PROD_DIR/state"
  printf '%s %s %s image=%s digest=%s\n' "$MARKETING_RELEASE" "$(date -u +%FT%TZ)" "$1" "$2" "$3" \
    >>"$PROD_DIR/state/marketing.log"
}
recorded_marketing() {
  # "<image> <digest>" of the last SUCCESS of that release.
  [[ -f $PROD_DIR/state/marketing.log ]] || return 0
  awk -v t="$1" '$1 == t && $3 == "SUCCESS" { for (i = 4; i <= NF; i++) { if ($i ~ /^image=/) m = substr($i, 7); if ($i ~ /^digest=/) d = substr($i, 8) } } END { if (m && d) print m, d }' \
    "$PROD_DIR/state/marketing.log"
}

# Replace only the marketing container. Compose removes the running container before the new one
# is healthy (no blue/green): if the new one does not become healthy with the expected content, the
# previous image is started again and checked, and the step fails — the outage lasts from the
# switch to the restore.
start_marketing() {
  local image=$1 digest=$2 previous_image=${MARKETING_PREVIOUS_IMAGE:-} restore
  STEP="start only the marketing container ($MARKETING_RELEASE)"
  log "$STEP"
  if compose up -d --no-build --no-deps marketing && wait_healthy marketing &&
    [[ $(docker inspect --format '{{.Image}}' "$PROJECT-marketing-1" 2>/dev/null) == "$image" ]] &&
    [[ $(running_marketing_digest 2>/dev/null) == "$digest" ]]; then
    ok "marketing $MARKETING_RELEASE running: image $image, content $digest"
    return 0
  fi
  # Restore by the previous container's image ID (captured before anything was loaded or tagged),
  # under a tag made from that ID — never by a tag that could name another image by now.
  if [[ -n $previous_image && $previous_image != "$image" ]]; then
    restore="restore-${previous_image:7:12}"
    docker tag "$previous_image" "$IMAGE_PREFIX/marketing:$restore" ||
      die "the marketing release did not start AND the previous image $previous_image is gone: the site is unavailable"
    warn "the new marketing container failed: restoring image $previous_image"
    MARKETING_RELEASE=$restore
    if compose up -d --no-build --no-deps marketing && wait_healthy marketing &&
      [[ $(docker inspect --format '{{.Image}}' "$PROJECT-marketing-1" 2>/dev/null) == "$previous_image" ]]; then
      die "the marketing release did not start; the previous image $previous_image runs again"
    fi
    die "the marketing release did not start AND the previous image $previous_image did not come back: the site is unavailable"
  fi
  die "the marketing release did not start (no other previous image to restore): the site is unavailable"
}

# --- the website's enquiry intake (ADR 0054) ---------------------------------------------------
#
# The `enquiry` container (compose.marketing.yml, profile "enquiry") is started ONLY here: an OS or
# marketing deployment never builds, starts or stops it. Its image is the one accepted on DEV (a
# `docker save` archive of exactly one DEV tag from scripts/deploy-enquiry-dev.sh), checked before
# it is loaded exactly like the portal's (review 5858165597 P2). Its spool volume is never removed.
readonly ENQUIRY_ARCHIVE_REPO=ayvo-dev-preview/enquiry
current_enquiry() { docker inspect --format '{{.Config.Image}}' "$PROJECT-enquiry-1" 2>/dev/null | sed -n "s|^$IMAGE_PREFIX/enquiry:||p"; }

check_enquiry_archive() {
  local file=$1 expected=$2 digest=$3 entries manifest index tag repos ids existing
  [[ $(sha256sum "$file" | cut -d' ' -f1) == "${digest#sha256:}" ]] ||
    die "the archive is not the approved one (SHA-256 differs from $digest): refused, nothing loaded"
  entries="$(tar -tf "$file")" || die "the archive is not a readable tar: refused, nothing loaded"
  [[ $(grep -cx 'manifest.json' <<<"$entries") == 1 && $(grep -cx 'index.json' <<<"$entries") -le 1 &&
    $(grep -cx 'repositories' <<<"$entries") -le 1 ]] ||
    die "the archive must hold exactly one manifest.json (and at most one index.json / repositories): refused"
  manifest="$(tar -xOf "$file" manifest.json)" || die "cannot read the archive's manifest.json"
  jq -e 'type == "array" and length == 1 and (.[0].RepoTags | type == "array" and length == 1)' <<<"$manifest" >/dev/null ||
    die "the archive must hold exactly one image with exactly one tag: refused, nothing loaded"
  tag="$(jq -r '.[0].RepoTags[0]' <<<"$manifest")"
  [[ $tag =~ ^${ENQUIRY_ARCHIVE_REPO//./\.}:[0-9a-f]{12}-[0-9]{8}T[0-9]{6}Z$ ]] ||
    die "the archive's tag '$tag' is not a DEV enquiry tag ($ENQUIRY_ARCHIVE_REPO:<revision12>-<time>): refused"
  ids="sha256:$(jq -r '.[0].Config | sub("^blobs/sha256/"; "") | sub("\\.json$"; "")' <<<"$manifest")"
  if grep -qx 'index.json' <<<"$entries"; then
    index="$(tar -xOf "$file" index.json)" || die "cannot read the archive's index.json"
    jq -e --arg t "$tag" '(.manifests | type == "array" and length == 1) and
      ((.manifests[0].annotations // {}) as $a
        | ($a["io.containerd.image.name"] // $t) as $n | ($n == $t or $n == "docker.io/" + $t)
        and (($a["org.opencontainers.image.ref.name"] // ($t | split(":") | last)) == ($t | split(":") | last)))' \
      <<<"$index" >/dev/null || die "the archive's index.json names another or a second image: refused, nothing loaded"
    ids="$ids $(jq -r '.manifests[0].digest' <<<"$index")"
  fi
  if grep -qx 'repositories' <<<"$entries"; then
    repos="$(tar -xOf "$file" repositories)" || die "cannot read the archive's repositories"
    jq -e --arg r "${tag%:*}" --arg t "${tag##*:}" 'keys == [$r] and (.[$r] | keys == [$t])' <<<"$repos" >/dev/null ||
      die "the archive's repositories file names another tag: refused, nothing loaded"
  fi
  [[ " $ids " == *" $expected "* ]] || die "the archive holds image $ids, not the accepted $expected: refused, nothing loaded"
  existing="$(docker image inspect --format '{{.Id}}' "$tag" 2>/dev/null || true)"
  [[ -z $existing || $existing == "$expected" ]] ||
    die "$tag already names image $existing here: refused, nothing loaded"
  ENQUIRY_ARCHIVE_TAG=$tag
}

load_enquiry_image() {
  local archive=$1 expected=$2 digest=$3 copy loaded id revision existing mode
  STEP="load the accepted enquiry image"
  [[ -f $archive && ! -L $archive ]] || die "--image-archive: $archive is not a regular file"
  mode="$(stat -c '%a' "$archive")"
  (((8#$mode & 8#022) == 0)) || die "--image-archive: $archive must not be writable by group or others"
  mkdir -p "$PROD_DIR/state"
  copy="$(umask 077 && mktemp "$PROD_DIR/state/enquiry-archive.XXXXXX")" || die "cannot make a private copy of the archive"
  ENQUIRY_ARCHIVE_COPY=$copy # removed by on_exit on any failure
  cp -- "$archive" "$copy" || die "cannot copy $archive"
  check_enquiry_archive "$copy" "$expected" "$digest"
  loaded="$(docker load -i "$copy" | sed -n 's/^Loaded image: //p')" || die "docker load of $archive failed"
  rm -f -- "$copy"
  ENQUIRY_ARCHIVE_COPY=""
  [[ $loaded == "$ENQUIRY_ARCHIVE_TAG" ]] || die "docker load reported '$loaded', not exactly $ENQUIRY_ARCHIVE_TAG"
  id="$(docker image inspect --format '{{.Id}}' "$loaded")" || die "cannot inspect $loaded"
  [[ $id == "$expected" ]] || die "the archive holds image $id, not the accepted $expected: refused"
  revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$loaded")"
  [[ $revision =~ ^[0-9a-f]{40}$ ]] || die "the image carries no source revision label"
  ENQUIRY_IMAGE_REVISION=$revision
  ENQUIRY_RELEASE="${revision:0:12}-${id:7:12}"
  existing="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/enquiry:$ENQUIRY_RELEASE" 2>/dev/null || true)"
  [[ -z $existing || $existing == "$id" ]] ||
    die "$IMAGE_PREFIX/enquiry:$ENQUIRY_RELEASE already names image $existing: refused"
  docker tag "$id" "$IMAGE_PREFIX/enquiry:$ENQUIRY_RELEASE" || die "cannot tag the accepted image"
  ok "image $id (revision $revision) loaded as $IMAGE_PREFIX/enquiry:$ENQUIRY_RELEASE"
}

record_enquiry() {
  mkdir -p "$PROD_DIR/state"
  printf '%s %s %s image=%s\n' "$ENQUIRY_RELEASE" "$(date -u +%FT%TZ)" "$1" "$2" >>"$PROD_DIR/state/enquiry.log"
}
recorded_enquiry() {
  # The image of the last SUCCESS of that release.
  [[ -f $PROD_DIR/state/enquiry.log ]] || return 0
  awk -v t="$1" '$1 == t && $3 == "SUCCESS" { for (i = 4; i <= NF; i++) if ($i ~ /^image=/) m = substr($i, 7) } END { if (m) print m }' \
    "$PROD_DIR/state/enquiry.log"
}

# The sender of enquiry mails: ENQUIRY_MAIL_FROM in prod.env when set, else the approved sender of
# the OS mails (AUTH_MAIL_FROM, prod-auth.env) — the Google Workspace relay admits only registered
# users of AYVO's domains from PROD's IPv4 (doc 038 §3). Recipient: hello@ayvo.co (compose).
enquiry_sender() {
  local from
  from="$(env_value "$SECRETS/prod.env" ENQUIRY_MAIL_FROM || true)"
  [[ -n $from ]] || from="$(env_value "$SECRETS/prod-auth.env" AUTH_MAIL_FROM || true)"
  [[ $from =~ ^[^[:space:]@\<\>]+@[a-z0-9.-]+\.[a-z]{2,}$ ]] ||
    die "no valid enquiry sender: set ENQUIRY_MAIL_FROM in prod.env or AUTH_MAIL_FROM in prod-auth.env"
  ENQUIRY_MAIL_FROM=$from
}

# The intake's own health (internal only; the edge never routes /healthz to it).
enquiry_health() { docker exec "$PROJECT-enquiry-1" wget -q -O - http://127.0.0.1:8081/healthz 2>/dev/null; }

enquiry_running_ok() {
  local image=$1 i state env
  for ((i = 0; i < 60; i++)); do
    state="$(docker inspect --format '{{.State.Health.Status}}' "$PROJECT-enquiry-1" 2>/dev/null || true)"
    [[ $state == healthy ]] && break
    sleep 2
  done
  [[ $state == healthy ]] || return 1
  [[ $(docker inspect --format '{{.Image}}' "$PROJECT-enquiry-1" 2>/dev/null) == "$image" ]] || return 1
  env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$PROJECT-enquiry-1" 2>/dev/null)" || return 1
  grep -qx 'ENQUIRY_ENV=production' <<<"$env" && grep -qx 'ENQUIRY_MAIL=google-relay' <<<"$env" &&
    grep -qx "ENQUIRY_ORIGIN=https://$MARKETING_DOMAIN" <<<"$env" || return 1
  [[ $(enquiry_health) == *'"status":"ok"'* ]]
}

# Replace only the enquiry container. A new container that does not become healthy with the
# production settings is replaced by the previous image (by its ID); without one it is stopped, so
# the form falls back to e-mail (the edge answers 503 JSON) instead of a broken intake.
start_enquiry() {
  local image=$1 previous_image=${ENQUIRY_PREVIOUS_IMAGE:-} restore
  STEP="start only the enquiry container ($ENQUIRY_RELEASE)"
  log "$STEP"
  if compose --profile enquiry up -d --no-build --no-deps enquiry && enquiry_running_ok "$image"; then
    ok "enquiry $ENQUIRY_RELEASE running: image $image, production settings, healthy"
    return 0
  fi
  if [[ -n $previous_image && $previous_image != "$image" ]]; then
    restore="restore-${previous_image:7:12}"
    docker tag "$previous_image" "$IMAGE_PREFIX/enquiry:$restore" ||
      die "the enquiry release did not start AND the previous image $previous_image is gone"
    warn "the new enquiry container failed: restoring image $previous_image"
    ENQUIRY_RELEASE=$restore
    if compose --profile enquiry up -d --no-build --no-deps enquiry && enquiry_running_ok "$previous_image"; then
      die "the enquiry release did not start; the previous image $previous_image runs again"
    fi
  fi
  stop_enquiry
  die "the enquiry release did not start: the intake is stopped, the form offers e-mail (503 JSON at the edge)"
}

stop_enquiry() {
  if [[ -n $(docker ps -aq --filter "name=^$PROJECT-enquiry-1\$") ]]; then
    docker stop "$PROJECT-enquiry-1" >/dev/null || die "the enquiry container could not be stopped"
    docker rm "$PROJECT-enquiry-1" >/dev/null || die "the enquiry container could not be removed"
  fi
}

# The intake through the public edge over valid HTTPS (certificate verified, never -k). Nothing is
# submitted that could be stored: only a token request and refused posts — no e-mail is sent.
verify_enquiry_release() {
  local pub4=$1 apex=$MARKETING_DOMAIN out body
  STEP="verify the enquiry intake over valid HTTPS"
  log "$STEP"
  eq() { curl -sS --max-time 10 --resolve "$apex:443:$pub4" --resolve "www.$apex:443:$pub4" "$@"; }
  body="$(eq -H "Origin: https://$apex" "https://$apex/enquiry/token")" || die "https://$apex/enquiry/token: no valid HTTPS"
  [[ $body =~ ^\{\"token\":\"[A-Za-z0-9._-]+\"\}$ ]] || die "GET /enquiry/token did not issue a token"
  out="$(eq -o /dev/null -w '%{http_code}' -X POST -H "Origin: https://$apex" -H 'Accept: application/json' \
    -H 'Content-Type: application/x-www-form-urlencoded' --data 'lang=en' "https://$apex/enquiry")" || die "POST /enquiry: no valid HTTPS"
  [[ $out == 400 ]] || die "an incomplete enquiry must be refused with 400 (got '$out')"
  out="$(eq -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://example.invalid' -H 'Accept: application/json' \
    --data 'lang=en' "https://$apex/enquiry")" || die "POST /enquiry: no valid HTTPS"
  [[ $out == 403 ]] || die "an enquiry from another origin must be refused with 403 (got '$out')"
  out="$(eq -o /dev/null -w '%{http_code}' -X PUT "https://$apex/enquiry")" || die "PUT /enquiry: no valid HTTPS"
  [[ $out == 405 ]] || die "PUT /enquiry must be refused (405), got '$out'"
  out="$(eq -o /dev/null -w '%{http_code}' -X POST --data 'lang=en' "https://www.$apex/enquiry")" || die "www: no valid HTTPS"
  [[ $out == 405 ]] || die "the intake must be reachable on the apex only (POST www → 405), got '$out'"
  body="$(eq "https://$apex/healthz" || true)"
  [[ $body != *'"pending"'* ]] || die "the intake's /healthz must not be reachable from the internet"
  ok "https://$apex/enquiry: token issued, incomplete / foreign / other methods refused, health not exposed"
}

# --- the hotel portal unit (doc 064 option A1) -------------------------------------------------

# The portal-web image accepted on DEV: a `docker save` archive of exactly one DEV tag (no
# registry), approved by its SHA-256 and identified by its image ID; the production tag names its
# revision AND the image, like the marketing site's. Nothing is built.
#
# Review 5858165597 P2: `docker load` sets every name an archive carries before anything could be
# checked, so the archive is checked FIRST, on a private copy that cannot change after its check:
# - its SHA-256 is the approved one (--expect-archive);
# - it holds exactly one image, the expected ID (manifest.json and index.json agree);
# - it names exactly one tag, a DEV portal-web tag ($PORTAL_ARCHIVE_REPO:<revision12>-<UTC time>) —
#   in manifest.json, in index.json's annotations and in a legacy `repositories` file alike;
# - that tag names no other image here yet.
# So no archive can rename a production image (the running one, a rollback or a restore tag).
readonly PORTAL_ARCHIVE_REPO=ayvo-dev-preview/portal-web
check_portal_archive() {
  local file=$1 expected=$2 digest=$3 entries manifest index tag repos ids existing
  [[ $(sha256sum "$file" | cut -d' ' -f1) == "${digest#sha256:}" ]] ||
    die "the archive is not the approved one (SHA-256 differs from $digest): refused, nothing loaded"
  entries="$(tar -tf "$file")" || die "the archive is not a readable tar: refused, nothing loaded"
  [[ $(grep -cx 'manifest.json' <<<"$entries") == 1 && $(grep -cx 'index.json' <<<"$entries") -le 1 &&
    $(grep -cx 'repositories' <<<"$entries") -le 1 ]] ||
    die "the archive must hold exactly one manifest.json (and at most one index.json / repositories): refused"
  manifest="$(tar -xOf "$file" manifest.json)" || die "cannot read the archive's manifest.json"
  jq -e 'type == "array" and length == 1 and (.[0].RepoTags | type == "array" and length == 1)' <<<"$manifest" >/dev/null ||
    die "the archive must hold exactly one image with exactly one tag: refused, nothing loaded"
  tag="$(jq -r '.[0].RepoTags[0]' <<<"$manifest")"
  [[ $tag =~ ^${PORTAL_ARCHIVE_REPO//./\.}:[0-9a-f]{12}-[0-9]{8}T[0-9]{6}Z$ ]] ||
    die "the archive's tag '$tag' is not a DEV portal-web tag ($PORTAL_ARCHIVE_REPO:<revision12>-<time>): refused"
  ids="sha256:$(jq -r '.[0].Config | sub("^blobs/sha256/"; "") | sub("\\.json$"; "")' <<<"$manifest")"
  if grep -qx 'index.json' <<<"$entries"; then
    index="$(tar -xOf "$file" index.json)" || die "cannot read the archive's index.json"
    jq -e --arg t "$tag" '(.manifests | type == "array" and length == 1) and
      ((.manifests[0].annotations // {}) as $a
        | ($a["io.containerd.image.name"] // $t) as $n | ($n == $t or $n == "docker.io/" + $t)
        and (($a["org.opencontainers.image.ref.name"] // ($t | split(":") | last)) == ($t | split(":") | last)))' \
      <<<"$index" >/dev/null || die "the archive's index.json names another or a second image: refused, nothing loaded"
    ids="$ids $(jq -r '.manifests[0].digest' <<<"$index")"
  fi
  if grep -qx 'repositories' <<<"$entries"; then
    repos="$(tar -xOf "$file" repositories)" || die "cannot read the archive's repositories"
    jq -e --arg r "${tag%:*}" --arg t "${tag##*:}" 'keys == [$r] and (.[$r] | keys == [$t])' <<<"$repos" >/dev/null ||
      die "the archive's repositories file names another tag: refused, nothing loaded"
  fi
  # The image ID is the config digest (classic store) or the index digest (containerd store).
  [[ " $ids " == *" $expected "* ]] || die "the archive holds image $ids, not the accepted $expected: refused, nothing loaded"
  existing="$(docker image inspect --format '{{.Id}}' "$tag" 2>/dev/null || true)"
  [[ -z $existing || $existing == "$expected" ]] ||
    die "$tag already names image $existing here: refused, nothing loaded"
  PORTAL_ARCHIVE_TAG=$tag
}

load_portal_image() {
  local archive=$1 expected=$2 digest=$3 copy loaded id revision existing mode
  STEP="load the accepted portal-web image"
  [[ -f $archive && ! -L $archive ]] || die "--image-archive: $archive is not a regular file"
  mode="$(stat -c '%a' "$archive")"
  (((8#$mode & 8#022) == 0)) || die "--image-archive: $archive must not be writable by group or others"
  mkdir -p "$PROD_DIR/state"
  copy="$(umask 077 && mktemp "$PROD_DIR/state/portal-archive.XXXXXX")" || die "cannot make a private copy of the archive"
  PORTAL_ARCHIVE_COPY=$copy # removed by on_exit on any failure
  cp -- "$archive" "$copy" || die "cannot copy $archive"
  check_portal_archive "$copy" "$expected" "$digest"
  loaded="$(docker load -i "$copy" | sed -n 's/^Loaded image: //p')" || die "docker load of $archive failed"
  rm -f -- "$copy"
  PORTAL_ARCHIVE_COPY=""
  [[ $loaded == "$PORTAL_ARCHIVE_TAG" ]] || die "docker load reported '$loaded', not exactly $PORTAL_ARCHIVE_TAG"
  id="$(docker image inspect --format '{{.Id}}' "$loaded")" || die "cannot inspect $loaded"
  [[ $id == "$expected" ]] || die "the archive holds image $id, not the accepted $expected: refused"
  revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$loaded")"
  [[ $revision =~ ^[0-9a-f]{40}$ ]] || die "the image carries no source revision label"
  PORTAL_IMAGE_REVISION=$revision
  PORTAL_RELEASE="${revision:0:12}-${id:7:12}"
  existing="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/portal-web:$PORTAL_RELEASE" 2>/dev/null || true)"
  [[ -z $existing || $existing == "$id" ]] ||
    die "$IMAGE_PREFIX/portal-web:$PORTAL_RELEASE already names image $existing: refused"
  docker tag "$id" "$IMAGE_PREFIX/portal-web:$PORTAL_RELEASE" || die "cannot tag the accepted image"
  ok "image $id (revision $revision) loaded as $IMAGE_PREFIX/portal-web:$PORTAL_RELEASE"
}

record_portal() {
  mkdir -p "$PROD_DIR/state"
  printf '%s %s %s image=%s public=%s\n' "$PORTAL_RELEASE" "$(date -u +%FT%TZ)" "$1" "$2" "${PORTAL_PUBLIC:-off}" \
    >>"$PROD_DIR/state/portal.log"
}
recorded_portal() {
  # The image of the last SUCCESS of that release.
  [[ -f $PROD_DIR/state/portal.log ]] || return 0
  awk -v t="$1" '$1 == t && $3 == "SUCCESS" { for (i = 4; i <= NF; i++) if ($i ~ /^image=/) m = substr($i, 7) } END { if (m) print m }' \
    "$PROD_DIR/state/portal.log"
}

# --- the public portal fails closed (review 5858165597 P1) -------------------------------------
#
# The public site (PORTAL_PUBLIC=on) serves whatever portal-web runs. A portal that fails its public
# check is never left open: it goes back to an image that was verified as public (and is verified
# again), otherwise only portal-web is stopped — the portal route then answers only the edge's own
# 503. Neither the edges nor the OS, Finance, QR, ID or marketing are restarted, and they are
# checked again afterwards. The same "fast stop" as doc 064 §3, done automatically.

# The last portal record as "<status> <image> <public>" (empty without one).
last_portal_record() {
  [[ -f $PROD_DIR/state/portal.log ]] || return 0
  awk '{ l = $0 } END { if (l == "") exit; n = split(l, f, " "); s = f[3]
    for (i = 4; i <= n; i++) { if (f[i] ~ /^image=/) m = substr(f[i], 7); if (f[i] ~ /^public=/) p = substr(f[i], 8) }
    print s, m, p }' "$PROD_DIR/state/portal.log"
}
# The image was the last one verified over valid HTTPS as the public portal.
portal_verified_public() {
  local status image public
  read -r status image public <<<"$(last_portal_record)" || true
  [[ -n ${1:-} && ($status == SUCCESS || $status == RESTORED) && $image == "$1" && $public == on ]]
}

stop_portal_web() {
  [[ -n $(docker ps -aq --filter "name=^$PROJECT-portal-web-1\$") ]] || return 0
  docker stop "$PROJECT-portal-web-1" >/dev/null && docker rm "$PROJECT-portal-web-1" >/dev/null
}

# Closed: no portal-web, and the public portal host serves no portal page — only the edge's 503
# (or nothing at all).
verify_portal_closed() {
  local pub4=$1 code
  [[ -z $(docker ps -aq --filter "name=^$PROJECT-portal-web-1\$") ]] || return 1
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$PORTAL_DOMAIN:443:$pub4" "https://$PORTAL_DOMAIN/login" || true)"
  [[ $code == 503 || $code == 000 ]]
}

# After the portal was closed or restored: the staff OS (tailnet), QR, ID and marketing unchanged.
verify_other_hosts() {
  local pub4=$1 unknown code
  STEP="verify that only the portal changed: the OS, QR, ID and marketing still answer"
  log "$STEP"
  code="$(edge_status "https://$DOMAIN/login" || true)"
  [[ $code == 200 ]] || die "after closing the portal, https://$DOMAIN/login (tailnet) answered '$code'"
  unknown="$(head -c 16 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=')"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$QR_DOMAIN:443:$pub4" "https://$QR_DOMAIN/$unknown" || true)"
  [[ $code == 404 ]] || die "after closing the portal, https://$QR_DOMAIN/<unknown token> answered '$code'"
  verify_id_edge "$pub4"
  if [[ -n ${MARKETING_RELEASE:-} ]]; then verify_marketing_release "$pub4"; else verify_marketing_edge "$pub4"; fi
  ok "the OS sign-in, the QR passport, ID and marketing answer as before"
}

# Close (or restore) only the portal route. Sets PORTAL_OUTCOME; the caller fails the step.
close_portal_route() {
  local pub4=$1 failed=$2 previous=${PORTAL_PREVIOUS_IMAGE:-} restore
  STEP="the public portal failed its check: close only the portal route"
  warn "$STEP (image $failed)"
  # PORTAL_PREVIOUS_PUBLIC: the previous image was the verified public portal when this run began.
  if [[ -n $previous && $previous != "$failed" && $PORTAL_PREVIOUS_PUBLIC == true ]]; then
    restore="restore-${previous:7:12}"
    PORTAL_RELEASE=$restore
    if docker tag "$previous" "$IMAGE_PREFIX/portal-web:$restore" &&
      compose --profile portal up -d --no-build --no-deps portal-web && wait_healthy portal-web &&
      [[ $(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null) == "$previous" ]] &&
      (verify_portal_private) && (verify_portal_release "$pub4"); then
      record_portal RESTORED "$previous"
      verify_other_hosts "$pub4"
      PORTAL_OUTCOME="the previous public portal image $previous runs again, verified over HTTPS"
      return 0
    fi
    warn "the previous public portal image $previous did not verify again: closing the portal route"
  fi
  stop_portal_web || die "portal-web could not be stopped: the portal route may be OPEN — stop it by hand (doc 064 §3)"
  verify_portal_closed "$pub4" ||
    die "https://$PORTAL_DOMAIN still serves a page after portal-web was stopped: close it by hand (doc 064 §3)"
  PORTAL_RELEASE=${PORTAL_RELEASE:-none}
  record_portal CLOSED none
  verify_other_hosts "$pub4"
  PORTAL_OUTCOME="portal-web stopped, the portal route is closed (the edge answers 503); everything else unchanged"
}

# An OS deployment with PORTAL_PUBLIC=on (re)creates the public edge with the portal site: a running
# portal-web that was never verified as public is stopped BEFORE that, so the edge never opens an
# unverified portal. `--portal` then starts and verifies it (and closes the route if that fails).
hold_unverified_portal() {
  [[ $PORTAL_ENABLED == true && $PORTAL_PUBLIC == on ]] || return 0
  local running
  running="$(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null || true)"
  [[ -n $running ]] || return 0
  portal_verified_public "$running" && return 0
  STEP="hold the portal: portal-web ($running) was never verified as the public portal"
  log "$STEP"
  stop_portal_web || die "portal-web could not be stopped before its public site opens"
  PORTAL_RELEASE=${PORTAL_RELEASE:-none}
  record_portal CLOSED none
  PORTAL_RELEASE=""
  ok "portal-web stopped: the public site serves the portal only after --portal verifies it"
}

# Replace only portal-web (profile "portal"); the OS, Finance and the edges are not restarted. If the
# new container does not become healthy as the expected image, the previous image is started again.
start_portal() {
  local image=$1 previous_image=${PORTAL_PREVIOUS_IMAGE:-} restore
  STEP="start only portal-web ($PORTAL_RELEASE)"
  log "$STEP"
  if compose --profile portal up -d --no-build --no-deps portal-web && wait_healthy portal-web &&
    [[ $(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null) == "$image" ]]; then
    ok "portal-web $PORTAL_RELEASE running: image $image"
    return 0
  fi
  # Public (review 5858165597 P1): whatever now runs may be served publicly — back only to an image
  # verified as public (and verified again), else the portal route is closed.
  if [[ $PORTAL_PUBLIC == on ]]; then
    record_portal UNVERIFIED "$image"
    close_portal_route "$PROD_PUBLIC_IPV4" "$image"
    die "the portal release did not start: $PORTAL_OUTCOME"
  fi
  if [[ -n $previous_image && $previous_image != "$image" ]]; then
    restore="restore-${previous_image:7:12}"
    docker tag "$previous_image" "$IMAGE_PREFIX/portal-web:$restore" ||
      die "portal-web did not start AND the previous image $previous_image is gone: the portal is unavailable"
    warn "the new portal-web failed: restoring image $previous_image"
    PORTAL_RELEASE=$restore
    if compose --profile portal up -d --no-build --no-deps portal-web && wait_healthy portal-web &&
      [[ $(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null) == "$previous_image" ]]; then
      die "the portal release did not start; the previous image $previous_image runs again"
    fi
    die "the portal release did not start AND the previous image $previous_image did not come back"
  fi
  die "the portal release did not start (no previous image to restore): the portal is unavailable"
}

# Privately, from inside portal-web (nothing public needed): its own page, its two contracts' hosts
# reachable, and no database, Redis or the staff web on its networks (doc 064 §4).
verify_portal_private() {
  STEP="verify portal-web privately (its page, its contracts, its isolation)"
  log "$STEP"
  docker exec "$PROJECT-portal-web-1" node -e "
    const net = require('node:net');
    const reach = (host, port) => new Promise((ok) => {
      const s = net.connect({ host, port, timeout: 2000 }, () => { s.destroy(); ok(true); });
      s.on('error', () => ok(false)); s.on('timeout', () => { s.destroy(); ok(false); });
    });
    (async () => {
      const page = await fetch('http://127.0.0.1:3200/login').then((r) => r.status, () => 0);
      if (page !== 200) throw new Error('portal-web /login answered ' + page);
      for (const [h, p] of [['api', 4000], ['finance', 4010]])
        if (!(await reach(h, p))) throw new Error(h + ':' + p + ' is not reachable');
      for (const [h, p] of [['postgres', 5432], ['redis', 6379], ['web', 3000], ['caddy', 443]])
        if (await reach(h, p)) throw new Error(h + ':' + p + ' must not be reachable from portal-web');
    })().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });" ||
    die "portal-web is not private as required (doc 064 §4)"
  ok "portal-web: /login 200; api and finance reachable; postgres, redis, web and caddy not"
}

# The public portal (PORTAL_PUBLIC=on): valid HTTPS (never -k), the sign-in page with the portal's
# own nonce CSP, no /api at all, only the allowed methods, no other host behind the name.
verify_portal_release() {
  [[ $PORTAL_PUBLIC == on ]] || return 0
  local pub4=$1 out path headers
  STEP="verify the public portal over valid HTTPS"
  log "$STEP"
  pt() { curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 --resolve "$PORTAL_DOMAIN:443:$pub4" "$@"; }
  headers="$(curl -sS -D - -o /dev/null --max-time 10 --resolve "$PORTAL_DOMAIN:443:$pub4" "https://$PORTAL_DOMAIN/login")" ||
    die "https://$PORTAL_DOMAIN: no valid HTTPS (certificate or connection)"
  grep -qE '^HTTP/[0-9.]+ 200' <<<"$headers" || die "https://$PORTAL_DOMAIN/login did not answer 200"
  grep -qiE "^content-security-policy:.*'nonce-" <<<"$headers" || die "the portal's sign-in page has no nonce CSP"
  for path in /api /api/health /api/internal/v1/portal/session /api/admin/hotels; do
    if out="$(pt "https://$PORTAL_DOMAIN$path" 2>/dev/null)"; then
      die "https://$PORTAL_DOMAIN$path must be aborted, got '$out'"
    fi
  done
  out="$(pt -X PUT "https://$PORTAL_DOMAIN/login")" || die "https://$PORTAL_DOMAIN: no valid HTTPS"
  [[ $out == "405 " ]] || die "PUT https://$PORTAL_DOMAIN/login must be refused (405), got '$out'"
  out="$(pt -H "Host: $DOMAIN" "https://$PORTAL_DOMAIN/")" || die "https://$PORTAL_DOMAIN: no valid HTTPS"
  [[ $out == "421 " ]] || die "a request for $DOMAIN through $PORTAL_DOMAIN must be refused (421), got '$out'"
  ok "https://$PORTAL_DOMAIN: valid certificate, sign-in with nonce CSP, no API, only allowed methods"
}

# After an OS deployment with PORTAL_PUBLIC=on: the edge is PREPARED (its :80 challenge path and
# https redirect); HTTPS only as a named not-ready state until portal-web runs (--portal).
verify_portal_edge() {
  [[ $PORTAL_ENABLED == true && $PORTAL_PUBLIC == on && -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.portal-edge.yml ]] || return 0
  local pub4=$1 code rc
  STEP="verify (local hint only): the portal edge is prepared"
  code="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 5 --resolve "$PORTAL_DOMAIN:80:$pub4" "http://$PORTAL_DOMAIN/login" || true)"
  [[ $code == "301 https://$PORTAL_DOMAIN/login" ]] || die "http://$PORTAL_DOMAIN/login via the public IPv4 must redirect to https (got '$code')"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 --resolve "$PORTAL_DOMAIN:80:$pub4" \
    "http://$PORTAL_DOMAIN/.well-known/acme-challenge/ayvo-deploy-check" || true)"
  [[ $code =~ ^[1-5][0-9][0-9]$ ]] || die "the ACME challenge path of $PORTAL_DOMAIN does not reach the public edge (got '$code')"
  # A portal-web still running here was verified as public before (hold_unverified_portal): it is
  # verified again behind the new edge, and closed if that fails (review 5858165597 P1).
  local running
  running="$(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null || true)"
  if [[ -n $running ]]; then
    if (verify_portal_release "$pub4"); then
      ok "the public portal ($PORTAL_RELEASE) verified again behind the new edge"
      return 0
    fi
    record_portal UNVERIFIED "$running"
    PORTAL_PREVIOUS_IMAGE="" PORTAL_PREVIOUS_PUBLIC=false close_portal_route "$pub4" "$running"
    PORTAL_FAILED="the public portal failed its check after the OS deployment: $PORTAL_OUTCOME"
    return 0
  fi
  rc=0
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$PORTAL_DOMAIN:443:$pub4" "https://$PORTAL_DOMAIN/login" 2>/dev/null)" || rc=$?
  if ((rc != 0)); then
    warn "portal edge PREPARED, NOT LIVE: https://$PORTAL_DOMAIN has no valid certificate yet (curl exit $rc)"
  elif [[ $code == 503 ]]; then
    warn "portal edge PREPARED, NOT LIVE: https://$PORTAL_DOMAIN answers 503 (deploy portal-web: --portal)"
  fi
  ok "portal edge prepared on $pub4 (:80 challenge path and https redirect; release state above)"
}

# --- deploy steps -----------------------------------------------------------------------------

# A revision whose images were already built here is never built again (PROD 2026-11-16): every
# build moves the tag <release> to a new image ID (BuildKit adds a fresh attestation index even on
# a full cache hit), the containerd image store then forgets the previous ID although containers
# still run it, Compose keeps those containers (same platform manifest), and Finance is pinned to
# a vanished ID.
#
# preflight_images decides BEFORE anything changes (read-only; --check runs the same) and sets
# IMAGES_ACTION: "reuse" when all three tags name their IDs in state/images/<release>, "build"
# when none of the tags exists (the first build, or a release whose images were removed). Anything
# else stops: a tag that moved, only some tags, or tags without a record (an interrupted build or
# missing evidence) — never silently rebuilt over (doc 036 §7).
preflight_images() {
  STEP="check the images of $AYVO_RELEASE before anything changes"
  local file=$PROD_DIR/state/images/$AYVO_RELEASE image recorded tagged listed present=0
  # Absent only by one successful, exact listing; a Docker error is a stop, never "no images"
  # (that would build over the record).
  listed="$(docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$IMAGE_PREFIX/*:$AYVO_RELEASE")" ||
    die "cannot list the images of $AYVO_RELEASE (docker): stop; state/images and the images stay untouched"
  for image in api api-migrate web; do
    grep -qxF "$IMAGE_PREFIX/$image:$AYVO_RELEASE" <<<"$listed" || continue
    present=$((present + 1))
    tagged="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/$image:$AYVO_RELEASE")" ||
      die "cannot inspect $IMAGE_PREFIX/$image:$AYVO_RELEASE (docker): stop; state/images and the images stay untouched"
    [[ $tagged =~ ^sha256:[0-9a-f]{64}$ ]] || die "$IMAGE_PREFIX/$image:$AYVO_RELEASE has no image ID: stop"
    if [[ -f $file ]]; then
      recorded="$(awk -v s="$image" '$1 == s { print $2 }' "$file")"
      [[ $tagged == "$recorded" ]] ||
        die "$IMAGE_PREFIX/$image:$AYVO_RELEASE names $tagged, not the recorded ${recorded:-nothing}: the tag moved since $AYVO_RELEASE was built; stop (doc 036 §7)"
    fi
  done
  if ((present == 0)); then
    IMAGES_ACTION=build
    ok "no images of $AYVO_RELEASE here: they will be built"
    return 0
  fi
  [[ -f $file ]] ||
    die "$present image tag(s) of $AYVO_RELEASE exist without a record in state/images (an interrupted build or missing evidence): stop; doc 036 §7 says how to remove unused tags deliberately"
  ((present == 3)) || die "only some images of $AYVO_RELEASE are still tagged here: stop (doc 036 §7)"
  IMAGES_ACTION=reuse
  ok "images of $AYVO_RELEASE are tagged as recorded: they will be reused, not built again"
}

# --rollback: the images to start must be the ones recorded for that release, checked before the
# portal is held or any service changes.
preflight_rollback_images() {
  STEP="check the images of $ROLLBACK before anything changes"
  local file=$PROD_DIR/state/images/$ROLLBACK image recorded tagged listed
  [[ -f $file ]] ||
    die "no image IDs are recorded for $ROLLBACK (state/images): its images cannot be verified; stop"
  listed="$(docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$IMAGE_PREFIX/*:$ROLLBACK")" ||
    die "cannot list the images of $ROLLBACK (docker): stop before any change"
  for image in api web; do
    grep -qxF "$IMAGE_PREFIX/$image:$ROLLBACK" <<<"$listed" || die "image $IMAGE_PREFIX/$image:$ROLLBACK is gone"
    tagged="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/$image:$ROLLBACK")" ||
      die "cannot inspect $IMAGE_PREFIX/$image:$ROLLBACK (docker): stop before any change"
    recorded="$(awk -v s="$image" '$1 == s { print $2 }' "$file")"
    [[ $tagged == "$recorded" ]] ||
      die "$IMAGE_PREFIX/$image:$ROLLBACK names $tagged, not the recorded ${recorded:-nothing}: stop before any change (doc 036 §7)"
  done
  ok "images of $ROLLBACK are tagged as recorded"
}

# Read-only SQL in the postgres container as its own (privileged) user, as the backup reads it: the
# SQL on stdin runs inside BEGIN READ ONLY … ROLLBACK and any error ends psql with a failure.
read_only_sql() {
  { echo 'BEGIN READ ONLY;' && cat && echo 'ROLLBACK;'; } |
    compose exec -T postgres sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}

# How far the bottle-cycle chain is applied, from the migration history: "old" = none of its
# migrations was ever started, "applied" = all finished (none only rolled back), "partial (…)" =
# anything between (a failed or interrupted migrate). Fails when the history cannot be read.
first_write_schema() {
  local names out all
  # shellcheck disable=SC2086 # the migrations are a list of names
  names="$(printf "'%s'," $FIRST_WRITE_MIGRATIONS)"
  all="$(wc -w <<<"$FIRST_WRITE_MIGRATIONS")"
  out="$(read_only_sql <<<"SELECT count(DISTINCT migration_name) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) || '|' || count(DISTINCT migration_name) || '|' || count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) FROM _prisma_migrations WHERE migration_name IN (${names%,});")" ||
    return 1
  [[ $out =~ ^[0-9]+\|[0-9]+\|[0-9]+$ ]] || return 1
  case $out in
    '0|0|0') echo old ;;
    "$all|$all|0") echo applied ;;
    *) echo "partial (finished|started|unfinished: $out of $all)" ;;
  esac
}

# The reviewed detector of this checkout (the script's own commit); fails unless it is exactly it.
first_write_detector() {
  local file=$REPO_ROOT/$FIRST_WRITE_DETECTOR sum
  [[ -f $file ]] || return 1
  sum="$(sha256sum <"$file")" || return 1
  [[ ${sum%% *} == "$FIRST_WRITE_DETECTOR_SHA256" ]] || return 1
  printf '%s\n' "$file"
}

# --rollback over the bottle-cycle chain (doc 070 §5): after its first write the older code cannot
# read the data (a BOTTLES receipt answers 500) — fix forward only, there is no override. Decided
# by the migration history first, for every target, never by a file being there:
#   unreadable or partly applied        → stop before any change (whatever the target);
#   never started                       → only a target without the chain (it was made for it);
#   all finished, target with the chain → it reads that data (no detector);
#   all finished, target without it     → the detector, api/web paused while it is read.
# The running release is checked before it is paused (the deploy lock is held); every doubt stops.
rollback_first_write_guard() {
  local AYVO_RELEASE=$PREVIOUS name missing=0 schema detector service container running recorded out
  STEP="first-write guard: may $ROLLBACK run on this database (doc 070 §5)"
  log "$STEP"
  [[ -n $PREVIOUS ]] || die "production is not running: there is nothing to roll back from"
  for name in $FIRST_WRITE_MIGRATIONS; do
    [[ -f $(release_dir "$ROLLBACK")/apps/api/prisma/migrations/$name/migration.sql ]] || missing=$((missing + 1))
  done
  schema="$(first_write_schema)" ||
    die "the migration history (_prisma_migrations) is not readable: stop before any change"
  case $schema in
    old)
      ((missing > 0)) ||
        die "the bottle-cycle migrations never ran here, but $ROLLBACK was made for them: no verified state; stop before any change"
      ok "the bottle-cycle migrations never ran here: no first-write limit (as before the chain)"
      return 0
      ;;
    applied)
      if ((missing == 0)); then
        ok "the bottle-cycle chain is applied and $ROLLBACK has its migrations (reads their data): no first-write limit"
        return 0
      fi
      ;;
    *) die "the bottle-cycle chain is $schema: no verified state for $ROLLBACK; stop before any change, the owner decides (doc 036 §7)" ;;
  esac
  detector="$(first_write_detector)" ||
    die "$FIRST_WRITE_DETECTOR is missing or not the reviewed one (sha256 $FIRST_WRITE_DETECTOR_SHA256): stop before any change"
  # What a stop starts again: the release recorded as current, running exactly its recorded IDs.
  [[ $(cut -c1-12 "$PROD_DIR/state/current-release" 2>/dev/null) == "$PREVIOUS" ]] ||
    die "state/current-release is not the running $PREVIOUS: stop before any change"
  [[ -f $PROD_DIR/state/images/$PREVIOUS ]] ||
    die "no image IDs are recorded for the running $PREVIOUS (state/images): stop before any change"
  for service in api web; do
    read -r container running <<<"$(docker inspect --format '{{.Id}} {{.Image}}' "$PROJECT-$service-1" 2>/dev/null || true)" || true
    recorded="$(awk -v s="$service" '$1 == s { print $2 }' "$PROD_DIR/state/images/$PREVIOUS")"
    [[ -n ${running:-} && $running == "$recorded" ]] ||
      die "$service runs ${running:-nothing}, not the recorded ${recorded:-nothing} of $PREVIOUS: stop before any change"
    [[ $container =~ ^[0-9a-f]{64}$ ]] || die "$service has no container ID: stop before any change"
    GUARD_IDS[$service]=$running
    GUARD_CTRS[$service]=$container
  done
  compose config --quiet || die "the Compose configuration of the running $PREVIOUS does not validate: stop before any change"

  STEP="first-write guard: pause api and web of $PREVIOUS while the data is read"
  log "$STEP"
  GUARD_PAUSED=reading
  # From here a signal (a lost session, Ctrl-C) must end as a failure, so on_exit reports the pause.
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  compose stop api web || resume_after_guard "api/web of $PREVIOUS did not stop"
  STEP="first-write guard: read the data (read only, $FIRST_WRITE_DETECTOR)"
  out="$(read_only_sql <"$detector")" || resume_after_guard "the detector failed (SQL error or no database)"
  [[ $out == "$FIRST_WRITE_NONE" ]] ||
    resume_after_guard "first write of the bottle-cycle chain found (${out:-no answer}): rollback to $ROLLBACK refused — fix forward (doc 070 §5)"
  GUARD_PAUSED=allowed
  ok "no first write ($out): $ROLLBACK may run; api/web stay stopped until it starts"
}

# A stop of the guard after the pause: the very containers just stopped start again (the same
# container and image IDs, nothing recreated, no state recorded, the portal and Finance untouched),
# then it stops.
resume_after_guard() {
  local reason=$1 service container running
  STEP="first-write guard: start the paused api and web of $PREVIOUS again"
  log "$STEP"
  compose start api web || die "$reason; and api/web of $PREVIOUS did not start again"
  wait_healthy api || die "$reason; and api of $PREVIOUS did not become healthy again"
  wait_healthy web || die "$reason; and web of $PREVIOUS did not become healthy again"
  for service in api web; do
    read -r container running <<<"$(docker inspect --format '{{.Id}} {{.Image}}' "$PROJECT-$service-1" 2>/dev/null || true)" || true
    [[ ${container:-} == "${GUARD_CTRS[$service]}" && ${running:-} == "${GUARD_IDS[$service]}" ]] ||
      die "$reason; and $service is container ${container:-none} (${running:-no image}), not the paused ${GUARD_CTRS[$service]:0:12} (${GUARD_IDS[$service]})"
  done
  GUARD_PAUSED=""
  die "$reason. $PREVIOUS runs again unchanged (same containers); nothing was rolled back"
}

# on_exit while the guard's pause lasts (from the stop until the rollback's start is verified): what
# each container is now. Only when both are still the very containers paused, stopped, is the
# documented restore their start; anything else (replaced by the rollback's start, missing, unclear)
# is named, never answered with a blind start.
guard_exit_note() {
  local service container image running same=0 stopped=0
  echo "The first-write guard had paused api and web of $PREVIOUS ($GUARD_PAUSED). Now:"
  for service in api web; do
    container="" image="" running=""
    read -r container image running <<<"$(docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}}' "$PROJECT-$service-1" 2>/dev/null || true)" || true
    # The same container only by its own ID: one Compose recreated from the same image is not it.
    if [[ -n $container && $container == "${GUARD_CTRS[$service]:-}" ]]; then
      same=$((same + 1))
      [[ $running == false ]] && stopped=$((stopped + 1))
      echo "  $service: the paused container ${container:0:12} of $PREVIOUS ($image, running: $running)"
    else
      echo "  $service: ${container:+container ${container:0:12} }(${image:-no container}, running: ${running:-unknown}), not the paused ${GUARD_CTRS[$service]:0:12} (${GUARD_IDS[$service]:-unknown})"
    fi
  done
  if ((same == 2 && stopped == 2)); then
    echo "Both are the paused containers, stopped: nothing was rolled back. Start the same ones again:"
    echo "  docker start $PROJECT-api-1 $PROJECT-web-1"
  elif ((same == 2)); then
    echo "Both are the paused containers of $PREVIOUS; start any that is not running: docker start $PROJECT-api-1 $PROJECT-web-1"
  else
    echo "Not both are the paused containers (the start of $ROLLBACK replaced at least one, or the state is unclear):"
    echo "do NOT start anything by hand. Inspect them (docker ps -a --filter name=$PROJECT-), then either finish the"
    echo "rollback (scripts/deploy-prod.sh --rollback $ROLLBACK) or return to the recorded images of $PREVIOUS"
    echo "(scripts/deploy-prod.sh --rollback $PREVIOUS)."
  fi
}

# --check: the guard's state now, read only and nothing paused (writes go on: a hint, never a stop).
first_write_report() {
  local schema detector out
  if ! schema="$(first_write_schema 2>/dev/null)"; then
    warn "first-write guard: the migration history is not readable now (no running database?)"
    return 0
  fi
  if [[ $schema != applied ]]; then
    ok "first-write guard: the bottle-cycle chain is $schema here"
    return 0
  fi
  if ! detector="$(first_write_detector)"; then
    warn "first-write guard: $FIRST_WRITE_DETECTOR is missing or not the reviewed one"
    return 0
  fi
  if ! out="$(read_only_sql <"$detector" 2>/dev/null)"; then
    warn "first-write guard: the detector failed"
  elif [[ $out == "$FIRST_WRITE_NONE" ]]; then
    ok "first-write guard: no first write yet ($out): a rollback to a release before the chain is still allowed"
  else
    warn "first-write guard: first write found ($out): a rollback to a release before the chain is refused"
  fi
}

build_images() {
  [[ -n ${IMAGES_ACTION:-} ]] || die "preflight_images did not run"
  if [[ $IMAGES_ACTION == reuse ]]; then
    ok "images of $AYVO_RELEASE already built here: reused as recorded, not built again"
    return 0
  fi
  # A record of removed images must not outlive this build: interrupted, the tags it leaves then
  # have no record and the next run stops (preflight_images) instead of building over them.
  rm -f "$PROD_DIR/state/images/$AYVO_RELEASE"
  # One image at a time: the server has 4 GB RAM (doc 036 §2).
  local service
  for service in api migrate web; do
    STEP="build the $service image"
    log "$STEP ($IMAGE_PREFIX/*:$AYVO_RELEASE)"
    compose build "$service" || die "building $service failed"
  done
  ok "images built for $AYVO_RELEASE"
  record_built_images
}

# The image IDs this release was built as (Finance is pinned to them — PROD78-R1): a tag can be
# moved by a later, interrupted build of the same revision; an ID cannot.
record_built_images() {
  local service file id
  mkdir -p "$PROD_DIR/state/images"
  file="$PROD_DIR/state/images/$AYVO_RELEASE"
  : >"$file.partial"
  for service in api api-migrate web; do
    id="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/$service:$AYVO_RELEASE")" ||
      die "cannot read the image ID of $IMAGE_PREFIX/$service:$AYVO_RELEASE"
    [[ $id =~ ^sha256:[0-9a-f]{64}$ ]] || die "$IMAGE_PREFIX/$service:$AYVO_RELEASE has no image ID"
    printf '%s %s\n' "$service" "$id" >>"$file.partial"
  done
  mv "$file.partial" "$file"
}

wait_healthy() {
  local service=$1 id state i
  for ((i = 0; i < 90; i++)); do
    id="$(compose ps -q "$service")"
    state="$(docker inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null || true)"
    [[ $state == healthy ]] && return 0
    sleep 2
  done
  return 1
}

# The S3 backup tool's state (lock, results, tmp) — owned by the approved owner, like the timer's
# StateDirectory=ayvo-backup (ops/prod-backup/systemd/ayvo-prod-backup@.service).
readonly BACKUP_STATE_DIR=/var/lib/ayvo-backup # = ayvo_backup STATE_DIR

# Entries of the backup state that the owner does not own (names only, never contents).
foreign_backup_state() { find "$BACKUP_STATE_DIR" ! -user "$(owner_uid)" -printf '%P\n' 2>/dev/null | head -n 5; }

# The pre-deploy S3 backup in the context of the scheduled one (User=ayvo, its primary group,
# SupplementaryGroups=docker, UMask=0077): its credentials stay ayvo:600 and everything it writes
# stays usable by the timer. A root run was refused by those credentials and left a root-owned
# result that broke `status` for ayvo (PROD 2026-10-24). docker is given to this one process
# only (runuser -G), never permanently. Returns the tool's exit code (75 = busy).
s3_backup_as_owner() {
  local reason=$1 owner group home rc=0 foreign
  owner=$DEPLOY_OWNER
  group="$(id -gn "$owner")" || die "the approved owner $owner has no group"
  home="$(getent passwd "$owner" | cut -d: -f6)"
  if [[ ! -d $BACKUP_STATE_DIR ]]; then
    install -d -o "$owner" -g "$group" -m 0750 "$BACKUP_STATE_DIR" || die "cannot create $BACKUP_STATE_DIR"
  fi
  foreign="$(foreign_backup_state)"
  [[ -z $foreign ]] || die "$BACKUP_STATE_DIR has entries not owned by $owner (${foreign//$'\n'/, }): the backup timer could not use them — inspect and restore their owner, never delete results blindly"
  # systemd's default PATH, as the timer's service gets it. The reason is an argument of sh, not code.
  # shellcheck disable=SC2016
  local cmd=(env -i "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" "HOME=$home" "PYTHONPATH=/usr/local/lib/ayvo-backup"
    PYTHONDONTWRITEBYTECODE=1 sh -c 'umask 077 && exec python3 -m ayvo_backup run --kind daily --reason "$1"' sh "$reason")
  if [[ $(id -u) == 0 ]]; then
    runuser -u "$owner" -g "$group" -G docker -- "${cmd[@]}" || rc=$?
  else
    "${cmd[@]}" || rc=$? # check_runner: the approved owner itself
  fi
  foreign="$(foreign_backup_state)"
  [[ -z $foreign ]] || die "the backup left entries not owned by $owner in $BACKUP_STATE_DIR (${foreign//$'\n'/, })"
  return "$rc"
}

# Arguments: the writers whose code the migration replaces (default: the OS — web and api), and
# the backup's label. Only those are stopped: nothing they write may follow the dump, and their old
# code must not run against the new schema. The Finance unit (`--finance`) stops only `finance`
# (and only on an upgrade, when it runs): its migrations change schema finance only, and the OS
# keeps serving — Finance itself needs the running API (incident 2026-10-26, doc 036 §10).
backup_before_migration() {
  local writers=${1:-web api} label=${2:-$AYVO_RELEASE}
  STEP="stop the writers whose code changes ($writers) for a consistent backup"
  # shellcheck disable=SC2086 # the writers are a list of service names
  if [[ -n $(compose ps -q $writers) ]]; then
    log "$STEP"
    # shellcheck disable=SC2086
    compose stop $writers || die "$writers did not stop"
    ok "$writers stopped (started again after the migration)"
  fi
  STEP="back up the database before migrating"
  log "$STEP"
  local tables
  tables="$(compose exec -T postgres sh -c 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = '\''public'\''"')" ||
    die "cannot read the database"
  if [[ $tables == 0 ]]; then
    ok "empty database (first installation from the migrations): nothing to back up"
    return
  fi
  mkdir -p "$PROD_DIR/backups"
  BACKUP_FILE="$PROD_DIR/backups/predeploy-$(date -u +%Y%m%dT%H%M%SZ)-${label}.dump"
  compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6' \
    >"$BACKUP_FILE.partial" || die "pg_dump failed"
  [[ -s $BACKUP_FILE.partial ]] || die "the dump is empty"
  compose exec -T postgres pg_restore --list <"$BACKUP_FILE.partial" >/dev/null || die "the dump is not readable"
  mv "$BACKUP_FILE.partial" "$BACKUP_FILE"
  sha256sum "$BACKUP_FILE" >"$BACKUP_FILE.sha256"
  ok "dump $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
  if [[ -d /usr/local/lib/ayvo-backup ]]; then
    STEP="upload a backup to S3 before migrating (doc 035)"
    log "$STEP"
    local attempt rc
    for attempt in 1 2 3 4 5; do
      rc=0
      s3_backup_as_owner "pre-deploy ${label}" || rc=$?
      # 75: a scheduled backup is running right now — wait for it, then take our own.
      ((rc == 75)) || break
      warn "a scheduled backup is running; retrying in 60 s ($attempt/5)"
      sleep 60
    done
    ((rc == 0)) || die "the S3 backup failed (exit $rc): no migration without it (the local dump is $BACKUP_FILE)"
    ok "backup uploaded and verified"
  else
    warn "the backup tool (doc 035) is not installed: only the local dump protects this migration"
  fi
}

migrate() {
  STEP="migrate the database (prisma migrate deploy)"
  log "$STEP"
  MIGRATED=true
  compose --profile tools run --rm migrate || die "the migration failed"
  ok "migrations applied"
}

start_services() {
  STEP="start api and web, then caddy, dns and the public QR edge"
  log "$STEP"
  # Always recreated: Compose compares only the platform manifest, so a tag that names another
  # image ID with the same content would leave the old container (and its ID) running.
  compose up -d --no-build --force-recreate api web || die "api/web did not start"
  wait_healthy api || die "api did not become healthy"
  wait_healthy web || die "web did not become healthy"
  check_running_images
  compose up -d --no-build caddy dns qr-edge || die "caddy/dns/qr-edge did not start"
  ok "services running $AYVO_RELEASE"
}

# api and web run exactly the image IDs their tags name — and, when recorded, the IDs this
# release was built as (state/images, what Finance is pinned to).
check_running_images() {
  STEP="check the running image IDs of $AYVO_RELEASE"
  local file=$PROD_DIR/state/images/$AYVO_RELEASE service running tagged recorded
  for service in api web; do
    running="$(docker inspect --format '{{.Image}}' "$PROJECT-$service-1" 2>/dev/null || true)"
    tagged="$(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/$service:$AYVO_RELEASE" 2>/dev/null || true)"
    [[ -n $running && $running == "$tagged" ]] ||
      die "$service runs ${running:-nothing}, not $IMAGE_PREFIX/$service:$AYVO_RELEASE (${tagged:-missing})"
    if [[ -f $file ]]; then
      recorded="$(awk -v s="$service" '$1 == s { print $2 }' "$file")"
      [[ $running == "$recorded" ]] ||
        die "$service runs $running, not the image $AYVO_RELEASE was built as ($recorded)"
    fi
  done
  ok "api and web run the image IDs of $AYVO_RELEASE"
}

# --- verification -----------------------------------------------------------------------------

edge_status() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$DOMAIN:443:$PROD_TAILNET_IPV4" "$@"; }

verify() {
  local i code health
  STEP="verify: API health (PostgreSQL, Redis, production)"
  log "$STEP"
  health="$(compose exec -T caddy wget -q -O - http://api:4000/api/health 2>/dev/null)" ||
    die "api /api/health is not reachable from Caddy"
  jq -e '.status == "ok" and .environment == "production" and .checks.database == "up" and .checks.redis == "up"' \
    <<<"$health" >/dev/null || die "the API is not healthy: $(jq -c '{status, environment, checks}' <<<"$health")"
  compose exec -T caddy wget -q -O /dev/null http://web:3000/login || die "web is not reachable from Caddy"
  ok "api: production, database up, redis up; web reachable"

  STEP="verify: https://$DOMAIN through the tailnet (the first installation waits for the certificate)"
  log "$STEP"
  for ((i = 0; i < 90; i++)); do
    code="$(edge_status "https://$DOMAIN/login" || true)"
    [[ $code == 200 ]] && break
    sleep 2
  done
  [[ $code == 200 ]] || die "https://$DOMAIN/login answered '$code' (Tailscale split DNS, ACME on public :80, Caddy logs)"
  [[ $(edge_status "https://$DOMAIN/") == 307 ]] || die "GET / must redirect to the sign-in page without a session"
  [[ $(edge_status "https://$DOMAIN/api/auth/me") == 401 ]] || die "GET /api/auth/me must answer 401 without a session"
  [[ $(edge_status "https://$DOMAIN/api/admin/sites") == 401 ]] || die "the administration must require a session"
  ok "sign-in page served; / and the API require the application sign-in"
  # ADR 0039: the core's internal contract for Finance is never reachable through the edge.
  code="$(edge_status "https://$DOMAIN/api/internal/v1/finance/principal" || true)"
  [[ $code == 000 ]] || die "/api/internal/* must be aborted by Caddy (answered '$code')"
  ok "/api/internal/* aborted by the edge"

  STEP="verify: published ports"
  log "$STEP"
  local id line bad=()
  local -A allowed=(
    ["caddy $PROD_TAILNET_IPV4:443->443/tcp"]=1 ["caddy $PROD_TAILNET_IPV4:443->443/udp"]=1
    ["caddy 0.0.0.0:80->80/tcp"]=1
    ["dns $PROD_TAILNET_IPV4:53->1053/tcp"]=1 ["dns $PROD_TAILNET_IPV4:53->1053/udp"]=1
    ["qr-edge $PROD_PUBLIC_IPV4:443->443/tcp"]=1)
  for id in $(docker ps -q --filter "label=com.docker.compose.project=$PROJECT"); do
    while IFS= read -r line; do
      [[ -z $line || -n ${allowed[$line]:-} ]] || bad+=("$line")
    done < <(docker inspect "$id" | jq -r '.[0] | .Config.Labels["com.docker.compose.service"] as $s
      | (.NetworkSettings.Ports // {}) | to_entries[] | select(.value != null) | .key as $t
      | .value[] | "\($s) \(.HostIp):\(.HostPort)->\($t)"')
  done
  ((${#bad[@]} == 0)) || die "published ports outside the rule (doc 036 §3): ${bad[*]}"
  ok "published: $PROD_TAILNET_IPV4 (443 tcp/udp, 53), public IPv4 :80 (ACME) and $PROD_PUBLIC_IPV4:443 (QR edge)"

  # From this server — NOT a proof for the internet (doc 037 §5: the owner's test from outside).
  STEP="verify (local hint only): the public address serves only the QR passport"
  local pub4=$PROD_PUBLIC_IPV4 unknown
  unknown="$(head -c 16 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=')"
  qr_status() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$QR_DOMAIN:443:$pub4" "$@"; }
  for ((i = 0; i < 90; i++)); do
    code="$(qr_status "https://$QR_DOMAIN/$unknown" || true)"
    [[ $code == 404 ]] && break
    sleep 2
  done
  [[ $code == 404 ]] || die "https://$QR_DOMAIN/<unknown token> answered '$code' (DNS A record, TLS-ALPN on public :443, qr-edge logs)"
  local path
  for path in /login / /api/health /api/public/bottles/$unknown /q/$unknown /admin /sales; do
    [[ $(qr_status "https://$QR_DOMAIN$path") == 404 ]] || die "https://$QR_DOMAIN$path must be a plain 404 (doc 037)"
  done
  # The internal application's name on the public address: no certificate, no answer.
  code=0
  curl -s -o /dev/null --max-time 5 --resolve "$DOMAIN:443:$pub4" "https://$DOMAIN/" || code=$?
  [[ $code != 0 ]] || die "https://$DOMAIN must not be served on the public IPv4 $pub4"
  # The QR certificate with another Host header: refused (strict SNI), never the application.
  [[ $(qr_status -H "Host: $DOMAIN" "https://$QR_DOMAIN/login") == 421 ]] ||
    die "a request for $DOMAIN through the QR name must be refused (421)"
  code=0
  curl -s -o /dev/null --max-time 5 --resolve "$DOMAIN:80:$pub4" "http://$DOMAIN/" || code=$?
  [[ $code == 52 ]] || die "http via the public IPv4 must be aborted without an answer (curl exit $code)"
  ok "public $pub4: only GET /<token> of $QR_DOMAIN; $DOMAIN and other paths refused (local hint; the external test is doc 037 §5)"
  verify_id_edge "$pub4"
  verify_marketing_edge "$pub4"
  verify_portal_edge "$pub4"
}

# The public ID edge (only when enabled). Its certificate may not exist yet (DNS still on the old
# server, forward not in place): that is reported, never a reason to fail the deployment.
verify_id_edge() {
  [[ -n ${ID_DOMAIN:-} && -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.id.yml ]] || return 0
  local pub4=$1 code unknown
  STEP="verify (local hint only): the public ID edge"
  # :80 for the ID host: only the challenge path reaches qr-edge (an HTTP answer); all else aborted.
  code=0
  curl -s -o /dev/null --max-time 5 --resolve "$ID_DOMAIN:80:$pub4" "http://$ID_DOMAIN/admin" || code=$?
  [[ $code == 52 ]] || die "http://$ID_DOMAIN/admin via the public IPv4 must be aborted (curl exit $code)"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 --resolve "$ID_DOMAIN:80:$pub4" \
    "http://$ID_DOMAIN/.well-known/acme-challenge/ayvo-deploy-check" || true)"
  [[ $code =~ ^[1-5][0-9][0-9]$ ]] || die "the ACME challenge path of $ID_DOMAIN does not reach the ID edge (got '$code')"
  unknown="zz-$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  id_status() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$ID_DOMAIN:443:$pub4" "$@"; }
  code="$(id_status "https://$ID_DOMAIN/$unknown" || true)"
  if [[ $code == 000 ]]; then
    warn "https://$ID_DOMAIN has no valid certificate yet (expected before the challenge forward / DNS change)"
    return 0
  fi
  [[ $code == 404 ]] || die "https://$ID_DOMAIN/<unknown slug> answered '$code'"
  local path
  for path in /admin /login /api/health /q/$unknown /employee-card/README.md "/$unknown/x"; do
    [[ $(id_status "https://$ID_DOMAIN$path") == 404 ]] || die "https://$ID_DOMAIN$path must be a plain 404"
  done
  [[ $(id_status -H "Host: $DOMAIN" "https://$ID_DOMAIN/") == 421 ]] ||
    die "a request for $DOMAIN through the ID name must be refused (421)"
  ok "public $pub4: $ID_DOMAIN serves only the card routes (valid certificate; local hint)"
}

# The marketing site on the public edge after an OS deployment (only when enabled): the edge is
# PREPARED — its :80 answers (challenge path to qr-edge, else → https) are required; HTTPS is only
# reported as a named not-ready state (certificates pending before the challenge forward / DNS
# change, or the site not deployed yet). Never a release SUCCESS — that is verify_marketing_release.
verify_marketing_edge() {
  [[ -n ${MARKETING_DOMAIN:-} && -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.marketing.yml ]] || return 0
  local pub4=$1 code host rc
  STEP="verify (local hint only): the marketing edge is prepared"
  for host in "$MARKETING_DOMAIN" "www.$MARKETING_DOMAIN"; do
    code="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 5 --resolve "$host:80:$pub4" "http://$host/cz/" || true)"
    [[ $code == "301 https://$host/cz/" ]] || die "http://$host/cz/ via the public IPv4 must redirect to https://$host/cz/ (got '$code')"
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 --resolve "$host:80:$pub4" \
      "http://$host/.well-known/acme-challenge/ayvo-deploy-check" || true)"
    [[ $code =~ ^[1-5][0-9][0-9]$ ]] || die "the ACME challenge path of $host does not reach the public edge (got '$code')"
    rc=0
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$host:443:$pub4" "https://$host/" 2>/dev/null)" || rc=$?
    if ((rc != 0)); then
      warn "marketing edge PREPARED, NOT LIVE: https://$host has no valid certificate yet (curl exit $rc)"
    elif [[ $code == 503 ]]; then
      warn "marketing edge PREPARED, NOT LIVE: https://$host answers 503 (deploy the site: --marketing)"
    fi
  done
  ok "marketing edge prepared on $pub4 (:80 challenge path and https redirect; release state above)"
}

# The released marketing site (after --marketing / --marketing-rollback, before anything is recorded
# as SUCCESS): valid HTTPS for the apex AND www (certificate verified, never -k), the site on the
# apex, www → apex for GET, only GET/HEAD on both names, the OS/API/old paths not here, no other
# host behind the names. Any transport error, 503 or other answer fails the release.
verify_marketing_release() {
  local pub4=$1 host out path method
  STEP="verify the released marketing site over valid HTTPS"
  log "$STEP"
  mk() { # mk <host> <curl args...> → "<status> <redirect>"; fails on any transport/TLS error
    curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 --resolve "$1:443:$pub4" "${@:2}"
  }
  out="$(mk "$MARKETING_DOMAIN" "https://$MARKETING_DOMAIN/")" || die "https://$MARKETING_DOMAIN: no valid HTTPS (certificate or connection)"
  [[ $out == "200 " ]] || die "https://$MARKETING_DOMAIN/ answered '$out'"
  out="$(mk "www.$MARKETING_DOMAIN" "https://www.$MARKETING_DOMAIN/cz/")" || die "https://www.$MARKETING_DOMAIN: no valid HTTPS (certificate or connection)"
  [[ $out == "301 https://$MARKETING_DOMAIN/cz/" ]] || die "https://www.$MARKETING_DOMAIN/cz/ must redirect to the apex (got '$out')"
  for host in "$MARKETING_DOMAIN" "www.$MARKETING_DOMAIN"; do
    for method in POST PUT DELETE; do
      out="$(mk "$host" -X "$method" "https://$host/")" || die "https://$host: no valid HTTPS"
      [[ $out == "405 " ]] || die "$method https://$host/ must be refused (405), got '$out'"
    done
    out="$(mk "$host" -H "Host: $DOMAIN" "https://$host/")" || die "https://$host: no valid HTTPS"
    [[ $out == "421 " ]] || die "a request for $DOMAIN through $host must be refused (421), got '$out'"
  done
  for path in /api/health /login /q/x /wp-admin/; do
    out="$(mk "$MARKETING_DOMAIN" "https://$MARKETING_DOMAIN$path")" || die "https://$MARKETING_DOMAIN: no valid HTTPS"
    [[ $out == "404 " ]] || die "https://$MARKETING_DOMAIN$path must be a plain 404 (got '$out')"
  done
  ok "https://$MARKETING_DOMAIN and www: valid certificates, the site, the redirect and the refusals"
}

record_release() {
  mkdir -p "$PROD_DIR/state"
  [[ -n $PREVIOUS ]] && printf '%s\n' "$PREVIOUS" >"$PROD_DIR/state/previous-release"
  printf '%s %s\n' "$RELEASE" "$(date -u +%FT%TZ)" >>"$PROD_DIR/state/releases.log"
  printf '%s\n' "$RELEASE" >"$PROD_DIR/state/current-release"
}

# Only this project's images and release exports, only of releases other than the newest
# $KEEP_RELEASES distinct OS ones, the previous one and — on its own history (PROD78-R2) — the
# running and the previous verified Finance release; never an image a container uses (by name or
# by image ID: Finance runs an ID).
remove_old_images() {
  STEP="remove old release images"
  local keep in_use in_use_ids tag image dir
  keep="$( (
    cut -c1-12 "$PROD_DIR/state/releases.log" | tac | awk '!seen[$0]++' | head -n "$KEEP_RELEASES"
    [[ -z $PREVIOUS ]] || printf '%s\n' "${PREVIOUS:0:12}"
    if [[ -f $PROD_DIR/state/finance.log ]]; then
      awk '{ print $1 }' "$PROD_DIR/state/finance.log" | tac | awk '!seen[$0]++' | head -n "$KEEP_FINANCE_RELEASES"
    fi
    current_finance
  ) | sort -u)"
  in_use="$(docker ps -a --format '{{.Image}}')" || die "cannot list the containers"
  local container
  in_use_ids="$(for container in $(docker ps -aq); do docker inspect --format '{{.Image}}' "$container"; done)" ||
    die "cannot read the containers' images"
  for image in $(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E "^$IMAGE_PREFIX/(api|api-migrate|web):[0-9a-f]{12}$"); do
    tag=${image##*:}
    grep -qx "$tag" <<<"$keep" && continue
    grep -qx "$image" <<<"$in_use" && continue
    grep -qx "$(docker image inspect --format '{{.Id}}' "$image")" <<<"$in_use_ids" && continue
    docker image rm "$image" >/dev/null && ok "removed old image $image"
  done
  for dir in "$PROD_DIR"/releases/*; do
    [[ -d $dir && ${dir##*/} =~ ^[0-9a-f]{12}$ ]] || continue
    grep -qx "${dir##*/}" <<<"$keep" && continue
    rm -rf "$dir" && ok "removed old release export ${dir##*/}"
  done
}

# --- the Finance unit (ADR 0039) ---------------------------------------------------------------

# The running API must hold exactly the configured service token's SHA-256 (compared, never shown):
# otherwise it refuses every contract call and Finance could not answer anything.
check_core_holds_finance_contract() {
  STEP="check that the running OS holds the Finance contract"
  local want have
  want="$(env_value "$SECRETS/prod.env" FINANCE_SERVICE_TOKEN_SHA256)"
  have="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$PROJECT-api-1" 2>/dev/null |
    sed -n 's/^FINANCE_SERVICE_TOKEN_SHA256=//p')"
  [[ -n $have && $have == "$want" ]] ||
    die "the running API does not hold the Finance token's SHA-256: deploy the OS release again after adding the Finance keys"
  ok "the running API holds the Finance contract"
}

# The OS and Finance are two steps (--finance needs the OS on its release): name the open window.
os_ahead_note() {
  local next="--finance --release $RELEASE"
  [[ $MODE == rollback ]] && next="--finance-rollback $ROLLBACK"
  [[ -z $FINANCE_RELEASE || $FINANCE_RELEASE == "$AYVO_RELEASE" ]] ||
    warn "Finance still runs $FINANCE_RELEASE, part of it stays closed until: scripts/deploy-prod.sh $next (doc 040 §12a)"
}

# PROD78-R1: before any change, the API must run exactly the image this release was built as;
# Finance and its migrations then run those image IDs (never a tag that may have moved since).
pin_finance_images() {
  STEP="pin the Finance images to the image IDs of the running OS release"
  local file running built migrate
  file="$PROD_DIR/state/images/$AYVO_RELEASE"
  [[ -f $file ]] || die "no image IDs are recorded for $AYVO_RELEASE: deploy the OS release again with this script"
  built="$(awk '$1 == "api" { print $2 }' "$file")"
  migrate="$(awk '$1 == "api-migrate" { print $2 }' "$file")"
  running="$(docker inspect --format '{{.Image}}' "$PROJECT-api-1" 2>/dev/null || true)"
  [[ $built =~ ^sha256:[0-9a-f]{64}$ && $migrate =~ ^sha256:[0-9a-f]{64}$ ]] ||
    die "the recorded image IDs of $AYVO_RELEASE are not image IDs"
  [[ $running == "$built" ]] ||
    die "the API does not run the image $AYVO_RELEASE was built as (running ${running:-nothing}, built $built): deploy the OS release again"
  docker image inspect "$built" >/dev/null 2>&1 || die "image $built is gone"
  docker image inspect "$migrate" >/dev/null 2>&1 ||
    die "the migration image $migrate of $AYVO_RELEASE is gone: deploy the OS release again"
  FINANCE_IMAGE=$built
  FINANCE_MIGRATE_IMAGE=$migrate
  ok "Finance pinned to the API's own image $built (migrations $migrate)"
}

migrate_finance() {
  STEP="Finance roles, schema and migrations (schema finance by its owner)"
  log "$STEP"
  MIGRATED=true
  compose --profile finance-tools run --rm finance-migrate || die "the Finance setup or migration failed"
  ok "roles ready; schema finance migrated by its owner"
}

start_finance() {
  STEP="start the Finance unit ($FINANCE_RELEASE) — only the finance container"
  log "$STEP"
  compose --profile finance up -d --no-build --no-deps finance || die "finance did not start"
  wait_healthy finance || die "finance did not become healthy (docker compose -p $PROJECT logs --tail 200 finance)"
  local running
  running="$(docker inspect --format '{{.Image}}' "$PROJECT-finance-1" 2>/dev/null || true)"
  [[ $running == "$FINANCE_IMAGE" ]] ||
    die "the finance container runs ${running:-nothing}, not the pinned image $FINANCE_IMAGE"
  ok "finance running and healthy (image $FINANCE_IMAGE)"
}

verify_finance() {
  STEP="verify: the Finance unit"
  log "$STEP"
  compose exec -T finance node -e \
    "fetch('http://127.0.0.1:4010/api/admin/finance/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" ||
    die "finance is not ready (database or the core contract)"
  [[ $(edge_status "https://$DOMAIN/api/admin/finance/documents") == 401 ]] ||
    die "/api/admin/finance/* must reach Finance and refuse without a session (401)"
  local code
  code="$(edge_status "https://$DOMAIN/api/internal/v1/finance/principal" || true)"
  [[ $code == 000 ]] || die "/api/internal/* must be aborted by Caddy (answered '$code')"
  ok "finance ready (database + core contract); /api/admin/finance/* 401 without a session; /api/internal/* aborted"
  verify_rb_premium
}

# The Finance container has exactly the configured bank connection: with RB_PREMIUM_ACCOUNTS the
# production connection and its three files readable by the Finance process through a read-only
# mount; without it no bank connection at all. Nothing is printed, no request goes to the bank.
verify_rb_premium() {
  local want=none
  if [[ -n ${RB_PREMIUM_ACCOUNTS:-} ]]; then
    [[ -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.rb-premium.yml ]] ||
      die "RB_PREMIUM_ACCOUNTS is set but release $AYVO_RELEASE has no compose.rb-premium.yml"
    want=production
  fi
  compose exec -T -e WANT="$want" finance node -e "$RB_PREMIUM_VERIFY_JS" ||
    die "the Finance container's bank connection is not as configured ($want): exit $?"
  if [[ $want == production ]]; then
    ok "bank connection: production, files readable by Finance through a read-only mount (no request sent)"
  else
    ok "no bank connection configured (RB_PREMIUM_ACCOUNTS not set)"
  fi
}

record_finance() {
  mkdir -p "$PROD_DIR/state"
  # <release12> <api image ID> <migration image ID> <time> — current_finance() and the retention
  # of remove_old_images() read it.
  printf '%s %s %s %s\n' "$FINANCE_RELEASE" "$FINANCE_IMAGE" "$FINANCE_MIGRATE_IMAGE" "$(date -u +%FT%TZ)" \
    >>"$PROD_DIR/state/finance.log"
}

backup_status() {
  if [[ -d /usr/local/lib/ayvo-backup ]]; then
    PYTHONPATH=/usr/local/lib/ayvo-backup PYTHONDONTWRITEBYTECODE=1 python3 -m ayvo_backup status ||
      warn "the scheduled backups are not fresh (doc 035 §5)"
  else
    warn "the backup tool is not installed yet (doc 035 §6)"
  fi
}

# --- main ---------------------------------------------------------------------------------------

while (($#)); do
  case $1 in
    --check) MODE=check ;;
    --release)
      RELEASE=${2:-}
      shift
      ;;
    --rollback)
      MODE=rollback
      ROLLBACK=${2:-}
      shift
      ;;
    --bootstrap-admin) MODE=bootstrap ;;
    --marketing) MODE=marketing ;;
    --portal) MODE=portal ;;
    --portal-rollback)
      MODE=portal-rollback
      PORTAL_ROLLBACK=${2:-}
      shift
      ;;
    --portal-stop) MODE=portal-stop ;;
    --enquiry) MODE=enquiry ;;
    --enquiry-rollback)
      MODE=enquiry-rollback
      ENQUIRY_ROLLBACK=${2:-}
      shift
      ;;
    --enquiry-stop) MODE=enquiry-stop ;;
    --enquiry-status) MODE=enquiry-status ;;
    --expect-digest)
      EXPECT_DIGEST=${2:-}
      shift
      ;;
    --expect-image)
      EXPECT_IMAGE=${2:-}
      shift
      ;;
    --expect-archive)
      EXPECT_ARCHIVE=${2:-}
      shift
      ;;
    --image-archive)
      IMAGE_ARCHIVE=${2:-}
      shift
      ;;
    --marketing-rollback)
      MODE=marketing-rollback
      MARKETING_ROLLBACK=${2:-}
      shift
      ;;
    --finance) MODE=finance ;;
    --finance-rollback)
      MODE=finance-rollback
      FINANCE_ROLLBACK=${2:-}
      shift
      ;;
    --activate-bootstrap) MODE=activate ;;
    --resend) RESEND=--resend ;;
    --email)
      ADMIN_EMAIL=${2:-}
      shift
      ;;
    --name)
      ADMIN_NAME=${2:-}
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) die "unknown argument: $1 (see --help)" ;;
  esac
  shift
done

STEP="validate prerequisites"
# The right host before the first write of any kind (no directory, no log on another host).
require_commands
not_dev_server
not_dev_preview
check_runner
if [[ $MODE == deploy || $MODE == rollback || $MODE == marketing || $MODE == marketing-rollback ||
  $MODE == finance || $MODE == finance-rollback || $MODE == portal || $MODE == portal-rollback ||
  $MODE == portal-stop || $MODE == enquiry || $MODE == enquiry-rollback || $MODE == enquiry-stop ]]; then
  mkdir -p "$PROD_DIR"
  exec > >(tee -a "$PROD_DIR/deploy.log") 2>&1
fi
tailnet_address
public_address
check_host_guard
check_env_files
qr_domain
id_domain
marketing_domain
portal_domain
mkdir -p "$PROD_DIR"
exec 9>"$PROD_DIR/.deploy.lock"
flock -n 9 || die "another production deployment is running"
PREVIOUS="$(current_release || true)"
# An OS deployment keeps whatever marketing image runs (it never builds, starts or stops it).
MARKETING_RELEASE="$(current_marketing || true)"
# Likewise the portal unit: an OS deployment keeps whatever portal-web image runs (never starts it).
PORTAL_RELEASE="$(current_portal || true)"
# Likewise the enquiry intake (profile "enquiry"): only --enquiry* starts, replaces or stops it.
ENQUIRY_RELEASE="$(current_enquiry || true)"
# Likewise for the Finance unit: an OS deployment keeps whatever Finance image runs.
FINANCE_RELEASE="$(current_finance || true)"

case $MODE in
  check)
    [[ -n $RELEASE ]] || die "--check needs --release <commit>"
    check_release
    check_resources
    export_release
    ok "native authentication: no external identity-provider discovery"
    check_qr_dns
    id_dns_info
    AYVO_RELEASE=${RELEASE:0:12}
    preflight_images
    validate_compose
    backup_status
    first_write_report
    ok "ready to deploy $RELEASE (running now: ${PREVIOUS:-nothing}; images: $IMAGES_ACTION)"
    ;;
  deploy)
    [[ -n $RELEASE ]] || die "--release <commit> is required (see --help)"
    log "AYVO OS production deployment of $RELEASE at $(date -u +%FT%TZ) (running: ${PREVIOUS:-nothing})"
    check_release
    check_resources
    export_release
    ok "native authentication: no external identity-provider discovery"
    check_qr_dns
    id_dns_info
    AYVO_RELEASE=${RELEASE:0:12}
    preflight_images
    validate_compose
    backup_status
    build_images
    STEP="start postgres and redis"
    compose up -d --no-build postgres redis || die "postgres/redis did not start"
    wait_healthy postgres || die "postgres did not become healthy"
    wait_healthy redis || die "redis did not become healthy"
    backup_before_migration
    migrate
    hold_unverified_portal
    start_services
    verify
    record_release
    remove_old_images
    ok "production runs $RELEASE"
    os_ahead_note
    [[ -z $PORTAL_FAILED ]] || die "$PORTAL_FAILED (the OS release itself is verified and recorded)"
    echo "Next: the external negative test (doc 036 §5) after the first installation and every edge change."
    ;;
  rollback)
    [[ $ROLLBACK =~ ^[0-9a-f]{12}$ ]] || die "--rollback needs the 12-character release of an earlier deployment"
    [[ -f $(release_dir "$ROLLBACK")/.ayvo-release ]] || die "release $ROLLBACK was never exported here"
    preflight_rollback_images
    log "rollback to $ROLLBACK at $(date -u +%FT%TZ) (running: ${PREVIOUS:-nothing}). No migration runs."
    warn "the database keeps its current schema: this is safe only if $ROLLBACK works with it (doc 036 §7)"
    RELEASE=$(<"$(release_dir "$ROLLBACK")/.ayvo-release")
    AYVO_RELEASE=$ROLLBACK
    validate_compose
    rollback_first_write_guard
    hold_unverified_portal
    start_services
    GUARD_PAUSED="" # the rollback's api/web run, verified: the pause is over
    verify
    record_release
    ok "production runs $RELEASE again"
    os_ahead_note
    [[ -z $PORTAL_FAILED ]] || die "$PORTAL_FAILED (the OS release itself is verified and recorded)"
    ;;
  marketing)
    [[ $EXPECT_IMAGE =~ ^sha256:[0-9a-f]{64}$ ]] ||
      die "--marketing needs --expect-image sha256:<id> (the image accepted on DEV)"
    [[ $EXPECT_DIGEST =~ ^[0-9a-f]{64}$ ]] ||
      die "--marketing needs --expect-digest <sha256> (the content digest accepted on DEV)"
    [[ -n $IMAGE_ARCHIVE ]] || die "--marketing needs --image-archive <file> (from deploy-marketing-dev.sh)"
    [[ -n ${MARKETING_DOMAIN:-} ]] || die "MARKETING_DOMAIN is not set in prod.env"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy the OS release first"
    AYVO_RELEASE=$PREVIOUS
    [[ -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.marketing.yml ]] ||
      die "the running OS release $AYVO_RELEASE has no compose.marketing.yml: deploy an OS release with it first"
    # The running image's ID before anything is loaded or tagged (the restore point).
    MARKETING_PREVIOUS_IMAGE="$(docker inspect --format '{{.Image}}' "$PROJECT-marketing-1" 2>/dev/null || true)"
    MARKETING_PREVIOUS=$MARKETING_RELEASE
    log "marketing image $EXPECT_IMAGE at $(date -u +%FT%TZ) (OS stays $AYVO_RELEASE; marketing now: ${MARKETING_PREVIOUS:-nothing})"
    load_marketing_image "$IMAGE_ARCHIVE" "$EXPECT_IMAGE"
    # Only merged (approved) source: the image's revision must be on origin/main.
    RELEASE=$MARKETING_IMAGE_REVISION
    check_release
    validate_compose
    start_marketing "$EXPECT_IMAGE" "$EXPECT_DIGEST"
    if ! (verify_marketing_release "$PROD_PUBLIC_IPV4"); then
      record_marketing UNVERIFIED "$EXPECT_IMAGE" "$EXPECT_DIGEST"
      die "marketing $MARKETING_RELEASE runs but is NOT verified over HTTPS: recorded UNVERIFIED, not released"
    fi
    record_marketing SUCCESS "$EXPECT_IMAGE" "$EXPECT_DIGEST"
    ok "the marketing site runs $MARKETING_RELEASE ($EXPECT_IMAGE); the OS was not restarted"
    ;;
  marketing-rollback)
    [[ $MARKETING_ROLLBACK =~ ^[0-9a-f]{12}-[0-9a-f]{12}$ ]] || die "--marketing-rollback needs the release <revision12>-<image12> of an earlier marketing deployment"
    [[ -n $PREVIOUS ]] || die "production is not running"
    AYVO_RELEASE=$PREVIOUS
    read -r image digest <<<"$(recorded_marketing "$MARKETING_ROLLBACK")" || true
    [[ -n ${image:-} && -n ${digest:-} ]] || die "no successful release $MARKETING_ROLLBACK is recorded"
    [[ $(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/marketing:$MARKETING_ROLLBACK" 2>/dev/null) == "$image" ]] ||
      die "image $IMAGE_PREFIX/marketing:$MARKETING_ROLLBACK is gone or is not the recorded $image"
    MARKETING_PREVIOUS_IMAGE="$(docker inspect --format '{{.Image}}' "$PROJECT-marketing-1" 2>/dev/null || true)"
    MARKETING_PREVIOUS=$MARKETING_RELEASE
    MARKETING_RELEASE=$MARKETING_ROLLBACK
    log "marketing rollback to $MARKETING_ROLLBACK (OS stays $AYVO_RELEASE)"
    validate_compose
    start_marketing "$image" "$digest"
    if ! (verify_marketing_release "$PROD_PUBLIC_IPV4"); then
      record_marketing UNVERIFIED "$image" "$digest"
      die "marketing $MARKETING_ROLLBACK runs but is NOT verified over HTTPS: recorded UNVERIFIED"
    fi
    record_marketing SUCCESS "$image" "$digest"
    ok "the marketing site runs $MARKETING_ROLLBACK again"
    ;;
  portal | portal-rollback)
    [[ $PORTAL_ENABLED == true ]] || die "the portal keys are not set in prod.env (doc 064)"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy the OS release first"
    AYVO_RELEASE=$PREVIOUS
    [[ -f $(release_dir "$AYVO_RELEASE")/deploy/prod/compose.portal.yml ]] ||
      die "the running OS release $AYVO_RELEASE has no compose.portal.yml: deploy an OS release with it first"
    [[ -n $(docker ps -q --filter "name=^$PROJECT-finance-1\$") ]] ||
      die "the Finance unit is not running: deploy it (--finance) with the portal keys first"
    # The running image's ID before anything is loaded or tagged (the restore point).
    PORTAL_PREVIOUS_IMAGE="$(docker inspect --format '{{.Image}}' "$PROJECT-portal-web-1" 2>/dev/null || true)"
    if portal_verified_public "$PORTAL_PREVIOUS_IMAGE"; then PORTAL_PREVIOUS_PUBLIC=true; fi
    if [[ $MODE == portal ]]; then
      [[ $EXPECT_IMAGE =~ ^sha256:[0-9a-f]{64}$ ]] ||
        die "--portal needs --expect-image sha256:<id> (the portal-web image accepted on DEV)"
      [[ -n $IMAGE_ARCHIVE ]] || die "--portal needs --image-archive <file> (the image accepted on DEV)"
      [[ $EXPECT_ARCHIVE =~ ^sha256:[0-9a-f]{64}$ ]] ||
        die "--portal needs --expect-archive sha256:<SHA-256 of the archive> (the approved archive)"
      log "portal-web image $EXPECT_IMAGE at $(date -u +%FT%TZ) (OS stays $AYVO_RELEASE; portal now: ${PORTAL_RELEASE:-nothing})"
      load_portal_image "$IMAGE_ARCHIVE" "$EXPECT_IMAGE" "$EXPECT_ARCHIVE"
      # Only merged (approved) source: the image's revision must be on origin/main.
      RELEASE=$PORTAL_IMAGE_REVISION
      check_release
      image=$EXPECT_IMAGE
    else
      [[ $PORTAL_ROLLBACK =~ ^[0-9a-f]{12}-[0-9a-f]{12}$ ]] ||
        die "--portal-rollback needs the release <revision12>-<image12> of an earlier portal deployment"
      image="$(recorded_portal "$PORTAL_ROLLBACK")"
      [[ -n $image ]] || die "no successful portal release $PORTAL_ROLLBACK is recorded"
      [[ $(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/portal-web:$PORTAL_ROLLBACK" 2>/dev/null) == "$image" ]] ||
        die "image $IMAGE_PREFIX/portal-web:$PORTAL_ROLLBACK is gone or is not the recorded $image"
      PORTAL_RELEASE=$PORTAL_ROLLBACK
      log "portal rollback to $PORTAL_ROLLBACK (OS stays $AYVO_RELEASE)"
    fi
    validate_compose
    start_portal "$image"
    if ! (verify_portal_private) || ! (verify_portal_release "$PROD_PUBLIC_IPV4"); then
      record_portal UNVERIFIED "$image"
      [[ $PORTAL_PUBLIC == on ]] ||
        die "portal-web $PORTAL_RELEASE runs privately but is NOT verified: recorded UNVERIFIED (no public site)"
      # Review 5858165597 P1: never left open — back to the verified public image or closed.
      close_portal_route "$PROD_PUBLIC_IPV4" "$image"
      die "portal-web $PORTAL_RELEASE failed the public check: $PORTAL_OUTCOME"
    fi
    record_portal SUCCESS "$image"
    ok "the hotel portal runs $PORTAL_RELEASE ($image; public: ${PORTAL_PUBLIC:-off}); the OS was not restarted"
    ;;
  portal-stop)
    [[ -n $PREVIOUS ]] || die "production is not running"
    AYVO_RELEASE=$PREVIOUS
    STEP="stop and remove only portal-web"
    log "$STEP"
    if [[ -n $(docker ps -aq --filter "name=^$PROJECT-portal-web-1\$") ]]; then
      docker stop "$PROJECT-portal-web-1" >/dev/null || die "portal-web could not be stopped"
      docker rm "$PROJECT-portal-web-1" >/dev/null || die "portal-web could not be removed"
    fi
    PORTAL_RELEASE=${PORTAL_RELEASE:-none}
    record_portal STOPPED none
    ok "portal-web stopped; the OS, Finance and the edges were not touched (complete disable: doc 064 §3)"
    ;;
  enquiry | enquiry-rollback)
    [[ -n ${MARKETING_DOMAIN:-} ]] || die "MARKETING_DOMAIN is not set in prod.env: the intake serves the marketing site"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy the OS release first"
    AYVO_RELEASE=$PREVIOUS
    grep -q '^  enquiry:$' "$(release_dir "$AYVO_RELEASE")/deploy/prod/compose.marketing.yml" 2>/dev/null ||
      die "the running OS release $AYVO_RELEASE has no enquiry service: deploy an OS release with it first (its edge routes /enquiry)"
    enquiry_sender
    # The running image's ID before anything is loaded or tagged (the restore point).
    ENQUIRY_PREVIOUS_IMAGE="$(docker inspect --format '{{.Image}}' "$PROJECT-enquiry-1" 2>/dev/null || true)"
    if [[ $MODE == enquiry ]]; then
      [[ $EXPECT_IMAGE =~ ^sha256:[0-9a-f]{64}$ ]] ||
        die "--enquiry needs --expect-image sha256:<id> (the enquiry image accepted on DEV)"
      [[ -n $IMAGE_ARCHIVE ]] || die "--enquiry needs --image-archive <file> (from deploy-enquiry-dev.sh)"
      [[ $EXPECT_ARCHIVE =~ ^sha256:[0-9a-f]{64}$ ]] ||
        die "--enquiry needs --expect-archive sha256:<SHA-256 of the archive> (the approved archive)"
      log "enquiry image $EXPECT_IMAGE at $(date -u +%FT%TZ) (OS stays $AYVO_RELEASE; enquiry now: ${ENQUIRY_RELEASE:-nothing})"
      load_enquiry_image "$IMAGE_ARCHIVE" "$EXPECT_IMAGE" "$EXPECT_ARCHIVE"
      # Only merged (approved) source: the image's revision must be on origin/main.
      RELEASE=$ENQUIRY_IMAGE_REVISION
      check_release
      image=$EXPECT_IMAGE
    else
      [[ $ENQUIRY_ROLLBACK =~ ^[0-9a-f]{12}-[0-9a-f]{12}$ ]] ||
        die "--enquiry-rollback needs the release <revision12>-<image12> of an earlier enquiry deployment"
      image="$(recorded_enquiry "$ENQUIRY_ROLLBACK")"
      [[ -n $image ]] || die "no successful enquiry release $ENQUIRY_ROLLBACK is recorded"
      [[ $(docker image inspect --format '{{.Id}}' "$IMAGE_PREFIX/enquiry:$ENQUIRY_ROLLBACK" 2>/dev/null) == "$image" ]] ||
        die "image $IMAGE_PREFIX/enquiry:$ENQUIRY_ROLLBACK is gone or is not the recorded $image"
      ENQUIRY_RELEASE=$ENQUIRY_ROLLBACK
      log "enquiry rollback to $ENQUIRY_ROLLBACK (OS stays $AYVO_RELEASE)"
    fi
    validate_compose
    start_enquiry "$image"
    if ! (verify_enquiry_release "$PROD_PUBLIC_IPV4"); then
      record_enquiry UNVERIFIED "$image"
      stop_enquiry
      die "enquiry $ENQUIRY_RELEASE failed the HTTPS check: recorded UNVERIFIED and stopped (the form offers e-mail)"
    fi
    record_enquiry SUCCESS "$image"
    ok "the enquiry intake runs $ENQUIRY_RELEASE ($image); sender and recipient from the configuration; no e-mail was sent"
    echo "Monitoring (once): sudo bash deploy/prod/host/enquiry-check/install.sh — failures in systemctl --failed"
    ;;
  enquiry-stop)
    [[ -n $PREVIOUS ]] || die "production is not running"
    AYVO_RELEASE=$PREVIOUS
    STEP="stop and remove only the enquiry intake"
    log "$STEP"
    stop_enquiry
    ENQUIRY_RELEASE=${ENQUIRY_RELEASE:-none}
    record_enquiry STOPPED none
    ok "enquiry stopped; its spool volume stays (waiting enquiries are delivered when it runs again); the form offers e-mail"
    ;;
  enquiry-status)
    STEP="report the enquiry intake"
    if [[ -z $(docker ps -q --filter "name=^$PROJECT-enquiry-1\$") ]]; then
      warn "the enquiry intake is not running (the form offers e-mail)"
    else
      printf 'release %s, health %s\n' "${ENQUIRY_RELEASE:-unknown}" "$(enquiry_health || echo unreachable)"
    fi
    [[ -f $PROD_DIR/state/enquiry.log ]] && tail -n 5 "$PROD_DIR/state/enquiry.log"
    ;;
  finance)
    [[ -n $RELEASE ]] || die "--finance needs --release <commit> (the commit the OS runs)"
    $FINANCE_ENABLED || die "the Finance keys are not set in prod.env (see doc 036 §10)"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy the OS release first"
    check_release
    [[ ${RELEASE:0:12} == "$PREVIOUS" ]] ||
      die "Finance is installed only from the release the OS runs ($PREVIOUS): deploy the OS release $RELEASE first"
    AYVO_RELEASE=$PREVIOUS
    pin_finance_images
    FINANCE_PREVIOUS=$FINANCE_RELEASE
    FINANCE_RELEASE=$AYVO_RELEASE
    log "Finance unit $RELEASE at $(date -u +%FT%TZ) (OS stays $AYVO_RELEASE; Finance now: ${FINANCE_PREVIOUS:-not installed})"
    validate_compose
    check_core_holds_finance_contract
    backup_status
    backup_before_migration finance "finance-$AYVO_RELEASE"
    migrate_finance
    start_finance
    verify_finance
    record_finance
    ok "the Finance unit runs $FINANCE_RELEASE; the OS was not restarted"
    [[ -z $FINANCE_PREVIOUS ]] || echo "Back: scripts/deploy-prod.sh --finance-rollback $FINANCE_PREVIOUS (no migration)"
    ;;
  finance-rollback)
    [[ $FINANCE_ROLLBACK =~ ^[0-9a-f]{12}$ ]] || die "--finance-rollback needs the 12-character release of an earlier Finance deployment"
    $FINANCE_ENABLED || die "the Finance keys are not set in prod.env"
    [[ -n $PREVIOUS ]] || die "production is not running"
    read -r FINANCE_IMAGE FINANCE_MIGRATE_IMAGE <<<"$(awk -v r="$FINANCE_ROLLBACK" '$1 == r { i = $2; m = $3 } END { if (i) print i, m }' "$PROD_DIR/state/finance.log" 2>/dev/null)" || true
    [[ ${FINANCE_IMAGE:-} =~ ^sha256:[0-9a-f]{64}$ ]] || die "no Finance deployment of $FINANCE_ROLLBACK is recorded"
    docker image inspect "$FINANCE_IMAGE" >/dev/null 2>&1 ||
      die "the recorded image $FINANCE_IMAGE of Finance $FINANCE_ROLLBACK is gone"
    AYVO_RELEASE=$PREVIOUS
    FINANCE_RELEASE=$FINANCE_ROLLBACK
    log "Finance rollback to $FINANCE_ROLLBACK (OS stays $AYVO_RELEASE). No migration runs."
    warn "schema finance keeps its current state: this is safe only if $FINANCE_ROLLBACK works with it"
    validate_compose
    check_core_holds_finance_contract
    start_finance
    verify_finance
    record_finance
    ok "the Finance unit runs $FINANCE_ROLLBACK again"
    [[ $FINANCE_ROLLBACK == "$AYVO_RELEASE" ]] ||
      warn "the OS runs $AYVO_RELEASE, newer web than Finance: part of Finance stays closed; on a return the OS goes first (doc 040 §12a)"
    ;;
  bootstrap)
    STEP="bootstrap the first administrator"
    [[ -n $ADMIN_EMAIL && -n $ADMIN_NAME ]] || die "--bootstrap-admin needs --email and --name"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy a release first"
    AYVO_RELEASE=$PREVIOUS
    log "$STEP: $ADMIN_EMAIL (one time only; then --activate-bootstrap sends the activation link)"
    compose run --rm --no-deps api node dist/identity/bootstrap-admin.js --email "$ADMIN_EMAIL" --name "$ADMIN_NAME" ||
      die "the bootstrap was refused (see the message above)"
    ok "first administrator created; further users only by invitation"
    ;;
  activate)
    STEP="send the native activation link to the bootstrap administrator"
    [[ -n $ADMIN_EMAIL ]] || die "--activate-bootstrap needs --email"
    [[ -n $PREVIOUS ]] || die "production is not running: deploy a release first"
    AYVO_RELEASE=$PREVIOUS
    log "$STEP: $ADMIN_EMAIL (no link, password or MFA secret is printed)"
    # Exit 1 = refused or still queued; 2 = the link was opened or its delivery is exhausted
    # (then --resend). The command's own message says which; nothing secret is printed.
    compose run --rm --no-deps api node dist/identity/native-invite-bootstrap.js --email "$ADMIN_EMAIL" ${RESEND:+"$RESEND"} ||
      die "no new activation e-mail was accepted (see the message above)"
    ok "see the message above; delivery to the mailbox is confirmed by the person"
    ;;
esac
