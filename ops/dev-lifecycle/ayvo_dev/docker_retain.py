"""Docker image and build-cache retention (never volumes, never `system prune`).

Kept always: the image of every container (running or stopped); per unit the last
`keep_releases` releases recorded as SUCCESS in the deployment logs (current + previous = the
rollback targets) and the newest `keep_releases` images by creation; image IDs listed in the host
configuration (e.g. the archives running on PROD); images outside the DEV image prefix. Removed:
the other images of the prefix, by name, with plain `docker image rm` (refused while in use).
Then only build cache unused for 7 days: `docker builder prune --filter until=168h`.
"""

from __future__ import annotations

import collections
import re
from pathlib import Path
from typing import Any, Callable

from .core import Audit, Busy, Config, default_runner, deployment_running, global_lock


def deploy_log_tags(log_dir: Path, keep: int) -> set[str]:
    """The last `keep` SUCCESS tags of every deployment log (also portal image tags)."""
    tags: set[str] = set()
    for log in sorted(log_dir.glob("deployments-dev-*.log")):
        seen: list[str] = []
        for line in log.read_text(errors="replace").splitlines():
            parts = line.split()
            if len(parts) < 3 or parts[1] not in ("SUCCESS", "OK"):
                continue
            for p in parts[2:]:
                if p.startswith("tag="):
                    seen.append(p[4:])
                m = re.match(r"portal_image=\S*:(\S+)$", p)
                if m:
                    seen.append(m.group(1))
        uniq = list(dict.fromkeys(reversed(seen)))
        tags.update(uniq[:keep])
    return tags


def plan(cfg: Config, run: Callable[..., Any] = default_runner) -> dict[str, list[dict[str, Any]]]:
    res = run(["docker", "image", "ls", "--no-trunc", "--format",
               "{{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.CreatedAt}}"])
    images = [dict(zip(("repo", "tag", "id", "created"), l.split("\t"))) for l in res.stdout.splitlines() if l]
    used = set()
    for cid in run(["docker", "ps", "-aq"]).stdout.split():
        used.add(run(["docker", "inspect", "-f", "{{.Image}}", cid]).stdout.strip())
    released = deploy_log_tags(cfg.deploy_log_dir, cfg.keep_releases)
    groups: dict[tuple[str, bool], list[dict[str, Any]]] = collections.defaultdict(list)
    for im in images:
        if im["repo"].startswith(cfg.image_prefix):
            groups[(im["repo"], im["tag"].startswith("finance-"))].append(im)
    keep, remove = [], []
    for (_repo, _fin), xs in groups.items():
        xs.sort(key=lambda r: r["created"], reverse=True)
        for i, im in enumerate(xs):
            why = []
            if im["id"] in used:
                why.append("used by a container")
            if im["tag"] in released:
                why.append("recent successful deployment (rollback)")
            if i < cfg.keep_releases:
                why.append(f"newest {i + 1}")
            if any(im["id"].removeprefix("sha256:").startswith(k) for k in cfg.keep_image_ids):
                why.append("kept by host configuration")
            if any(im["repo"].startswith(n) for n in cfg.never_images):
                why.append("never removed")
            (keep if why else remove).append({**im, "why": why})
    return {"keep": keep, "remove": remove}


def retain(cfg: Config, apply: bool, run: Callable[..., Any] = default_runner) -> dict[str, Any]:
    a = Audit(cfg, "docker retain", not apply)
    done_key = "removed" if apply else "would_remove"
    out: dict[str, Any] = {done_key: [], "refused": [], "kept": 0, "cache": None}
    with global_lock(cfg):
        p = plan(cfg, run)
        out["kept"] = len(p["keep"])
        for im in p["remove"]:
            ref = f"{im['repo']}:{im['tag']}"
            if deployment_running(cfg):
                raise Busy("a DEV deployment started meanwhile: stopped before the next image")
            # Re-check right before: still the same image and still unused.
            cur = run(["docker", "image", "inspect", "-f", "{{.Id}}", ref]).stdout.strip()
            used = {run(["docker", "inspect", "-f", "{{.Image}}", c]).stdout.strip()
                    for c in run(["docker", "ps", "-aq"]).stdout.split()}
            if cur != im["id"] or cur in used:
                a.write("remove-image", ref, "refused", reason="changed or in use")
                out["refused"].append(ref)
                continue
            if not apply:
                a.write("remove-image", ref, "planned")
                out[done_key].append(ref)
                continue
            res = run(["docker", "image", "rm", ref])  # no -f: refused while a container uses it
            a.write("remove-image", ref, "done" if res.returncode == 0 else "refused",
                    error=res.stderr.strip()[:200] if res.returncode else None)
            (out["removed"] if res.returncode == 0 else out["refused"]).append(ref)
        if apply:
            res = run(["docker", "builder", "prune", "-f", "--filter", "until=168h"])
            out["cache"] = (res.stdout.strip().splitlines() or [""])[-1]
            a.write("builder-prune-older-than-7d", "build cache", "done" if res.returncode == 0 else "failed",
                    summary=out["cache"])
        else:
            a.write("builder-prune-older-than-7d", "build cache", "planned")
    return out
