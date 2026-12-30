"""Shared plumbing: configuration, command runner, locks, the registry and the audit log."""

from __future__ import annotations

import contextlib
import datetime as dt
import fcntl
import json
import os
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterator, Sequence


class LifecycleError(Exception):
    """A refusal or failure the CLI reports with exit code 2 (never a traceback)."""


class Busy(LifecycleError):
    """Another lifecycle operation holds the global lock."""


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def iso(t: dt.datetime | None = None) -> str:
    return (t or utcnow()).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(s: str | None) -> dt.datetime | None:
    if not s:
        return None
    try:
        return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


Runner = Callable[[Sequence[str]], "subprocess.CompletedProcess[str]"]


def default_runner(args: Sequence[str], cwd: str | None = None, check: bool = False,
                   timeout: int = 600) -> "subprocess.CompletedProcess[str]":
    return subprocess.run(list(args), cwd=cwd, capture_output=True, text=True, check=check,
                          timeout=timeout)


@dataclass
class Config:
    """Host configuration. Defaults fit the DEV server; every path is overridable (tests)."""

    repo: Path = Path("/opt/ayvo/repos/AyvoOS")
    worktree_root: Path = Path("/opt/ayvo/repos")
    state_dir: Path = Path("/opt/ayvo/state/lifecycle")
    deploy_log_dir: Path = Path("/opt/ayvo/logs")
    backup_dir: Path = Path("/opt/ayvo/backups")
    env_file: Path = Path("/opt/ayvo/secrets/dev-local.env")
    db_container: str = "ayvo-dev-postgres-1"
    image_prefix: str = "ayvo-dev-preview/"
    keep_releases: int = 3
    min_age_days: int = 7
    artifact_min_age_days: int = 14
    db_min_age_hours: int = 24
    build_min_free_gib: float = 10.0
    thresholds: tuple[int, int, int] = (70, 80, 90)
    alert_to: str | None = None
    alert_from: str | None = None
    smtp_host: str | None = None
    smtp_port: int = 587
    auto_apply: bool = False
    gh: str | None = "/opt/ayvo/bin/ayvo-gh"
    never_images: tuple[str, ...] = ("ayvo-night-shift-runner",)
    keep_image_ids: tuple[str, ...] = ()
    never_databases: tuple[str, ...] = ("postgres", "ayvo_dev", "ayvo_e2e")
    extra: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls) -> "Config":
        """Defaults, then /opt/ayvo/lifecycle/config.json (or $AYVO_DEV_CONFIG), then env paths."""
        cfg = cls()
        path = Path(os.environ.get("AYVO_DEV_CONFIG", "/opt/ayvo/lifecycle/config.json"))
        if path.is_file():
            data = json.loads(path.read_text())
            for k, v in data.items():
                if not hasattr(cfg, k):
                    cfg.extra[k] = v
                    continue
                cur = getattr(cfg, k)
                if isinstance(cur, Path):
                    v = Path(v)
                elif isinstance(cur, tuple):
                    v = tuple(v)
                setattr(cfg, k, v)
        for k, attr in (("AYVO_DEV_REPO", "repo"), ("AYVO_DEV_WORKTREE_ROOT", "worktree_root"),
                        ("AYVO_DEV_STATE", "state_dir"), ("AYVO_DEV_DEPLOY_LOGS", "deploy_log_dir"),
                        ("AYVO_DEV_BACKUPS", "backup_dir")):
            if os.environ.get(k):
                setattr(cfg, attr, Path(os.environ[k]))
        return cfg


def actor() -> str:
    """Who acts: $AYVO_DEV_ACTOR (claude|codex|deploy|cron|owner) or the user and parent PID."""
    return os.environ.get("AYVO_DEV_ACTOR") or f"{os.environ.get('USER', '?')}/ppid={os.getppid()}"


class Audit:
    """Append-only JSON lines; one line per decision (planned, done, refused, failed)."""

    def __init__(self, cfg: Config, command: str, dry_run: bool):
        self.path = cfg.state_dir / "audit.jsonl"
        self.command = command
        self.dry_run = dry_run

    def write(self, action: str, target: str, result: str, **details: Any) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        line = json.dumps({"ts": iso(), "actor": actor(), "command": self.command,
                           "dry_run": self.dry_run, "action": action, "target": target,
                           "result": result, **details}, ensure_ascii=False, sort_keys=True)
        fd = os.open(self.path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        try:
            os.write(fd, (line + "\n").encode())
        finally:
            os.close(fd)


@contextlib.contextmanager
def global_lock(cfg: Config, wait: bool = False) -> Iterator[None]:
    """One destructive lifecycle operation at a time (cleanups never overlap each other)."""
    cfg.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(cfg.state_dir / "lifecycle.lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        except BlockingIOError:
            raise Busy("another ayvo-dev operation is running (lock held): nothing done")
        if deployment_running(cfg):
            raise Busy("a DEV deployment is running (its lock is held): nothing done, try later")
        yield
    finally:
        os.close(fd)


class Registry:
    """Worktree records in state_dir/registry.json, changed only under its own file lock."""

    def __init__(self, cfg: Config):
        self.path = cfg.state_dir / "registry.json"
        self.lock_path = cfg.state_dir / "registry.lock"
        cfg.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)

    def read(self) -> dict[str, dict[str, Any]]:
        if not self.path.is_file():
            return {}
        try:
            return json.loads(self.path.read_text()).get("worktrees", {})
        except ValueError:
            # Never silently start over: keep the damaged file and stop (a person looks at it).
            keep = self.path.with_name(f"registry.corrupt-{utcnow():%Y%m%dT%H%M%SZ}.json")
            if not keep.exists():
                keep.write_bytes(self.path.read_bytes())
            raise LifecycleError(f"the registry {self.path} is not valid JSON (copy kept in {keep}): "
                                 "nothing done; restore it from the copy or the audit log")

    @contextlib.contextmanager
    def edit(self) -> Iterator[dict[str, dict[str, Any]]]:
        fd = os.open(self.lock_path, os.O_RDWR | os.O_CREAT, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            data = self.read()
            yield data
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"version": 1, "worktrees": data}, indent=1, sort_keys=True))
            os.chmod(tmp, 0o600)
            os.replace(tmp, self.path)
        finally:
            os.close(fd)


SLUG = re.compile(r"^[a-z0-9][a-z0-9.-]{1,60}$")
OWNERS = ("claude", "codex", "deploy", "night-shift", "owner", "unknown")
STATES = ("ACTIVE", "RECORDED", "DONE", "DEPLOY_KEEP", "UNMANAGED", "REMOVED")


def deployment_running(cfg: Config) -> bool:
    """True while a DEV deployment holds its lock (deploy-*-dev.sh): cleanups wait for it."""
    path = cfg.deploy_log_dir / ".deploy-dev-preview.lock"
    if not path.exists():
        return False
    fd = os.open(path, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
        fcntl.flock(fd, fcntl.LOCK_UN)
        return False
    except BlockingIOError:
        return True
    finally:
        os.close(fd)


def rotate_if_large(path: Path, max_bytes: int = 5 * 1024 ** 2, keep: int = 3) -> None:
    """The tool's own logs never fill the disk: rotate at max_bytes, keep `keep` older files."""
    try:
        if not path.is_file() or path.stat().st_size < max_bytes:
            return
    except OSError:
        return
    for i in range(keep, 0, -1):
        src = path.with_name(f"{path.name}.{i - 1}") if i > 1 else path
        dst = path.with_name(f"{path.name}.{i}")
        if src.exists():
            os.replace(src, dst)


def dir_bytes(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.lstat(os.path.join(root, f)).st_size
            except OSError:
                pass
    return total


def gib(n_bytes: float) -> str:
    return f"{n_bytes / 1024 ** 3:.1f} GiB"
