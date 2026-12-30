"""Host monitoring with alerts on change (disk, inodes, CPU, RAM, swap, Docker, services, hygiene).

`check` (every 5 minutes) is cheap; `report` (daily) adds the slow checks (updates, pull requests,
test databases, worktree audit) and always sends a summary. An alert is sent only when a problem
appears, gets worse or is resolved — never the same message every 5 minutes.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable

from .core import Config, default_runner, iso, parse_iso, utcnow
from .space import usage

LEVELS = ["OK", "INFO", "WARN", "HIGH", "CRITICAL"]


def _meminfo() -> dict[str, int]:
    out = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        k, _, v = line.partition(":")
        out[k] = int(v.split()[0]) * 1024
    return out


def collect(cfg: Config, run: Callable[..., Any] = default_runner, slow: bool = False) -> dict[str, Any]:
    m: dict[str, Any] = {"ts": iso()}
    u = usage(cfg.worktree_root)
    m["disk_pct"], m["inodes_pct"], m["disk_free_gib"] = round(u["used_pct"], 1), round(u["inodes_pct"], 1), round(u["free"] / 1024 ** 3, 1)
    mi = _meminfo()
    m["mem_avail_pct"] = round(mi["MemAvailable"] / mi["MemTotal"] * 100, 1)
    m["swap_pct"] = round((1 - mi["SwapFree"] / mi["SwapTotal"]) * 100, 1) if mi.get("SwapTotal") else 0.0
    m["load_per_cpu"] = round(os.getloadavg()[1] / (os.cpu_count() or 1), 2)
    df = run(["docker", "system", "df", "--format", "{{json .}}"])
    m["docker"] = {}
    for line in df.stdout.splitlines():
        try:
            d = json.loads(line)
            m["docker"][d["Type"]] = {"count": d.get("TotalCount"), "size": d.get("Size"), "reclaimable": d.get("Reclaimable")}
        except (ValueError, KeyError):
            pass
    ps = run(["docker", "ps", "-a", "--format", "{{.Names}}\t{{.Status}}\t{{.Label \"com.docker.compose.project\"}}"])
    m["docker_ok"] = ps.returncode == 0
    m["containers_bad"] = [l.split("\t")[0] for l in ps.stdout.splitlines()
                           if l and l.split("\t")[2:3] and l.split("\t")[2].startswith("ayvo-dev")
                           and ("unhealthy" in l or not l.split("\t")[1].startswith("Up"))]
    wl = run(["git", "-C", str(cfg.repo), "worktree", "list"])
    m["worktrees"] = len(wl.stdout.splitlines())
    reg = cfg.state_dir / "registry.json"
    recs = json.loads(reg.read_text()).get("worktrees", {}) if reg.is_file() else {}
    live = [r for k, r in recs.items() if not k.startswith("removed:") and r.get("state") != "REMOVED"]
    m["worktrees_unmanaged"] = sum(1 for r in live if r.get("state") == "UNMANAGED")
    m["worktrees_decide"] = sum(1 for r in live if r.get("class") == "DECIDE")
    edge = cfg.extra.get("edge_url")
    if edge:
        res = run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "8", *cfg.extra.get("edge_curl_args", []), edge])
        m["edge_http"] = res.stdout.strip() or "000"
    from .core import dir_bytes
    m["backups_gib"] = round(dir_bytes(cfg.backup_dir) / 1024 ** 3, 2) if cfg.backup_dir.is_dir() else 0.0
    m["state_mib"] = round(dir_bytes(cfg.state_dir) / 1024 ** 2, 1) if cfg.state_dir.is_dir() else 0.0
    err = cfg.state_dir / "maintain-error.json"
    m["maintain_error"] = json.loads(err.read_text()).get("error") if err.is_file() else None
    m["reboot_required_since"] = None
    rr = Path("/var/run/reboot-required")
    if rr.exists():
        m["reboot_required_since"] = iso(dt.datetime.fromtimestamp(rr.stat().st_mtime, dt.timezone.utc))
    if slow:
        up = run(["apt", "list", "--upgradable"])
        m["updates"] = max(0, len([l for l in up.stdout.splitlines() if "/" in l]))
        if cfg.gh and os.access(cfg.gh, os.X_OK):
            pr = run([cfg.gh, "pr", "list", "--state", "open", "--limit", "200", "--json", "number,updatedAt,isDraft"], cwd=str(cfg.repo))
            if pr.returncode == 0:
                now = utcnow()
                ages = [(now - parse_iso(p["updatedAt"])).days for p in json.loads(pr.stdout or "[]") if parse_iso(p["updatedAt"])]
                m["prs_open"], m["prs_idle_30d"] = len(ages), sum(1 for a in ages if a >= 30)
        try:
            from .databases import Psql, inventory
            rows = inventory(cfg, Psql(cfg, run))
            m["test_dbs_stale"] = sum(1 for r in rows if not r["why"])
        except Exception as e:  # the test server may be down: reported, not fatal
            m["test_dbs_stale"] = f"unknown ({str(e)[:60]})"
    return m


def evaluate(cfg: Config, m: dict[str, Any]) -> dict[str, tuple[str, str]]:
    """problem key -> (level, text); empty = all fine."""
    w, h, c = cfg.thresholds
    p: dict[str, tuple[str, str]] = {}
    for key, pct, name in (("disk", m["disk_pct"], "disk"), ("inodes", m["inodes_pct"], "inodes")):
        if pct >= c:
            p[key] = ("CRITICAL", f"{name} {pct} % ≥ {c} %: builds and deployments are blocked")
        elif pct >= h:
            p[key] = ("HIGH", f"{name} {pct} % ≥ {h} %: safe reproducible data is being cleaned")
        elif pct >= w:
            p[key] = ("WARN", f"{name} {pct} % ≥ {w} %")
    if m["swap_pct"] >= 75:
        p["swap"] = ("HIGH", f"swap {m['swap_pct']} % used")
    elif m["swap_pct"] >= 50:
        p["swap"] = ("WARN", f"swap {m['swap_pct']} % used")
    if m["mem_avail_pct"] < 10:
        p["memory"] = ("HIGH", f"only {m['mem_avail_pct']} % RAM available")
    if m["load_per_cpu"] >= 2:
        p["cpu"] = ("WARN", f"load {m['load_per_cpu']} per CPU (5-minute average)")
    if not m.get("docker_ok", True):
        p["docker"] = ("CRITICAL", "docker does not answer (containers unknown)")
    if m.get("collect_error"):
        p["monitor"] = ("HIGH", f"monitoring check failed: {m['collect_error']}")
    if m.get("maintain_error"):
        p["maintenance"] = ("HIGH", f"scheduled maintenance failed: {m['maintain_error']}")
    limit = float(cfg.extra.get("backups_warn_gib", 10))
    if m.get("backups_gib", 0) >= limit:
        p["backups"] = ("WARN", f"backups use {m['backups_gib']} GiB (≥ {limit:g}): review the old ones")
    if m.get("state_mib", 0) >= 200:
        p["state"] = ("WARN", f"lifecycle state uses {m['state_mib']} MiB")
    if m["containers_bad"]:
        p["containers"] = ("HIGH", "not running or unhealthy: " + ", ".join(m["containers_bad"]))
    if m.get("edge_http") not in (None, "200"):
        p["edge"] = ("CRITICAL", f"dev edge answers {m['edge_http']}")
    if m["worktrees_unmanaged"]:
        p["worktrees_unmanaged"] = ("WARN", f"{m['worktrees_unmanaged']} worktree(s) not created by ayvo-dev (owner unknown)")
    since = parse_iso(m.get("reboot_required_since"))
    if since and (utcnow() - since).days >= 7:
        p["reboot"] = ("WARN", f"restart required since {m['reboot_required_since'][:10]}")
    if isinstance(m.get("test_dbs_stale"), int) and m["test_dbs_stale"]:
        p["test_dbs"] = ("INFO", f"{m['test_dbs_stale']} stale test database(s) (`ayvo-dev db clean`)")
    if m.get("prs_idle_30d"):
        p["prs"] = ("INFO", f"{m['prs_idle_30d']} open pull request(s) idle ≥ 30 days")
    return p


def send(cfg: Config, subject: str, body: str) -> str:
    """E-mail through the configured relay; without one, the alert is only logged."""
    log = cfg.state_dir / "alerts.log"
    log.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with open(log, "a") as fh:
        fh.write(f"{iso()} {subject}\n{body}\n\n")
    if not (cfg.alert_to and cfg.alert_from and cfg.smtp_host):
        return "logged (no mail relay configured)"
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, cfg.alert_from, cfg.alert_to
    msg.set_content(body)
    try:
        # Like the API's relay use: IPv4 socket (the relay allowlists IPv4), STARTTLS with a
        # verified certificate, no credentials.
        ehlo = cfg.extra.get("smtp_ehlo") or "localhost"
        with smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, local_hostname=ehlo, timeout=20,
                          source_address=("0.0.0.0", 0)) as s:
            ctx = ssl.create_default_context()
            ctx.minimum_version = ssl.TLSVersion.TLSv1_2
            s.starttls(context=ctx)
            s.send_message(msg)
        return "sent"
    except (OSError, smtplib.SMTPException) as e:
        with open(log, "a") as fh:
            fh.write(f"{iso()} MAIL FAILED: {e}\n")
        return f"mail failed: {e}"


MIN_INTERVAL_MIN = 30
MAX_PER_DAY = 12


def _throttled(cfg: Config, problems: dict, new: dict, always: bool) -> bool:
    """At most one mail per 30 minutes (a new CRITICAL always passes) and 12 per day; a held-back
    change is not lost: the state keeps it and the next mail lists every current problem."""
    path = cfg.state_dir / "alert-state.json"
    st = json.loads(path.read_text()) if path.is_file() else {"sent": []}
    now = utcnow()
    sent = [t for t in (parse_iso(x) for x in st.get("sent", [])) if t and (now - t).days < 1]
    critical = any(v[0] == "CRITICAL" for v in new.values())
    held = bool((len(sent) >= MAX_PER_DAY and not critical) or (
        not critical and not always and bool(sent)
        and (now - max(sent)).total_seconds() < MIN_INTERVAL_MIN * 60))
    if held:
        with open(cfg.state_dir / "alerts.log", "a") as fh:
            fh.write(f"{iso()} HELD BACK (rate limit): {', '.join(f'{k} {v[0]}' for k, v in new.items()) or 'resolved'}\n")
        st["pending"] = True
    else:
        sent.append(now)
        st["pending"] = False
    st["sent"] = [iso(t) for t in sent]
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(st))
    os.replace(tmp, path)
    return held


def _safe_collect(cfg: Config, run: Callable[..., Any], slow: bool) -> dict[str, Any]:
    """A failing check is itself an alert, never a silent traceback."""
    try:
        return collect(cfg, run, slow)
    except Exception as e:  # noqa: BLE001 — reported, not hidden
        from .space import usage
        u = usage(cfg.worktree_root)
        return {"ts": iso(), "disk_pct": round(u["used_pct"], 1), "inodes_pct": round(u["inodes_pct"], 1),
                "swap_pct": 0.0, "mem_avail_pct": 100.0, "load_per_cpu": 0.0, "containers_bad": [],
                "worktrees_unmanaged": 0, "reboot_required_since": None,
                "collect_error": f"{type(e).__name__}: {str(e)[:120]}"}


def run_check(cfg: Config, run: Callable[..., Any] = default_runner, slow: bool = False,
              notify: bool = True, always: bool = False) -> tuple[dict[str, Any], dict[str, tuple[str, str]], str]:
    import fcntl
    cfg.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    lockfd = os.open(cfg.state_dir / "health.lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lockfd, fcntl.LOCK_EX)  # health and maintain never write the state at once
        return _run_check(cfg, run, slow, notify, always)
    finally:
        os.close(lockfd)


def _run_check(cfg: Config, run: Callable[..., Any], slow: bool, notify: bool,
               always: bool) -> tuple[dict[str, Any], dict[str, tuple[str, str]], str]:
    from .core import rotate_if_large
    for name, size in (("cron.log", 5), ("alerts.log", 5), ("audit.jsonl", 20)):
        rotate_if_large(cfg.state_dir / name, size * 1024 ** 2)
    m = _safe_collect(cfg, run, slow)
    problems = evaluate(cfg, m)
    state_file = cfg.state_dir / "health.json"
    prev = json.loads(state_file.read_text()).get("problems", {}) if state_file.is_file() else {}
    new = {k: v for k, v in problems.items() if k not in prev or LEVELS.index(v[0]) > LEVELS.index(prev[k][0])}
    gone = [k for k in prev if k not in problems]
    ast = cfg.state_dir / "alert-state.json"
    if not new and not gone and ast.is_file() and json.loads(ast.read_text()).get("pending"):
        new = dict(problems)  # a change held back by the rate limit goes out with the next window
    tmp = state_file.with_suffix(".tmp")
    cfg.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp.write_text(json.dumps({"metrics": m, "problems": problems}, indent=1, ensure_ascii=False))
    os.replace(tmp, state_file)
    sent = ""
    if notify and (new or gone or always) and not _throttled(cfg, problems, new, always):
        worst = max((v[0] for v in problems.values()), key=LEVELS.index, default="OK")
        subject = f"[AYVO DEV] {worst}: " + (", ".join(f"{k} {v[0]}" for k, v in new.items()) or
                                             ("resolved: " + ", ".join(gone) if gone else "daily report"))
        lines = [f"{v[0]:8} {v[1]}" for v in sorted(problems.values(), key=lambda v: -LEVELS.index(v[0]))]
        if gone:
            lines.append("resolved: " + ", ".join(gone))
        body = "\n".join(lines or ["all fine"]) + "\n\n" + json.dumps(m, indent=1, ensure_ascii=False)
        sent = send(cfg, subject, body)
    return m, problems, sent
