"""Test databases and roles on the DEV test server (the container of `pnpm infra:up`).

A database is a candidate only if its name is a test name, it is not on the never-list, nobody is
connected and it is older than db_min_age_hours. With --apply each one is dumped (pg_dump -Fc,
checked with pg_restore --list) before a plain DROP DATABASE without the force option, so PostgreSQL
itself refuses a database somebody connected to meanwhile. Roles of test runs are dropped only
when PostgreSQL agrees (a role that still owns anything is refused by DROP ROLE).
"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path
from typing import Any, Callable

from .core import Audit, Busy, Config, LifecycleError, default_runner, deployment_running, global_lock, utcnow

TEST_DB = re.compile(r"^ayvo_(test_[0-9a-f]{12}|t_[a-z0-9_]+|e2e_[a-z0-9_]+|fin[a-z]*_[0-9a-f]{10,12})$")
TEST_ROLE = re.compile(r"^ayvo_(core_test_[0-9a-f]{12}|fin[a-z]*_[0-9a-f]{10,12}(_owner)?|t_[a-z0-9_]+)$")
SEP = "\x1f"


class Psql:
    def __init__(self, cfg: Config, run: Callable[..., Any] = default_runner):
        self.cfg, self.run = cfg, run

    def query(self, sql: str) -> list[list[str]]:
        res = self.run(["docker", "exec", self.cfg.db_container, "sh", "-c",
                        f'psql -U "$POSTGRES_USER" -d postgres -AtX -F "{SEP}" -c "$0"', sql])
        if res.returncode != 0:
            raise LifecycleError(f"psql failed: {res.stderr.strip()[:300]}")
        return [line.split(SEP) for line in res.stdout.splitlines() if line]

    def execute(self, sql: str) -> tuple[bool, str]:
        res = self.run(["docker", "exec", self.cfg.db_container, "sh", "-c",
                        'psql -U "$POSTGRES_USER" -d postgres -X -v ON_ERROR_STOP=1 -qc "$0"', sql])
        return res.returncode == 0, res.stderr.strip()

    def dump(self, db: str, dest: Path) -> int:
        dest.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with open(dest, "wb") as fh:
            import subprocess
            p = subprocess.run(["docker", "exec", self.cfg.db_container, "sh", "-c",
                                'pg_dump -U "$POSTGRES_USER" -Fc -d "$0"', db], stdout=fh,
                               stderr=subprocess.PIPE)
        if p.returncode != 0 or dest.stat().st_size == 0:
            raise LifecycleError(f"pg_dump of {db} failed")
        import subprocess
        with open(dest, "rb") as fh:
            chk = subprocess.run(["docker", "exec", "-i", self.cfg.db_container, "pg_restore", "--list"],
                                 stdin=fh, capture_output=True)
        if chk.returncode != 0:
            raise LifecycleError(f"the dump of {db} does not read back")
        return dest.stat().st_size


LIST_SQL = ("select d.datname, (select count(*) from pg_stat_activity a where a.datname = d.datname), "
            "pg_database_size(d.datname), "
            "coalesce(to_char((pg_stat_file('base/' || d.oid || '/PG_VERSION')).modification "
            "at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), ''), "
            "coalesce(shobj_description(d.oid, 'pg_database'), '') "
            "from pg_database d where not d.datistemplate order by 1")


def inventory(cfg: Config, psql: Psql, now: dt.datetime | None = None) -> list[dict[str, Any]]:
    now = now or utcnow()
    rows = []
    for name, conns, size, created, comment in psql.query(LIST_SQL):
        r = {"name": name, "connections": int(conns), "bytes": int(size), "created": created or None,
             "comment": comment}
        why = []
        if name in cfg.never_databases or "devcopy" in name:
            why.append("never removed (kept by policy)")
        elif not TEST_DB.match(name):
            why.append("not a test-database name: a person decides")
        if r["connections"]:
            why.append(f"{r['connections']} connection(s)")
        try:
            age = now - dt.datetime.strptime(created, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
            if age < dt.timedelta(hours=cfg.db_min_age_hours):
                why.append(f"younger than {cfg.db_min_age_hours} h")
        except (TypeError, ValueError):
            why.append("age unknown")
        r["why"] = why
        rows.append(r)
    return rows


def clean(cfg: Config, psql: Psql, apply: bool, backup: bool = True) -> dict[str, list]:
    a = Audit(cfg, "db clean", not apply)
    out: dict[str, list] = {"dropped" if apply else "would_drop": [], "kept": [], "roles": []}
    stamp = utcnow().strftime("%Y%m%dT%H%M%SZ")
    with global_lock(cfg):
        for r in inventory(cfg, psql):
            if r["why"]:
                out["kept"].append((r["name"], r["why"]))
                continue
            # Re-check right before: nobody connected meanwhile.
            again = {x["name"]: x for x in inventory(cfg, psql)}.get(r["name"])
            if not again or again["why"]:
                out["kept"].append((r["name"], (again or {}).get("why", ["gone"])))
                continue
            if deployment_running(cfg):
                raise Busy("a DEV deployment started meanwhile: stopped before the next database")
            if not apply:
                a.write("drop-database", r["name"], "planned", bytes=r["bytes"])
                out["would_drop"].append(r["name"])
                continue
            if backup:  # the dump must never fill the disk it is meant to relieve
                from .space import check
                check(cfg, max(2.0, r["bytes"] * 3 / 1024 ** 3), path=cfg.backup_dir)
            size = psql.dump(r["name"], cfg.backup_dir / f"testdb-{stamp}" / f"{r['name']}.dump") if backup else 0
            ok, err = psql.execute(f'DROP DATABASE "{r["name"]}"')
            a.write("drop-database", r["name"], "done" if ok else "refused", dump_bytes=size,
                    error=err[:200] if not ok else None)
            (out["dropped"] if ok else out["kept"]).append(r["name"] if ok else (r["name"], [err[:120]]))
        # A role of a test that is starting may exist before its database and grants: roles are
        # cleaned only when no test database younger than the age limit exists.
        young = [r["name"] for r in inventory(cfg, psql)
                 if TEST_DB.match(r["name"]) and any("younger" in w for w in r["why"])]
        if young:
            out["roles_skipped"] = f"a test database younger than {cfg.db_min_age_hours} h exists"
            return out
        roles = [x[0] for x in psql.query(
            "select r.rolname from pg_roles r where not exists "
            "(select 1 from pg_stat_activity a where a.usename = r.rolname) order by 1")]
        for role in roles:
            if not TEST_ROLE.match(role):
                continue
            if not apply:
                out["roles"].append(role)
                continue
            ok, err = psql.execute(f'DROP ROLE "{role}"')  # refused while it owns or holds anything
            a.write("drop-role", role, "done" if ok else "refused", error=err[:200] if not ok else None)
            if ok:
                out["roles"].append(role)
    return out
