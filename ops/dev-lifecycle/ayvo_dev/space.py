"""Free space before heavy work: a build or deployment stops instead of filling the disk."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

from .core import Config, LifecycleError


class SpaceError(LifecycleError):
    exit_code = 3


def usage(path: Path) -> dict[str, float]:
    du = shutil.disk_usage(path)
    st = os.statvfs(path)
    inodes = (1 - st.f_favail / st.f_files) * 100 if st.f_files else 0.0
    return {"total": du.total, "free": du.free, "used_pct": (du.total - du.free) / du.total * 100,
            "inodes_pct": inodes}


def check(cfg: Config, need_gib: float | None = None, path: Path | None = None) -> dict[str, float]:
    """Refuse when the disk is at the critical threshold or has less than `need_gib` free."""
    u = usage(path or cfg.worktree_root)
    need = cfg.build_min_free_gib if need_gib is None else need_gib
    free_gib = u["free"] / 1024 ** 3
    critical = cfg.thresholds[2]
    if u["used_pct"] >= critical:
        raise SpaceError(f"disk {u['used_pct']:.0f} % used (critical ≥ {critical} %): builds and "
                         f"deployments are blocked; run `ayvo-dev maintain` (dry run) and free space first")
    if u["inodes_pct"] >= critical:
        raise SpaceError(f"inodes {u['inodes_pct']:.0f} % used (critical ≥ {critical} %): blocked")
    if free_gib < need:
        raise SpaceError(f"only {free_gib:.1f} GiB free, {need:.1f} GiB needed: nothing started")
    return u
