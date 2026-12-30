"""Test fixtures: a real git origin + main checkout in a temp dir, and a fake Docker/proc host."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from ayvo_dev.core import Config
from ayvo_dev.worktrees import Host

OLD = "2026-01-01T00:00:00+00:00"  # commits far older than any age threshold


def sh(*args: str, cwd: Path | str, env: dict | None = None) -> str:
    e = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
         "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid", **(env or {})}
    return subprocess.run(list(args), cwd=str(cwd), check=True, capture_output=True, text=True, env=e).stdout


class FakeDocker:
    """Answers the docker calls the tool makes; records every call."""

    def __init__(self):
        self.calls: list[list[str]] = []
        self.mounts: list[str] = []
        self.images: list[dict] = []          # repo, tag, id, created
        self.containers: dict[str, str] = {}  # container id -> image id
        self.psql_rows: list[list[str]] = []
        self.executed: list[str] = []

    def __call__(self, args, cwd=None, check=False, timeout=600):
        args = list(args)
        if args[0] != "docker":
            env = None
            if args[0] == "env":
                env, rest = {}, args[1:]
                while rest and re.match(r"^[A-Z_][A-Z0-9_]*=", rest[0]):
                    k, v = rest.pop(0).split("=", 1)
                    env[k] = v
                args = rest
            return subprocess.run(args, cwd=cwd, capture_output=True, text=True,
                                  env={**os.environ, **(env or {})})
        self.calls.append(args)
        out, rc = "", 0
        if args[1:3] == ["ps", "-aq"]:
            out = "\n".join(self.containers) or ""
            if self.mounts and not self.containers:
                out = "c0"
        elif args[1] == "inspect" and "-f" in args:
            out = self.containers.get(args[-1], "")
        elif args[1] == "inspect":
            out = json.dumps([{"Mounts": [{"Type": "bind", "Source": m} for m in self.mounts]}])
        elif args[1:3] == ["image", "ls"]:
            out = "\n".join(f"{i['repo']}\t{i['tag']}\t{i['id']}\t{i['created']}" for i in self.images)
        elif args[1:3] == ["image", "inspect"]:
            ref = args[-1]
            out = next((i["id"] for i in self.images if f"{i['repo']}:{i['tag']}" == ref), "")
        elif args[1:3] == ["image", "rm"]:
            self.images = [i for i in self.images if f"{i['repo']}:{i['tag']}" != args[-1]]
        elif args[1:3] == ["builder", "prune"]:
            out = "Total:\t0B"
        elif args[1] == "exec":
            sql = args[-1]
            if "-AtX" in args[-2]:
                if "pg_database" in sql:
                    out = "\n".join("\x1f".join(r) for r in self.psql_rows)
                else:
                    out = ""
            else:
                self.executed.append(sql)
        return subprocess.CompletedProcess(args, rc, out, "")


class GitCase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="ayvo-dev-test-"))
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", str(self.tmp)]))
        origin = self.tmp / "origin.git"
        sh("git", "init", "-q", "--bare", "-b", "main", str(origin), cwd=self.tmp)
        self.repo = self.tmp / "repos" / "AyvoOS"
        self.repo.parent.mkdir()
        sh("git", "clone", "-q", str(origin), str(self.repo), cwd=self.tmp)
        (self.repo / ".gitignore").write_text("node_modules/\n.env\nlocal-notes/\n")
        (self.repo / "README").write_text("x\n")
        self.commit("base")
        sh("git", "push", "-q", "origin", "HEAD:main", cwd=self.repo)
        sh("git", "fetch", "-q", "origin", cwd=self.repo)
        self.cfg = Config(repo=self.repo, worktree_root=self.repo.parent, state_dir=self.tmp / "state",
                          deploy_log_dir=self.tmp / "logs", backup_dir=self.tmp / "backups",
                          env_file=self.tmp / "dev-local.env", gh=None)
        (self.tmp / "logs").mkdir()
        (self.tmp / "proc").mkdir()
        self.docker = FakeDocker()
        self.host = Host(self.cfg, run=self.docker, proc_root=str(self.tmp / "proc"))

    def commit(self, msg: str, cwd: Path | None = None, when: str = OLD):
        cwd = cwd or self.repo
        sh("git", "add", "-A", cwd=cwd)
        sh("git", "commit", "-q", "-m", msg, cwd=cwd, env={"GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when})

    def worktree(self, name: str, merged: bool = True, push: bool = True, when: str = OLD) -> Path:
        """A worktree on its own branch with one commit, merged into origin/main if asked."""
        p = self.repo.parent / f"AyvoOS-{name}"
        sh("git", "worktree", "add", "-q", "-b", f"feat/{name}", str(p), "origin/main", cwd=self.repo)
        (p / f"{name}.txt").write_text(name)
        self.commit(name, cwd=p, when=when)
        if push:
            sh("git", "push", "-q", "origin", f"feat/{name}", cwd=p)
        if merged:
            sh("git", "push", "-q", "origin", f"feat/{name}:main", cwd=p)
        sh("git", "fetch", "-q", "origin", cwd=self.repo)
        return p

    def fake_process_in(self, path: Path, pid: str = "4242"):
        d = self.tmp / "proc" / pid
        d.mkdir()
        os.symlink(path, d / "cwd")
