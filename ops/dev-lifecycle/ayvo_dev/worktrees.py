"""Worktrees: create, record, inspect, finish and clean — never with --force.

A worktree is removed only when every check below passes, re-run immediately before the removal:
not the main checkout, not locked, no change, no untracked file, no ignored file that is not
reproducible, no regular .env file, no commit that is on no remote branch, merged into origin/main
(or its pull request merged or closed), no process working inside it, no container mounting it,
not a deployment kept for rollback and not active recently.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
from pathlib import Path
from typing import Any, Callable, Sequence

from .core import (OWNERS, SLUG, Audit, Config, LifecycleError, Registry, default_runner,
                   global_lock, iso, parse_iso, utcnow)

# Ignored paths that a checkout recreates (install, generate, build, test) — nothing else.
REPRODUCIBLE = re.compile(
    r"(^|/)(node_modules|\.next|dist|\.turbo|generated|test-results|playwright-report|coverage|"
    r"blob-report|out|__pycache__|\.pytest_cache)/?$|\.tsbuildinfo$|next-env\.d\.ts$|"
    r"^apps/web/e2e/\.auth/?$|^apps/web/e2e/\.storage\.e2e-storage-dir$")
ARTIFACT_GLOBS = ("node_modules", "apps/*/node_modules", "packages/*/node_modules", "ops/*/node_modules",
                  "apps/*/.next", "apps/*/dist", "packages/*/dist", "apps/api/src/generated", ".turbo",
                  "apps/*/.turbo", "packages/*/.turbo", "apps/*/test-results",
                  "apps/*/playwright-report", "apps/*/tsconfig.tsbuildinfo")


class Host:
    """What the checks read from the machine; replaced by a fake in the tests."""

    def __init__(self, cfg: Config, run: Callable[..., Any] = default_runner,
                 proc_root: str = "/proc"):
        self.cfg = cfg
        self.run = run
        self.proc_root = proc_root
        self._mounts: list[str] | None = None
        self._prs: dict[str, dict[str, Any]] | None = None

    def git(self, args: Sequence[str], cwd: Path | str | None = None):
        return self.run(["git", "-c", "core.fsmonitor=false", *args], cwd=str(cwd or self.cfg.repo))

    def processes_in(self, path: Path) -> list[str]:
        out, p = [], str(path)
        try:
            pids = [x for x in os.listdir(self.proc_root) if x.isdigit()]
        except OSError:
            return out
        for pid in pids:
            try:
                cwd = os.readlink(f"{self.proc_root}/{pid}/cwd")
            except OSError:
                continue
            if cwd == p or cwd.startswith(p + "/"):
                out.append(pid)
        return out

    def bind_mounts(self) -> list[str]:
        if self._mounts is None:
            self._mounts = []
            ps = self.run(["docker", "ps", "-aq"])
            if ps.returncode != 0:
                self._mounts = None
                raise LifecycleError("docker ps failed: container mounts unknown, nothing removed")
            ids = ps.stdout.split()
            if ids:
                res = self.run(["docker", "inspect", *ids])
                try:
                    containers = json.loads(res.stdout) if res.returncode == 0 else None
                except ValueError:
                    containers = None
                if containers is None:
                    self._mounts = None
                    raise LifecycleError("docker inspect failed: container mounts unknown, nothing removed")
                for c in containers:
                    for m in c.get("Mounts", []):
                        if m.get("Type") == "bind":
                            self._mounts.append(m.get("Source", ""))
        return self._mounts

    def pull_requests(self) -> dict[str, dict[str, Any]]:
        """head branch -> newest PR (state); empty when the GitHub wrapper is unavailable."""
        if self._prs is None:
            self._prs = {}
            gh = self.cfg.gh
            if gh and os.access(gh, os.X_OK):
                res = self.run([gh, "pr", "list", "--state", "all", "--limit", "500", "--json",
                                "number,state,headRefName,isDraft,updatedAt"], cwd=str(self.cfg.repo))
                if res.returncode == 0:
                    for pr in sorted(json.loads(res.stdout or "[]"), key=lambda x: x["number"]):
                        self._prs[pr["headRefName"]] = pr
        return self._prs


def list_worktrees(host: Host) -> list[dict[str, Any]]:
    res = host.git(["worktree", "list", "--porcelain"])
    if res.returncode != 0:
        raise LifecycleError(f"git worktree list failed: {res.stderr.strip()}")
    out, cur = [], {}
    for line in res.stdout.splitlines() + [""]:
        if not line:
            if cur:
                out.append(cur)
            cur = {}
            continue
        k, _, v = line.partition(" ")
        cur[k] = v if v else True
    return out


def inspect(host: Host, wt: dict[str, Any]) -> dict[str, Any]:
    """Facts about one worktree (read-only; `git status` may refresh the index stat cache)."""
    path = Path(wt["worktree"])
    f: dict[str, Any] = {"path": str(path), "name": path.name, "head": wt.get("HEAD", ""),
                         "branch": (wt.get("branch") or "").replace("refs/heads/", "") or None,
                         "locked": wt.get("locked") if "locked" in wt else None,
                         "is_main": path.resolve() == host.cfg.repo.resolve(),
                         "exists": path.is_dir()}
    if not f["exists"]:
        return f
    errors = []
    stres = host.git(["status", "--porcelain=v1", "--ignored", "-unormal"], cwd=path)
    if stres.returncode != 0:
        errors.append("git status failed")
    st = stres.stdout.splitlines()
    f["changed"] = [l[3:] for l in st if l[:2] not in ("??", "!!")]
    f["untracked"] = [l[3:] for l in st if l.startswith("??")]
    ignored = [l[3:] for l in st if l.startswith("!!")]
    env = path / ".env"
    f["env_regular_file"] = env.is_file() and not env.is_symlink()
    f["ignored_unsafe"] = [x for x in ignored
                           if not REPRODUCIBLE.search(x.rstrip("/")) and x.rstrip("/") != ".env"]
    upres = host.git(["rev-list", "--count", "HEAD", "--not", "--remotes=origin"], cwd=path)
    up = upres.stdout.strip()
    f["unpushed"] = int(up) if upres.returncode == 0 and up.isdigit() else None
    mb = host.git(["merge-base", "--is-ancestor", f["head"], "origin/main"])
    if mb.returncode not in (0, 1):
        errors.append("git merge-base failed")
    f["merged"] = mb.returncode == 0
    # Commits only in this worktree's HEAD reflog (e.g. a detached HEAD moved away) die with it.
    log = host.git(["log", "-g", "--format=%H", "HEAD"], cwd=path)
    orphans = 0 if log.returncode == 0 else -1  # a failing reflog read is "unknown", never "none"
    if log.returncode == 0 and log.stdout.strip():
        commits = sorted(set(log.stdout.split()))
        rl = host.git(["rev-list", "--count", *commits, "--not", "--branches", "--remotes", "--tags",
                       "--glob=refs/archive/*"], cwd=path)
        orphans = int(rl.stdout.strip()) if rl.returncode == 0 and rl.stdout.strip().isdigit() else -1
    f["reflog_only_commits"] = orphans
    f["git_errors"] = errors
    date = host.git(["log", "-1", "--format=%cI", f["head"]]).stdout.strip()
    f["commit_time"] = date or None
    f["processes"] = host.processes_in(path)
    f["mounted"] = [m for m in host.bind_mounts() if m == str(path) or m.startswith(str(path) + "/")]
    pr = host.pull_requests().get(f["branch"] or "", None)
    f["pr"] = {"number": pr["number"], "state": pr["state"]} if pr else None
    return f


def last_activity(f: dict[str, Any], rec: dict[str, Any] | None) -> dt.datetime | None:
    times = []
    if f.get("commit_time"):
        try:
            times.append(dt.datetime.fromisoformat(f["commit_time"]).astimezone(dt.timezone.utc))
        except ValueError:
            pass
    for k in ("last_activity", "created_at"):
        t = parse_iso((rec or {}).get(k))
        if t:
            times.append(t)
    return max(times) if times else None


def blockers(cfg: Config, f: dict[str, Any], rec: dict[str, Any] | None, *, finishing: bool = False,
             now: dt.datetime | None = None) -> list[str]:
    """Why this worktree must not be removed. `finishing` = its owner says the task is done."""
    now = now or utcnow()
    why = []
    if not f.get("exists"):
        return ["missing"]
    if f["is_main"]:
        why.append("main checkout")
    if f.get("locked"):
        why.append(f"locked ({f['locked'] if isinstance(f['locked'], str) else 'git worktree lock'})")
    if f.get("git_errors"):
        why.append("git failed (" + ", ".join(f["git_errors"]) + "): state unknown")
    if f.get("reflog_only_commits"):
        why.append("commits only in this worktree's HEAD reflog (they would be lost)"
                   if f["reflog_only_commits"] > 0 else "reflog check failed: state unknown")
    if f["changed"]:
        why.append(f"{len(f['changed'])} changed file(s)")
    if f["untracked"]:
        why.append(f"{len(f['untracked'])} untracked file(s)")
    if f["ignored_unsafe"]:
        why.append(f"ignored files that are not reproducible: {', '.join(f['ignored_unsafe'][:5])}")
    if f["env_regular_file"]:
        why.append("a regular .env file (secrets are never copied into a worktree)")
    if f["unpushed"] is None or f["unpushed"] > 0:
        why.append(f"{f['unpushed'] if f['unpushed'] is not None else 'unknown'} commit(s) on no remote branch")
    if not f["merged"] and (f.get("pr") or {}).get("state") not in ("MERGED", "CLOSED"):
        why.append("not merged into origin/main and no merged/closed pull request")
    if (f.get("pr") or {}).get("state") == "OPEN":
        why.append(f"pull request #{f['pr']['number']} is open")
    if f["processes"]:
        why.append(f"process(es) working inside: {', '.join(f['processes'][:5])}")
    if f["mounted"]:
        why.append("mounted into a container")
    if (rec or {}).get("state") == "DEPLOY_KEEP" or (rec or {}).get("units"):
        why.append(f"deployment kept for rollback ({(rec or {}).get('unit') or ','.join((rec or {}).get('units') or {})})")
    if not finishing:
        if (rec or {}).get("state") == "ACTIVE":
            why.append("registered ACTIVE (its owner finishes it with `ayvo-dev wt done`)")
        t = last_activity(f, rec)
        if t is None or now - t < dt.timedelta(days=cfg.min_age_days):
            why.append(f"active within {cfg.min_age_days} days")
    return why


def classify(cfg: Config, f: dict[str, Any], rec: dict[str, Any] | None) -> str:
    why = blockers(cfg, f, rec)
    if not why:
        return "REMOVABLE"
    hard = ("main checkout", "process", "mounted", "deployment kept", "pull request", "registered ACTIVE",
            "active within", "locked")
    if any(w.startswith(hard) for w in why):
        return "KEEP"
    return "DECIDE"  # unique work or an unclear state: a person decides, nothing automatic


def _record(f: dict[str, Any], rec: dict[str, Any] | None) -> dict[str, Any]:
    base = dict(rec or {})
    base.setdefault("path", f["path"])
    base.setdefault("owner", "unknown")
    base.setdefault("purpose", "")
    base.setdefault("state", "UNMANAGED")
    base.setdefault("created_at", None)
    base["branch"] = f.get("branch")
    base["head"] = f.get("head")
    if f.get("pr"):
        base["pr"] = f["pr"]["number"]
        base["pr_state"] = f["pr"]["state"]
    return base


def audit(cfg: Config, host: Host, register: bool = True) -> list[dict[str, Any]]:
    """Inventory every worktree; worktrees without a record get one (UNMANAGED, owner unknown)."""
    reg = Registry(cfg)
    recs = reg.read()
    rows = []
    for wt in list_worktrees(host):
        f = inspect(host, wt)
        rec = recs.get(f["path"])
        f["record"] = _record(f, rec)
        f["class"] = classify(cfg, f, rec)
        f["why"] = blockers(cfg, f, rec)
        rows.append(f)
    if register:
        audit_fields = ("class", "branch", "head", "pr", "pr_state")
        with reg.edit() as data:
            live = {w["worktree"] for w in list_worktrees(host)}  # fresh: worktrees made meanwhile count
            for f in rows:
                if not f["exists"] or f["path"] not in live:
                    continue
                cur = data.get(f["path"])
                if cur is None:  # unknown until now: record it (owner unknown)
                    data[f["path"]] = {**f["record"], "audited_at": iso(), "class": f["class"]}
                else:  # only the audit's own fields; state, units, owner stay as others wrote them
                    for k in audit_fields:
                        v = f["class"] if k == "class" else f["record"].get(k)
                        if v is not None:
                            cur[k] = v
                    cur["audited_at"] = iso()
            # A record whose worktree is gone (removed outside ayvo-dev) is closed, never left open.
            for path, rec in list(data.items()):
                if path.startswith("removed:") or path in live or rec.get("state") == "REMOVED":
                    continue
                data.pop(path)
                data[f"removed:{path}:{iso()}"] = {**rec, "state": "REMOVED", "removed_at": iso(), "units": {},
                                                    "removed_by": "outside ayvo-dev (found by audit)"}
    return rows


def space_ok(cfg: Config, need_gib: float) -> None:
    from .space import check
    check(cfg, need_gib)


def env_link_needed(base_tree: Path) -> bool:
    """Bases before doc 075 read only <worktree>/.env: give them a link (never a copy)."""
    loaders = ["apps/api/test/support/global-setup.ts", "apps/api/src/main.ts", "apps/web/next.config.ts"]
    return any((base_tree / f).is_file() and "AYVO_ENV_FILE" not in (base_tree / f).read_text()
               for f in loaders)


def create(cfg: Config, host: Host, slug: str, owner: str, purpose: str, *, branch: str | None,
           base: str, pr: int | None, need_gib: float = 3.0) -> Path:
    if not SLUG.match(slug):
        raise LifecycleError("slug: lower-case letters, digits, '-' and '.', 2–61 characters")
    if owner not in OWNERS or owner == "unknown":
        raise LifecycleError(f"owner must be one of {', '.join(o for o in OWNERS if o != 'unknown')}")
    if not purpose.strip():
        raise LifecycleError("--purpose is required (what this worktree is for)")
    path = cfg.worktree_root / f"AyvoOS-{slug}"
    if path.exists() or path.is_symlink():
        raise LifecycleError(f"{path} already exists: choose another slug (nothing done)")
    space_ok(cfg, need_gib)
    a = Audit(cfg, "wt create", False)
    args = ["worktree", "add"] + (["-b", branch] if branch else ["--detach"]) + [str(path), base]
    env_run = host.run(["env", "AYVO_DEV_WT=1", "git", "-c", "core.fsmonitor=false", *args],
                       cwd=str(cfg.repo))
    if env_run.returncode != 0:
        a.write("create", str(path), "failed", error=env_run.stderr.strip()[:300])
        raise LifecycleError(f"git worktree add failed: {env_run.stderr.strip()}")
    linked = False
    # Current bases read AYVO_ENV_FILE everywhere: no .env in the worktree at all. Only an older
    # base (before doc 075) gets a link, never a copy; the central file is read-only (0400).
    if env_link_needed(path) and cfg.env_file.is_file():
        os.symlink(cfg.env_file, path / ".env")
        linked = True
    with Registry(cfg).edit() as data:
        data[str(path)] = {"path": str(path), "slug": slug, "owner": owner, "purpose": purpose.strip(),
                           "pr": pr, "branch": branch, "base": base, "state": "ACTIVE",
                           "created_at": iso(), "last_activity": iso(),
                           "created_by": os.environ.get("AYVO_DEV_ACTOR", owner)}
    a.write("create", str(path), "done", owner=owner, purpose=purpose.strip(), branch=branch,
            base=base, pr=pr, env_link=linked)
    return path


def _find(cfg: Config, host: Host, target: str) -> dict[str, Any]:
    cand = Path(target)
    if target in (".", ""):
        top = host.run(["git", "rev-parse", "--show-toplevel"], cwd=os.getcwd())
        if top.returncode != 0:
            raise LifecycleError("not inside a worktree: name the target")
        cand = Path(top.stdout.strip())
    elif not cand.is_absolute():
        cand = cfg.worktree_root / (target if target.startswith("AyvoOS-") else f"AyvoOS-{target}")
    cand = cand.resolve() if cand.exists() else cand
    for wt in list_worktrees(host):
        p = Path(wt["worktree"])
        if p == cand or (cand.exists() and p.resolve() == cand):
            return wt
    raise LifecycleError(f"{target}: not a worktree of {cfg.repo}")


def touch(cfg: Config, host: Host, target: str) -> None:
    wt = _find(cfg, host, target)
    with Registry(cfg).edit() as data:
        rec = data.setdefault(wt["worktree"], {"path": wt["worktree"], "owner": "unknown",
                                                "state": "UNMANAGED", "purpose": ""})
        rec["last_activity"] = iso()


def set_fields(cfg: Config, host: Host, target: str, **fields: Any) -> dict[str, Any]:
    wt = _find(cfg, host, target)
    with Registry(cfg).edit() as data:
        rec = data.setdefault(wt["worktree"], {"path": wt["worktree"], "state": "UNMANAGED"})
        for k, v in fields.items():
            if v is None:
                continue
            if k == "state" and (rec.get("state") == "DEPLOY_KEEP" or rec.get("units")):
                raise LifecycleError("a deployment kept for rollback keeps its state; a newer "
                                     "deployment of its unit releases it (ayvo-dev wt deployed)")
            rec[k] = v
        # Owner and purpose known: no longer unmanaged (RECORDED is not ACTIVE — a clean may take it).
        if rec.get("state") == "UNMANAGED" and rec.get("owner") not in (None, "unknown") and rec.get("purpose"):
            rec["state"] = "RECORDED"
        Audit(cfg, "wt set", False).write("set", wt["worktree"], "done",
                                          **{k: v for k, v in fields.items() if v is not None})
        return dict(rec)


def lock(cfg: Config, host: Host, target: str, reason: str, unlock: bool = False) -> None:
    wt = _find(cfg, host, target)
    a = Audit(cfg, "wt unlock" if unlock else "wt lock", False)
    if unlock:
        res = host.git(["worktree", "unlock", wt["worktree"]])
    else:
        res = host.git(["worktree", "lock", "--reason", f"ayvo-dev: {reason}", wt["worktree"]])
    if res.returncode != 0 and "is not locked" not in res.stderr and "already locked" not in res.stderr:
        raise LifecycleError(res.stderr.strip())
    a.write("unlock" if unlock else "lock", wt["worktree"], "done", reason=reason)
    touch(cfg, host, wt["worktree"])


def deployed(cfg: Config, host: Host, unit: str, target: str) -> list[str]:
    """After a successful deployment: this worktree is kept for `unit`; per unit only the newest
    `keep_releases` stay kept. A worktree several units deploy from stays kept while any keeps it."""
    wt = _find(cfg, host, target)
    released = []
    with Registry(cfg).edit() as data:
        rec = data.setdefault(wt["worktree"], {"path": wt["worktree"], "owner": "deploy", "purpose": ""})
        units = dict(rec.get("units") or {})
        units[unit] = utcnow().isoformat()
        rec.update({"state": "DEPLOY_KEEP", "units": units, "unit": ",".join(sorted(units)),
                    "owner": rec.get("owner") if rec.get("owner") not in (None, "unknown") else "deploy"})
        holders = sorted((r for k, r in data.items() if not k.startswith("removed:")
                          and r.get("state") != "REMOVED" and unit in (r.get("units") or {})),
                         key=lambda r: r["units"][unit], reverse=True)
        for r in holders[cfg.keep_releases:]:
            del r["units"][unit]
            r["unit"] = ",".join(sorted(r["units"]))
            if not r["units"]:
                r["state"] = "DONE"
                r["released_at"] = iso()
                released.append(r["path"])
    Audit(cfg, "wt deployed", False).write("deployed", wt["worktree"], "done", unit=unit,
                                           no_longer_kept=released)
    return released


def remove_one(cfg: Config, host: Host, path: str, audit_log: Audit, *, finishing: bool,
               apply: bool) -> tuple[bool, list[str]]:
    """Re-inspect immediately before acting; remove with plain `git worktree remove`."""
    wt = next((w for w in list_worktrees(host) if w["worktree"] == path), None)
    if wt is None:
        return False, ["not a worktree any more"]
    from .core import Busy, deployment_running
    if deployment_running(cfg):
        raise Busy("a DEV deployment started meanwhile: stopped before acting")
    host._mounts = None  # re-read: a container may have been started meanwhile
    f = inspect(host, wt)
    rec = Registry(cfg).read().get(path)
    why = blockers(cfg, f, rec, finishing=finishing)
    if why:
        audit_log.write("remove-worktree", path, "refused", reasons=why)
        return False, why
    if not apply:
        audit_log.write("remove-worktree", path, "planned", head=f["head"], branch=f["branch"])
        return True, []
    res = host.git(["worktree", "remove", path])  # never --force: git refuses an unclean worktree
    if res.returncode != 0:
        audit_log.write("remove-worktree", path, "failed", error=res.stderr.strip()[:300])
        return False, [f"git refused: {res.stderr.strip()}"]
    with Registry(cfg).edit() as data:
        r = data.pop(path, {})
        data[f"removed:{path}:{iso()}"] = {**r, "path": path, "state": "REMOVED", "removed_at": iso(),
                                            "head": f["head"], "branch": f["branch"], "units": {}}
    audit_log.write("remove-worktree", path, "done", head=f["head"], branch=f["branch"],
                    pr=(f.get("pr") or {}).get("number"))
    return True, []


def done(cfg: Config, host: Host, target: str, apply: bool) -> tuple[bool, list[str]]:
    wt = _find(cfg, host, target)
    a = Audit(cfg, "wt done", not apply)
    with global_lock(cfg):
        ok, why = remove_one(cfg, host, wt["worktree"], a, finishing=True, apply=apply)
    if not ok and apply is False:
        return ok, why
    if not ok:
        with Registry(cfg).edit() as data:
            rec = data.get(wt["worktree"])
            if rec is not None and rec.get("state") != "DEPLOY_KEEP" and not rec.get("units"):
                rec["state"] = "DONE"
                rec["done_at"] = iso()
    return ok, why


def clean(cfg: Config, host: Host, apply: bool) -> dict[str, list]:
    a = Audit(cfg, "wt clean", not apply)
    out: dict[str, list] = {"removed" if apply else "would_remove": [], "kept": []}
    with global_lock(cfg):
        rows = audit(cfg, host)
        for f in rows:
            if f["class"] != "REMOVABLE":
                out["kept"].append((f["name"], f["class"], f["why"]))
                continue
            ok, why = remove_one(cfg, host, f["path"], a, finishing=False, apply=apply)
            (out["removed" if apply else "would_remove"] if ok else out["kept"]).append(
                f["name"] if ok else (f["name"], "KEEP", why))
    return out


def clean_artifacts(cfg: Config, host: Host, apply: bool) -> list[tuple[str, list[str]]]:
    """Remove install/build outputs from worktrees idle for artifact_min_age_days (git-ignored only)."""
    import glob
    import shutil
    a = Audit(cfg, "artifacts clean", not apply)
    done_list = []
    recs = Registry(cfg).read()
    with global_lock(cfg):
        for wt in list_worktrees(host):
            f = inspect(host, wt)
            rec = recs.get(f["path"])
            if not f["exists"] or f["is_main"] or f["processes"] or f["mounted"]:
                continue
            if (rec or {}).get("state") in ("DEPLOY_KEEP", "ACTIVE") or f.get("locked"):
                continue
            t = last_activity(f, rec)
            if t is None or utcnow() - t < dt.timedelta(days=cfg.artifact_min_age_days):
                continue
            gone = []
            for pat in ARTIFACT_GLOBS:
                for target in glob.glob(os.path.join(f["path"], pat)):
                    rel = os.path.relpath(target, f["path"])
                    if os.path.islink(target):
                        continue
                    if host.git(["check-ignore", "-q", rel], cwd=f["path"]).returncode != 0:
                        a.write("remove-artifact", f"{f['path']}/{rel}", "refused", reason="not git-ignored")
                        continue
                    if host.processes_in(Path(f["path"])):  # re-check right before
                        break
                    if apply:
                        shutil.rmtree(target) if os.path.isdir(target) else os.remove(target)
                    gone.append(rel)
            if gone:
                a.write("remove-artifacts", f["path"], "done" if apply else "planned", paths=gone)
                done_list.append((f["name"], gone))
    return done_list
