"""`ayvo-dev` — the one supported way to manage DEV environments (doc 075, ADR 0057)."""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any

from . import VERSION
from .core import Config, LifecycleError, global_lock


def _p(obj: Any, as_json: bool) -> None:
    if as_json:
        print(json.dumps(obj, indent=1, ensure_ascii=False, default=str))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, list):
                print(f"{k}: {len(v)}")
                for x in v:
                    print(f"  - {x}")
            else:
                print(f"{k}: {v}")
    else:
        print(obj)


def build() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="ayvo-dev", description=__doc__)
    ap.add_argument("--version", action="version", version=VERSION)
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    sub = ap.add_subparsers(dest="area", required=True)

    wt = sub.add_parser("wt", help="worktrees").add_subparsers(dest="cmd", required=True)
    c = wt.add_parser("create", help="create and record a worktree")
    c.add_argument("slug")
    c.add_argument("--owner", required=True)
    c.add_argument("--purpose", required=True)
    g = c.add_mutually_exclusive_group(required=True)
    g.add_argument("--branch", help="new branch name")
    g.add_argument("--detach", action="store_true", help="detached HEAD (deployments, reviews)")
    c.add_argument("--base", default="origin/main")
    c.add_argument("--pr", type=int)
    c.add_argument("--need-gib", type=float, default=3.0)
    wt.add_parser("list", help="registered worktrees")
    a = wt.add_parser("audit", help="inventory every worktree (records unmanaged ones; deletes nothing)")
    a.add_argument("--no-register", action="store_true")
    for name, hlp in (("touch", "mark activity"), ("unlock", "remove the protection lock")):
        x = wt.add_parser(name, help=hlp)
        x.add_argument("target", nargs="?", default=".")
    x = wt.add_parser("lock", help="protect a worktree while working in it")
    x.add_argument("target", nargs="?", default=".")
    x.add_argument("--reason", required=True)
    x = wt.add_parser("set", help="record owner, purpose, PR or state")
    x.add_argument("target")
    x.add_argument("--owner")
    x.add_argument("--purpose")
    x.add_argument("--pr", type=int)
    x.add_argument("--state", choices=["ACTIVE", "RECORDED", "DONE"])
    x.add_argument("--priority", choices=["P0", "P1", "P2", "P3", "-"])
    x.add_argument("--next", dest="next_step", help="the defined next step")
    x = wt.add_parser("deployed", help="(deploy scripts) keep this deployment worktree for rollback")
    x.add_argument("--unit", required=True, choices=["core", "finance", "marketing", "enquiry", "portal"])
    x.add_argument("target", nargs="?", default=".")
    x = wt.add_parser("done", help="the task is finished: remove the worktree when it is safe")
    x.add_argument("target", nargs="?", default=".")
    x.add_argument("--apply", action="store_true")
    x = wt.add_parser("clean", help="remove every worktree that is merged, clean and idle")
    x.add_argument("--apply", action="store_true")
    x = wt.add_parser("register-hook", help="(git post-checkout hook) record a worktree made without ayvo-dev")
    x.add_argument("path")

    ar = sub.add_parser("artifacts", help="install/build outputs").add_subparsers(dest="cmd", required=True)
    x = ar.add_parser("clean", help="remove node_modules/.next/dist/generated of idle worktrees")
    x.add_argument("--apply", action="store_true")

    db = sub.add_parser("db", help="test databases").add_subparsers(dest="cmd", required=True)
    db.add_parser("list")
    x = db.add_parser("clean", help="dump, then drop stale test databases and orphan test roles")
    x.add_argument("--apply", action="store_true")
    x.add_argument("--no-backup", action="store_true")

    dk = sub.add_parser("docker", help="images and build cache").add_subparsers(dest="cmd", required=True)
    x = dk.add_parser("retain", help="keep current + previous releases, remove older images, old cache")
    x.add_argument("--apply", action="store_true")

    sp = sub.add_parser("space", help="free space").add_subparsers(dest="cmd", required=True)
    x = sp.add_parser("check", help="exit 3 when there is not enough room (before builds/deploys)")
    x.add_argument("--need-gib", type=float)

    h = sub.add_parser("health", help="monitoring")
    h.add_argument("--report", action="store_true", help="daily: slow checks + summary mail")
    h.add_argument("--no-notify", action="store_true")
    m = sub.add_parser("maintain", help="scheduled: health, and at ≥ 80 %% the safe cleanups")
    m.add_argument("--apply", action="store_true", help="apply cleanups (else dry run)")
    sub.add_parser("env", help="print the central DEV env file (never its content)")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build().parse_args(argv)
    cfg = Config.load()
    try:
        return dispatch(cfg, args)
    except LifecycleError as e:
        print(f"ayvo-dev: {e}", file=sys.stderr)
        return getattr(e, "exit_code", 2)


def dispatch(cfg: Config, args: argparse.Namespace) -> int:
    from . import databases, docker_retain, health, space, worktrees as W
    host = W.Host(cfg)
    J = args.json
    if args.area == "wt":
        if args.cmd == "create":
            path = W.create(cfg, host, args.slug, args.owner, args.purpose,
                            branch=None if args.detach else args.branch, base=args.base, pr=args.pr,
                            need_gib=args.need_gib)
            print(path)
        elif args.cmd == "list":
            recs = {k: v for k, v in W.Registry(cfg).read().items() if v.get("state") != "REMOVED"}
            if J:
                _p(recs, True)
            else:
                for r in sorted(recs.values(), key=lambda r: r["path"]):
                    print(f"{r.get('state', '?'):11} {r.get('owner', '?'):11} {r.get('priority', '-'):3} "
                          f"{r['path'].rsplit('/', 1)[-1]:32} PR {r.get('pr') or '-':<5} {r.get('purpose', '')[:50]}"
                          f" → {r.get('next_step', '(no next step)')[:60]}")
        elif args.cmd == "audit":
            rows = W.audit(cfg, host, register=not args.no_register)
            if J:
                _p([{k: v for k, v in r.items() if k != "record"} | {"owner": r["record"].get("owner")} for r in rows], True)
            else:
                for r in rows:
                    print(f"{r['class']:9} {r['record'].get('owner', '?'):10} {r['name']:32} {'; '.join(r['why'])[:110]}")
                counts: dict[str, int] = {}
                for r in rows:
                    counts[r["class"]] = counts.get(r["class"], 0) + 1
                print("summary:", counts)
        elif args.cmd == "touch":
            W.touch(cfg, host, args.target)
        elif args.cmd in ("lock", "unlock"):
            W.lock(cfg, host, args.target, getattr(args, "reason", ""), unlock=args.cmd == "unlock")
        elif args.cmd == "set":
            _p(W.set_fields(cfg, host, args.target, owner=args.owner, purpose=args.purpose, pr=args.pr,
                            state=args.state, priority=args.priority, next_step=args.next_step), J)
        elif args.cmd == "deployed":
            released = W.deployed(cfg, host, args.unit, args.target)
            _p({"kept": args.target, "no_longer_kept": released}, J)
        elif args.cmd == "done":
            ok, why = W.done(cfg, host, args.target, args.apply)
            if ok:
                print(("removed" if args.apply else "would remove (dry run; --apply removes)") + f": {args.target}")
            else:
                print("kept: " + "; ".join(why))
                return 1
        elif args.cmd == "clean":
            _p(W.clean(cfg, host, args.apply), J)
        elif args.cmd == "register-hook":
            from .core import Registry, iso
            from pathlib import Path
            p = str(Path(args.path).resolve())
            with Registry(cfg).edit() as data:
                if p not in data:
                    data[p] = {"path": p, "owner": "unknown", "purpose": "", "state": "UNMANAGED",
                               "created_at": iso(), "last_activity": iso(), "via": "git hook"}
                    print(f"ayvo-dev: {p} was created without `ayvo-dev wt create`; recorded as UNMANAGED "
                          f"(owner unknown). Record it: ayvo-dev wt set {p} --owner … --purpose …", file=sys.stderr)
    elif args.area == "artifacts":
        _p([f"{n}: {', '.join(g)}" for n, g in W.clean_artifacts(cfg, host, args.apply)], J)
    elif args.area == "db":
        psql = databases.Psql(cfg)
        if args.cmd == "list":
            rows = databases.inventory(cfg, psql)
            if J:
                _p(rows, True)
            else:
                for r in rows:
                    print(f"{'candidate' if not r['why'] else 'keep':9} {r['name']:40} {r['bytes'] / 1e6:8.1f} MB  {'; '.join(r['why'])}")
        else:
            _p(databases.clean(cfg, psql, args.apply, backup=not args.no_backup), J)
    elif args.area == "docker":
        _p(docker_retain.retain(cfg, args.apply), J)
    elif args.area == "space":
        u = space.check(cfg, args.need_gib)
        print(f"ok: {u['free'] / 1024 ** 3:.1f} GiB free, disk {u['used_pct']:.0f} %, inodes {u['inodes_pct']:.0f} %")
    elif args.area == "health":
        m, problems, sent = health.run_check(cfg, slow=args.report, notify=not args.no_notify, always=args.report)
        _p({"problems": {k: f"{v[0]} {v[1]}" for k, v in problems.items()} or "none", "notification": sent or "none",
            **({"metrics": m} if J else {})}, J)
    elif args.area == "maintain":
        import json as _json
        from .core import iso as _iso
        err = cfg.state_dir / "maintain-error.json"
        m, problems, sent = health.run_check(cfg)
        actions = {}
        try:
            if m["disk_pct"] >= cfg.thresholds[1] or m["inodes_pct"] >= cfg.thresholds[1]:
                apply = args.apply and cfg.auto_apply
                actions["artifacts"] = W.clean_artifacts(cfg, host, apply)
                actions["docker"] = docker_retain.retain(cfg, apply)
                actions["mode"] = "applied" if apply else "dry run (auto_apply off or no --apply)"
            err.unlink(missing_ok=True)
        except Exception as e:  # a failed maintenance becomes an alert at the next health check
            err.write_text(_json.dumps({"ts": _iso(), "error": f"{type(e).__name__}: {str(e)[:160]}"}))
            raise
        _p({"problems": {k: f"{v[0]} {v[1]}" for k, v in problems.items()} or "none", "actions": actions or "none"}, J)
    elif args.area == "env":
        print(cfg.env_file)
    return 0
