#!/usr/bin/env bash
# AYVO OS — deploy the website enquiry intake's DEV preview (ADR 0054), on its own.
#
# DEV ONLY. Manual; only when the owner asks. Changes nothing but the `enquiry` container:
#   scripts/deploy-enquiry-dev.sh                 build the image from this clean checkout (pinned base,
#                                                 source revision label), start ONLY the enquiry
#                                                 container (the previous one restored if the new one
#                                                 fails), verify it through https://<DEV_DOMAIN>:8443,
#                                                 save the TESTED image as an archive and print
#                                                 what PROD loads (scripts/deploy-prod.sh --enquiry)
#   scripts/deploy-enquiry-dev.sh --check         validate the env file and Compose; change nothing
#   scripts/deploy-enquiry-dev.sh --rollback TAG  start a previously built enquiry image again
#   scripts/deploy-enquiry-dev.sh --help
#
# Prerequisite: the edge runs this commit's Caddyfile (scripts/deploy-dev.sh --edge) — it routes
# POST /enquiry and GET /enquiry/token to this container. The spool volume (enquiries waiting for
# delivery) is never removed. Never runs `down`, `volume rm` or a prune. The verification never posts
# an enquiry: it sends no e-mail.

set -Eeuo pipefail
umask 077

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly REPO_ROOT
readonly DEPLOY_DIR="$REPO_ROOT/deploy/dev"
readonly COMPOSE_FILE="$DEPLOY_DIR/compose.yml"
readonly ENV_FILE="${AYVO_DEV_ENV_FILE:-/opt/ayvo/secrets/dev-preview.env}"
readonly STATE_DIR="${AYVO_DEV_STATE_DIR:-/opt/ayvo/logs}"
readonly DEPLOY_LOG="$STATE_DIR/deployments-dev-enquiry.log"
readonly IMAGE="ayvo-dev-preview/enquiry"
readonly PROJECT="ayvo-dev-preview"
readonly ARTIFACT_DIR="${AYVO_ENQUIRY_ARTIFACT_DIR:-/opt/ayvo/artifacts/enquiry}"

MODE=deploy
TAG=""
STEP="startup"

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m ok\033[0m %s\n' "$*"; }
die() {
  printf '\033[1;31mERROR\033[0m %s\n' "$*" >&2
  exit 1
}
usage() { awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"; }

compose() {
  docker compose --project-directory "$DEPLOY_DIR" -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

on_exit() {
  local code=$?
  [[ $code -eq 0 || $MODE == check ]] && return
  printf '\n\033[1;31m=== ENQUIRY DEPLOYMENT FAILED (exit %s) during: %s ===\033[0m\n' "$code" "$STEP" >&2
  [[ -n $TAG ]] && printf '%s FAILED tag=%s step=%s\n' "$(date -u +%FT%TZ)" "$TAG" "${STEP// /_}" >>"$DEPLOY_LOG"
  printf 'Only the enquiry container was being changed. Earlier releases: grep SUCCESS %s; %s --rollback TAG\n' \
    "$DEPLOY_LOG" "$0" >&2
}
trap on_exit EXIT
trap 'STEP="$STEP (line $LINENO: $BASH_COMMAND)"' ERR

env_value() {
  grep -E "^$1=" "$ENV_FILE" | tail -n1 | sed -E "s/^$1=//; s/^\"(.*)\"\$/\\1/; s/^'(.*)'\$/\\1/"
}

# Replace only the enquiry container; a failed start restores the previous tag. Waiting enquiries
# stay in the spool volume and are delivered by whichever container runs.
start_enquiry() {
  local tag=$1 image=$2 previous=$3
  export ENQUIRY_IMAGE_TAG="$tag"
  if compose --profile marketing up --detach --wait --wait-timeout 60 --no-build --no-deps enquiry &&
    [[ $(docker inspect --format '{{.Image}}' "$PROJECT-enquiry-1" 2>/dev/null) == "$image" ]]; then
    ok "enquiry $tag running: image $image"
    return 0
  fi
  if [[ -n $previous && $previous != "$tag" ]]; then
    export ENQUIRY_IMAGE_TAG="$previous"
    compose --profile marketing up --detach --wait --wait-timeout 60 --no-build --no-deps enquiry &&
      die "the new enquiry container failed; the previous $previous runs again"
    die "the new enquiry container failed AND $previous did not come back: enquiries cannot be received"
  fi
  die "the new enquiry container failed (nothing to restore): enquiries cannot be received"
}

verify() {
  STEP="verify: through the edge (tailnet)"
  local domain base via code body
  domain="$(env_value DEV_DOMAIN)"
  base="https://$domain:8443"
  via=(--max-time 10 --resolve "$domain:8443:$DEV_TAILNET_IPV4")
  body="$(curl -sS "${via[@]}" -w '\n%{http_code} %header{cache-control}' "$base/enquiry/token")"
  [[ ${body##*$'\n'} == "200 no-store" ]] || die "GET $base/enquiry/token answered '${body##*$'\n'}'"
  [[ ${body%$'\n'*} =~ ^\{\"token\":\"[0-9]{13}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\"\}$ ]] || die "the token answer has an unexpected form"
  # Refusals only — nothing is stored and no e-mail is sent by the verification.
  code="$(curl -sS "${via[@]}" -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://evil.example' \
    -H 'Accept: application/json' -H 'Content-Type: application/json' --data '{}' "$base/enquiry")"
  [[ $code == 403 ]] || die "a cross-origin POST /enquiry must be refused with 403 (got $code)"
  code="$(curl -sS "${via[@]}" -o /dev/null -w '%{http_code}' -X POST -H "Origin: $base" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' --data '{"lang":"en"}' "$base/enquiry")"
  [[ $code == 400 ]] || die "an incomplete POST /enquiry must be refused with 400 (got $code)"
  code="$(curl -sS "${via[@]}" -o /dev/null -w '%{http_code}' -X POST "$base/enquiry/token")"
  [[ $code == 405 ]] || die "POST /enquiry/token must be refused (got $code)"
  # /healthz on the edge is the static site's own; the intake's state (its queue) never shows there.
  body="$(curl -sS "${via[@]}" "$base/healthz")"
  [[ $body != *pending* ]] || die "the enquiry intake's /healthz must not be reachable through the edge"
  ok "$base/enquiry answers through the edge (token, refusals; health internal only)"
}

while (($#)); do
  case $1 in
    --check) MODE=check ;;
    --rollback)
      MODE=rollback
      TAG=${2:-}
      [[ $TAG =~ ^[0-9a-f]{12}-[0-9]{8}T[0-9]{6}Z$ ]] || die "--rollback needs an enquiry image tag"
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
for cmd in docker git curl tailscale sha256sum gzip; do
  command -v "$cmd" >/dev/null || die "required command not found: $cmd"
done
[[ -f $ENV_FILE ]] || die "env file not found: $ENV_FILE"
DEV_TAILNET_IPV4="$(tailscale ip -4 | head -n1)"
export DEV_TAILNET_IPV4
export AYVO_IMAGE_TAG=unused
export ENQUIRY_IMAGE_TAG="${TAG:-validate}"
STEP="validate compose config"
compose --profile marketing config --quiet || die "deploy/dev/compose.yml is invalid with this env file"
ok "compose config valid"
if [[ $MODE == check ]]; then
  log "Check passed. Nothing was changed."
  exit 0
fi

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/.deploy-dev-preview.lock"
flock -n 9 || die "another deployment is running (lock: $STATE_DIR/.deploy-dev-preview.lock)"
STEP="check the edge"
docker exec "$PROJECT-caddy-1" grep -q 'reverse_proxy enquiry:8081' /etc/caddy/Caddyfile ||
  die "the edge does not route /enquiry yet: run scripts/deploy-dev.sh --edge with this commit first"

previous="$(docker inspect --format '{{.Config.Image}}' "$PROJECT-enquiry-1" 2>/dev/null | sed -n "s|^$IMAGE:||p")" || true
if [[ $MODE == rollback ]]; then
  STEP="rollback: check image"
  image="$(awk -v t="tag=$TAG" '$2 == "SUCCESS" && $3 == t { for (i = 4; i <= NF; i++) if ($i ~ /^image=/) m = substr($i, 7) } END { print m }' "$DEPLOY_LOG")" || true
  [[ -n ${image:-} ]] || die "no successful deployment of $TAG is recorded"
  [[ $(docker image inspect --format '{{.Id}}' "$IMAGE:$TAG" 2>/dev/null) == "$image" ]] ||
    die "image $IMAGE:$TAG is gone or is not the recorded $image"
else
  STEP="test the enquiry intake"
  (cd "$REPO_ROOT/apps/enquiry" && node --test "test/*.test.mjs" >/dev/null) || die "the enquiry tests fail"
  STEP="check free space (doc 075)"
  "$REPO_ROOT/scripts/ayvo-dev" space check --need-gib 10 ||
    die "not enough free space for a build (doc 075: ayvo-dev maintain lists safe cleanups)"
  STEP="build the enquiry image"
  [[ -z "$(git -C "$REPO_ROOT" status --porcelain)" ]] || die "the working tree is not clean"
  revision="$(git -C "$REPO_ROOT" rev-parse HEAD)"
  TAG="${revision:0:12}-$(date -u +%Y%m%dT%H%M%SZ)"
  log "Building $IMAGE:$TAG (pinned base; revision $revision)"
  docker build --quiet --label "org.opencontainers.image.revision=$revision" -t "$IMAGE:$TAG" \
    "$REPO_ROOT/apps/enquiry" >/dev/null
  image="$(docker image inspect --format '{{.Id}}' "$IMAGE:$TAG")"
  ok "image $image built"
fi

STEP="start the enquiry container"
log "$STEP (tag $TAG) — only the enquiry container"
start_enquiry "$TAG" "$image" "$previous"

verify
printf '%s SUCCESS tag=%s image=%s git=%s mode=%s\n' "$(date -u +%FT%TZ)" "$TAG" "$image" \
  "$(git -C "$REPO_ROOT" rev-parse HEAD)" "$MODE" >>"$DEPLOY_LOG"
# Keep this checkout for rollback; only the newest releases of the unit stay kept (doc 075).
AYVO_DEV_ACTOR=deploy "$REPO_ROOT/scripts/ayvo-dev" wt deployed --unit enquiry "$REPO_ROOT" >/dev/null ||
  log "warning: ayvo-dev could not record this deployment checkout (doc 075): record it by hand"
log "Enquiry intake deployed (tag $TAG). Logs (no personal data): docker logs $PROJECT-enquiry-1"
if [[ $MODE != rollback ]]; then
  # The image just verified, exactly one tag, as a file for PROD (no registry): PROD checks the
  # archive's SHA-256, its single DEV tag and the image ID before it loads anything.
  STEP="save the tested image for PROD"
  mkdir -p "$ARTIFACT_DIR"
  archive="$ARTIFACT_DIR/enquiry-$TAG.tar.gz"
  docker save "$IMAGE:$TAG" | gzip -n >"$archive.partial"
  mv "$archive.partial" "$archive"
  chmod 0644 "$archive"
  sum="$(sha256sum "$archive" | cut -d' ' -f1)"
  ok "saved $archive ($(du -h "$archive" | cut -f1), sha256 $sum)"
  log "After acceptance and merge, copy the archive to PROD and run:"
  log "  scripts/deploy-prod.sh --enquiry --image-archive <file> --expect-image $image --expect-archive sha256:$sum"
fi
