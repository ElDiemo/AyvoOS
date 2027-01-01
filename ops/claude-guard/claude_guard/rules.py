"""Deterministic rules of the AYVO Claude Code guard (audit phase 1, owner GO 2026-12-30).

Pure functions: given a tool call (name + input) they return None (allowed) or a reason (blocked).
No model, no network. The hook entry point (`guard.py`) turns a reason into exit code 2, which
Claude Code treats as a blocked tool call and shows to the model.

Scope: what must never happen from an agent session on the DEV server, whatever the model believes
it was told: reading secrets, destructive database or volume operations outside test databases,
force-pushing or pushing to main, merging outside `ayvo-gh`, publishing secrets or internal data to
the public repository, production deployment, and editing CI or system configuration without the
owner's root-owned approval file. Anything else stays with the normal permission rules.

Defence in depth against mistakes, not a sandbox: shell text is analysed statically. CI, the `main`
ruleset and `ayvo-gh` stay the authoritative barriers (INSTALL.md "Limits").
"""

from __future__ import annotations

import fnmatch
import os
import re
import shlex
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

SECRETS_DIR = "/opt/ayvo/secrets"

# Test database / role names: the single source is ops/dev-lifecycle (doc 075); kept in sync by a
# unit test that compares both patterns.
TEST_DB = re.compile(r"^ayvo_(test_[0-9a-f]{12}|t_[a-z0-9_]+|e2e_[a-z0-9_]+|fin[a-z]*_[0-9a-f]{10,12})$")
TEST_ROLE = re.compile(r"^ayvo_(core_test_[0-9a-f]{12}|fin[a-z]*_[0-9a-f]{10,12}(_owner)?|t_[a-z0-9_]+)$")

SECRET_FILE = re.compile(
    r"(^|/)(\.env(\.[^/]*)?|[^/]*\.pem|[^/]*\.p12|[^/]*\.key|\.credentials\.json|credentials\.json|"
    r"id_(rsa|ed25519|ecdsa)[^/]*|\.git-credentials|\.netrc|\.pgpass|hosts\.yml|\.dockercfg)$"
)
NOT_SECRET_FILE = re.compile(
    r"(^|/)(\.env(\.[^/]*)?\.example|[^/]*(public|cert|chain|ca)[^/]*\.pem|[^/]*\.pub)$"
)
TEST_PATH = re.compile(r"(^|/)(test|tests|__tests__|fixtures|e2e)/")
CI_PATH = re.compile(r"(^|[/'\"`\s])\.github/(workflows|actions)/")

# Programs that only look at metadata (never print contents).
METADATA_ONLY = {"ls", "test", "[", "stat", "du", "realpath", "dirname", "basename", "mkdir", "echo", "printf"}
INTERPRETERS = {"python", "python3", "node", "perl", "ruby", "php"}
SHELLS = {"bash", "sh", "zsh", "dash"}
ASSIGN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
# Code that opens or reads a file under the secrets directory (a mere mention in text is fine).
SECRET_READ = re.compile(
    r"(open|read_text|read_bytes|readFileSync|readFile|load_dotenv|dotenv|cat|source|Path)\s*\(?\s*[\"'`]?"
    + re.escape(SECRETS_DIR)
)
SECRET_NAME = re.compile(r"(?i)(pass|secret|token|key|credential|private|auth)")

# Secret-looking content (for writes, commits and public texts).
SECRET_PATTERNS = [
    ("private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("AWS access key", re.compile(r"\b(AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub token", re.compile(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b")),
    ("Anthropic key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("generic API key", re.compile(r"\bsk-[A-Za-z0-9]{32,}\b")),
    ("Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("password assignment",
     re.compile(r"(?i)\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['\"]?[A-Za-z0-9/+_\-]{16,}")),
    ("connection string with password", re.compile(r"\b(postgres(ql)?|redis|mysql)://[^:\s/]+:[^@\s]{6,}@")),
]
# Internal infrastructure that must not reach the public repository.
INTERNAL_PATTERNS = [
    ("tailnet address", re.compile(r"(?<![\d.])100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.\d{1,3}\.\d{1,3}(?![\d.])")),
    ("private network address",
     re.compile(r"(?<![\d.])(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})(?![\d.])")),
    ("secrets path", re.compile(re.escape(SECRETS_DIR) + r"/\S+")),
]

DESTRUCTIVE_SQL = re.compile(
    r"(?i)\b(drop\s+(database|schema|table|role|user|owned)\b|truncate\b|alter\s+table\s+\S+\s+drop\b)"
)
DELETE_FROM = re.compile(r"(?i)\bdelete\s+from\b")
WHERE = re.compile(r"(?i)\bwhere\b")


@dataclass
class Context:
    """Server-side state the rules may consult (injected in tests)."""

    approvals_dir: Path = Path("/etc/ayvo/claude-guard/approvals")
    denylist_file: Path = Path("/etc/ayvo/claude-guard/public-denylist.txt")
    cwd: str = field(default_factory=os.getcwd)
    # (all_changes, repo_dir) -> unified diff of what the commit will contain
    staged_diff: Callable[[bool, str], str] | None = None

    def approved(self, name: str) -> bool:
        """A root-owned approval file the owner creates for one consented change (e.g. ci-edit)."""
        try:
            st = (self.approvals_dir / name).stat()
        except OSError:
            return False
        return st.st_uid == 0 and not (st.st_mode & 0o022)

    def denylist(self) -> list[str]:
        try:
            lines = self.denylist_file.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        return [l.strip() for l in lines if l.strip() and not l.lstrip().startswith("#")]


# --- parsing ------------------------------------------------------------------------------------

HEREDOC = re.compile(r"<<-?\s*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n(.*?)\n[ \t]*\2[ \t]*(?=\n|$)", re.S)


def split_heredocs(command: str) -> tuple[str, list[tuple[str, str]]]:
    """Remove here-document bodies (data, not commands); return (command, [(line, body)])."""
    docs = []

    def repl(m: re.Match) -> str:
        start = command.rfind("\n", 0, m.start()) + 1
        docs.append((command[start:m.start()], m.group(3)))
        return m.group(0).split("\n", 1)[0] + "\n"

    return HEREDOC.sub(repl, command), docs


def _segments(command: str) -> list[list[str]]:
    """Split one line into simple commands at ; & | ( ), respecting quotes. Redirections stay."""
    lex = shlex.shlex(command, posix=True, punctuation_chars=True)
    lex.whitespace_split = True
    lex.commenters = ""
    out, cur = [], []
    try:
        for tok in lex:
            if tok and all(ch in "();&|<>" for ch in tok) and not set(tok) <= {"<", ">"}:
                # separators; a pure redirection operator (<, >, >>, <<<) stays inside the segment
                if cur:
                    out.append(cur)
                cur = []
                if "<" in tok and ">" not in tok:  # "(<" of $(<file): keep the redirection
                    cur.append("<")
            else:
                cur.append(tok)
    except ValueError:
        # Unbalanced quotes (e.g. an apostrophe in a title): split at separators, then on spaces.
        return [p.split() for p in re.split(r"\|\||&&|[|;&()]", command) if p.split()]
    if cur:
        out.append(cur)
    return out


def all_segments(command: str) -> list[list[str]]:
    segs = []
    for line in command.split("\n"):
        segs.extend(_segments(line))
    return segs


def _program(tokens: list[str]) -> tuple[str, list[str]]:
    """Skip env assignments, redirections and wrappers to the real program and its arguments."""
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if ASSIGN.match(t):
            i += 1
            continue
        if set(t) <= {"<", ">", "&", "1", "2"} and any(c in t for c in "<>"):
            i += 2  # redirection + target before the program
            continue
        base = os.path.basename(t)
        if base in {"env", "nice", "nohup", "time", "command", "exec", "busybox", "stdbuf"}:
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 1
            continue
        if base == "timeout":
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 1
            i += 1  # the duration
            continue
        if base == "xargs":
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 2 if tokens[i] in ("-a", "-I", "-n", "-P", "-d", "-L", "-s", "-E") else 1
            continue
        return base, tokens[i + 1:]
    return "", []


def _substitutions(command: str) -> list[str]:
    """Inner commands of $(...) (balanced) and `...`, wherever they appear (quotes included)."""
    out, i = [], 0
    while True:
        j = command.find("$(", i)
        if j < 0:
            break
        depth, k = 1, j + 2
        while k < len(command) and depth:
            depth += {"(": 1, ")": -1}.get(command[k], 0)
            k += 1
        inner = command[j + 2:k - 1]
        if inner.startswith("<"):
            inner = "cat " + inner[1:]  # $(<file) reads the file
        out.append(inner)
        i = j + 2
    out += re.findall(r"`([^`]+)`", command)
    return out


def _git(args: list[str]) -> tuple[str, list[str]]:
    """git's subcommand after its global options (-C dir, -c k=v, --git-dir=…, --no-pager, …)."""
    i = 0
    while i < len(args):
        a = args[i]
        if a in ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"):
            i += 2
        elif a.startswith("-"):
            i += 1
        else:
            return a, args[i + 1:]
    return "", []


def _norm(path: str, cwd: str) -> str:
    p = os.path.expanduser(path)
    if not os.path.isabs(p):
        p = os.path.join(cwd, p)
    return os.path.normpath(p)


def _expand(val: str, assigned: dict) -> str:
    def sub(m: re.Match) -> str:
        name = m.group(1) or m.group(2)
        if name in assigned:
            return assigned[name]
        if name == "HOME":
            return os.path.expanduser("~")
        return m.group(0)

    return re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)", sub, val.strip("\"'"))


def _hits_secrets_dir(token: str, cwd: str) -> bool:
    """A token that is or matches (as a glob) a path inside the secrets directory."""
    if not token or token.startswith("-") and "=" not in token:
        return False
    val = token.split("=", 1)[1] if token.startswith("-") else token
    if not ("/" in val or val.startswith("~") or val in (".", "..") or cwd.startswith(SECRETS_DIR)):
        return False
    p = _norm(val, cwd)
    if p == SECRETS_DIR or p.startswith(SECRETS_DIR + "/"):
        return True
    if any(c in val for c in "*?["):
        parts = p.split("/")
        for n in range(2, len(parts) + 1):
            if fnmatch.fnmatch(SECRETS_DIR, "/".join(parts[:n])):
                return True
    return False


def _is_secret_file(path: str, cwd: str, allow_tests: bool = False) -> bool:
    p = _norm(path, cwd)
    if p == SECRETS_DIR or p.startswith(SECRETS_DIR + "/"):
        return True
    if not SECRET_FILE.search(p) or NOT_SECRET_FILE.search(p):
        return False
    return not (allow_tests and TEST_PATH.search(p))


def scan_text(text: str, ctx: Context, internal: bool) -> str | None:
    """Secret-looking content; with `internal`, also internal details (public GitHub texts only).

    File writes and commits use only the unambiguous secret formats: a "password = …" heuristic
    there would block ordinary test fixtures."""
    for name, rx in SECRET_PATTERNS:
        if not internal and name == "password assignment":
            continue
        if rx.search(text):
            return f"looks like a secret ({name})"
    if internal:
        for name, rx in INTERNAL_PATTERNS:
            if rx.search(text):
                return f"internal detail ({name})"
        low = text.lower()
        for term in ctx.denylist():
            if term.lower() in low:
                return "a term on the private denylist (internal or confidential)"
    return None


def scan_diff(diff: str, ctx: Context) -> str | None:
    """Added lines of a unified diff, skipping test and fixture files (fake keys live there)."""
    path, added = "", []
    for line in diff.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else line[4:]
        elif line.startswith("+") and not TEST_PATH.search(path):
            added.append(line[1:])
    return scan_text("\n".join(added), ctx, internal=False)


def _clean_sql(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    return re.sub(r"--[^\n]*", " ", text)


def _destructive_sql(text: str) -> str | None:
    text = _clean_sql(text)
    m = DESTRUCTIVE_SQL.search(text)
    if m:
        return m.group(1).split()[0].upper()
    for stmt in re.split(r";", text):
        if DELETE_FROM.search(stmt) and not WHERE.search(stmt):
            return "DELETE"
    return None


def _sql_targets_only_tests(text: str, dbs: list[str]) -> bool:
    """True when every database / role the statement names, and the connected one, is a test name."""
    text = _clean_sql(text)
    names = []
    for lst in re.findall(r"(?i)\b(?:database|role|user)\s+(?:if\s+exists\s+)?([\"a-z0-9_,\s]+?)(?:;|\bwith\b|\bcascade\b|$|')", text):
        names += [n.strip().strip('"') for n in lst.split(",") if n.strip()]
    dbs = list(dbs) + re.findall(r"\\(?:c|connect)\s+\"?([A-Za-z0-9_]+)", text)
    table_level = re.search(
        r"(?i)\b(truncate|drop\s+(table|schema|owned)|alter\s+table|delete\s+from)\b", text
    )
    if table_level:
        return bool(dbs) and all(TEST_DB.match(d) for d in dbs)
    return bool(names) and all(TEST_DB.match(n) or TEST_ROLE.match(n) for n in names)


# --- rules ----------------------------------------------------------------------------------------


def check_file_tool(tool: str, tin: dict, ctx: Context) -> str | None:
    path = tin.get("file_path") or tin.get("notebook_path") or ""
    if tool in {"Read", "Edit", "Write", "MultiEdit", "NotebookEdit"} and path:
        if _is_secret_file(path, ctx.cwd, allow_tests=(tool == "Read")):
            return f"{tool} of a secret file is not allowed ({os.path.basename(path)})"
    if tool in {"Grep", "Glob"}:
        target = _norm(tin.get("path") or ctx.cwd, ctx.cwd)
        if target == SECRETS_DIR or target.startswith(SECRETS_DIR + "/") or _hits_secrets_dir(
            str(tin.get("pattern", "")) if tool == "Glob" else "", ctx.cwd
        ):
            return "searching the secrets directory is not allowed"
    if tool in {"Edit", "Write", "MultiEdit", "NotebookEdit"} and path:
        p = _norm(path, ctx.cwd)
        if CI_PATH.search(p) and not ctx.approved("ci-edit"):
            return "CI workflows and actions change only with the owner's consent (approval file ci-edit missing)"
        if p.startswith("/etc/"):
            return "system configuration is not edited from an agent session"
        if not TEST_PATH.search(p):
            content = tin.get("content") or tin.get("new_string") or tin.get("new_source") or ""
            if tool == "MultiEdit":
                content = "\n".join(e.get("new_string", "") for e in tin.get("edits") or [])
            if isinstance(content, str) and content:
                hit = scan_text(content, ctx, internal=False)
                if hit:
                    return f"refusing to write content that {hit}"
    return None


def check_bash(command: str, ctx: Context, depth: int = 0) -> str | None:
    if depth > 3:
        return "nested shell too deep to check"
    command, heredocs = split_heredocs(command)
    for inner in _substitutions(command):
        hit = check_bash(inner, ctx, depth + 1)
        if hit:
            return hit
    segs = all_segments(command)
    assigned = dict(re.findall(r"(?:^|[\s;&|(])([A-Za-z_][A-Za-z0-9_]*)=([^\s;&|)]+)", command))
    cwd = ctx.cwd

    # Here-documents: data, except when a shell, interpreter or psql reads them.
    for line, body in heredocs:
        lsegs = _segments(line)
        prog, args = _program(lsegs[-1]) if lsegs else ("", [])
        is_psql = prog == "psql" or "psql" in (lsegs[-1] if lsegs else [])
        if (prog in INTERPRETERS or prog in SHELLS or is_psql) and SECRET_READ.search(body):
            return "a script reading from the secrets directory is not run from an agent session"
        if prog in SHELLS:
            hit = check_bash(body, ctx, depth + 1)
            if hit:
                return hit
        if is_psql:
            kind = _destructive_sql(body)
            if kind and not _sql_targets_only_tests(body, _psql_dbs(lsegs[-1])):
                return f"destructive SQL ({kind}) only on test databases"
        if (prog in INTERPRETERS or prog in SHELLS) and CI_PATH.search(body) and re.search(
            r"(write_text|open\([^)]*['\"][wa]|writeFileSync|>\s*\S*\.github/)", body
        ) and not ctx.approved("ci-edit"):
            return "CI workflows and actions change only with the owner's consent (approval file ci-edit missing)"

    for toks in segs:
        prog, args = _program(toks)
        if os.path.basename(toks[0]) == "env" and not prog:
            return "printing the whole environment is not allowed (it may hold secrets)"

        # 1. Secrets: any token naming the secrets directory, for any program but metadata ones
        if prog in ("cd", "pushd"):
            target = _expand(args[0], assigned) if args and args[0] != "-" else os.path.expanduser("~")
            cwd = _norm(target, cwd)
            if cwd == SECRETS_DIR or cwd.startswith(SECRETS_DIR + "/"):
                return "changing into the secrets directory is not allowed"
            continue
        # echo/printf only print a path, unless it is piped on (e.g. into xargs cat)
        piped = prog in {"echo", "printf"} and "|" in command
        if prog not in METADATA_ONLY or piped:
            for i, t in enumerate(toks):
                if ASSIGN.match(t):
                    continue  # VAR=/opt/ayvo/secrets/…: the path is passed on, never printed
                if t.startswith("--env-file") or (i > 0 and toks[i - 1] == "--env-file"):
                    continue  # docker --env-file passes values into a container, never prints them
                if _hits_secrets_dir(_expand(t, assigned), cwd):
                    return "reading or copying from the secrets directory is not allowed"
        # credential and key files anywhere (except test fixtures)
        if prog not in METADATA_ONLY and prog not in {"git", "ayvo-gh", "gh", "chmod", "rm", "touch"}:
            for i, a in enumerate(args):
                if a.startswith("-") or ASSIGN.match(a) or "://" in a:
                    continue
                if i > 0 and args[i - 1] in ("--env-file", "-name", "-iname", "-path", "-ipath", "--include", "--exclude"):
                    continue
                if _is_secret_file(_expand(a, assigned), cwd, allow_tests=True):
                    return f"reading or copying a secret file is not allowed ({os.path.basename(a)})"
        if prog in SHELLS and "-c" in args:
            i = args.index("-c")
            hit = check_bash(args[i + 1], ctx, depth + 1) if i + 1 < len(args) else None
            if hit:
                return hit
        if prog in INTERPRETERS and any(SECRET_READ.search(a) for a in args):
            return "a script reading from the secrets directory is not run from an agent session"
        if (prog == "printenv" and (not args or any(SECRET_NAME.search(a) for a in args))) or (
            prog == "set" and not args
        ):
            return "printing the whole environment (or a secret variable) is not allowed"
        if prog == "docker" and args[:1] == ["inspect"] and not any(
            a in ("-f", "--format") or a.startswith("--format=") for a in args
        ):
            return "docker inspect without --format prints container environment (secrets)"
        if prog == "docker" and "compose" in args[:1] and "config" in args and not any(a in ("-q", "--quiet") for a in args):
            return "docker compose config prints the interpolated secrets (use --quiet to validate)"
        compose_run = prog == "docker" and args[:1] == ["compose"] and any(a in ("exec", "run") for a in args)
        if (prog == "docker" and args[:1] == ["exec"]) or compose_run:
            start = args.index("exec") if "exec" in args else args.index("run")
            rest, skip = [], False
            for a in args[start + 1:]:
                if skip:
                    skip = False
                elif a in ("-e", "--env", "-u", "--user", "-w", "--workdir", "--env-file", "-f", "--file", "-p", "--project-name"):
                    skip = True
                elif not a.startswith("-"):
                    rest.append(a)
            inner = os.path.basename(rest[1]) if len(rest) >= 2 else ""
            if (inner == "env" and len(rest) == 2) or (
                inner == "printenv" and (len(rest) == 2 or any(SECRET_NAME.search(a) for a in rest[2:]))
            ):
                return "printing a container's environment (or a secret variable) is not allowed"

        # 2. Production
        if prog == "sudo":
            return "sudo is run by the owner, never from an agent session"
        if prog in {"ssh", "scp", "sftp", "rsync"}:
            hosts, skip = [], False
            for a in args:
                if skip:
                    skip = False
                    continue
                if a in ("-p", "-i", "-l", "-o", "-F", "-J", "-L", "-R", "-D", "-c", "-m", "-b", "-e", "-E", "-I", "-O", "-Q", "-S", "-W", "-w", "-P"):
                    skip = True
                    continue
                if not a.startswith("-"):
                    hosts.append(a)
            hosts = hosts[:2]
            if any(re.search(r"(^|[@.\-])prod([.\-:]|$)", h.lower()) for h in hosts):
                return "no access to PROD from an agent session"
        if prog == "deploy-prod.sh" or (prog in SHELLS and args[:1] and args[0].endswith("deploy-prod.sh")):
            return "PROD deployment runs only by the owner (or a future approved wrapper)"

        # 3. Git and GitHub
        if prog == "git":
            sub, rest = _git(args)
            if sub == "push":
                if any(re.search(r"(^|:)(refs/heads/)?(main|master)$", a) for a in rest if not a.startswith("-")):
                    return "never push to main; push a working branch and open a PR"
                if any(a in ("-f", "--force", "--mirror", "--delete", "-d", "--prune", "--all") or
                       re.match(r"^-[a-zA-Z]*[fd][a-zA-Z]*$", a) or
                       (a.startswith("--force") and not a.startswith("--force-with-lease")) or
                       (not a.startswith("-") and (a.startswith("+") or a.startswith(":"))) for a in rest):
                    return "force-push, mirror or remote deletion is not allowed (--force-with-lease on a working branch is)"
            if sub == "commit" and ctx.staged_diff:
                all_changes = any(a in ("-a", "--all") or (re.match(r"^-[a-zA-Z]*a", a) and not a.startswith("--")) for a in rest)
                gdir = next((args[i + 1] for i, a in enumerate(args[:-1]) if a == "-C"), None)
                hit = scan_diff(ctx.staged_diff(all_changes, _norm(_expand(gdir, assigned), cwd) if gdir else cwd), ctx)
                if hit:
                    return f"the change to commit {hit}; remove it before committing"
            if sub in ("checkout", "restore", "apply", "am", "cherry-pick") and any(_ci_target(a, cwd) for a in rest) \
                    and not ctx.approved("ci-edit"):
                return "CI workflows and actions change only with the owner's consent (approval file ci-edit missing)"
        if prog == "gh":
            joined = " ".join(args)
            method = next((args[i + 1].upper() for i, a in enumerate(args[:-1]) if a in ("-X", "--method")), "")
            if args[:2] == ["pr", "merge"] or (args[:1] == ["api"] and "/merge" in joined and method in ("PUT", "POST")) \
                    or re.search(r"mergePullRequest|enablePullRequestAutoMerge", joined):
                return "merge only through ayvo-gh with the owner's per-PR authorization"
            if args[:1] == ["repo"] and args[1:2] in (["edit"], ["delete"]):
                return "repository settings change only with the owner"
        if prog == "ayvo-gh" and re.search(r"mergePullRequest|enablePullRequestAutoMerge", " ".join(args)):
            return "merge only through `ayvo-gh pr merge` with the owner's per-PR authorization"

        # 4. Destructive database and volumes
        if prog == "psql" or (prog == "docker" and "psql" in toks):
            sql = " ".join(t for t in toks if " " in t or ";" in t or DESTRUCTIVE_SQL.search(_clean_sql(t)) or DELETE_FROM.search(t))
            # statements piped in (echo … | psql) belong to this psql
            sql += "\n" + "\n".join(" ".join(o) for o in segs if o and _program(o)[0] in {"echo", "printf", "cat"})
            for flag in ("-f", "--file"):
                if flag in toks and toks.index(flag) + 1 < len(toks):
                    try:
                        sql += "\n" + Path(_norm(toks[toks.index(flag) + 1], cwd)).read_text(errors="replace")
                    except OSError:
                        return "psql -f with a file that cannot be checked"
            if "<" in toks and toks.index("<") + 1 < len(toks):
                try:
                    sql += "\n" + Path(_norm(toks[toks.index("<") + 1], cwd)).read_text(errors="replace")
                except OSError:
                    return "psql input file that cannot be checked"
            kind = _destructive_sql(sql)
            if kind and not _sql_targets_only_tests(sql, _psql_dbs(toks)):
                return f"destructive SQL ({kind}) only on test databases"
        if prog == "dropdb":
            names = [a for a in args if not a.startswith("-")]
            if not names or not all(TEST_DB.match(n) for n in names):
                return "dropdb only on test databases"
        if prog in {"npx", "pnpm", "prisma", "yarn"} and "prisma" in (prog, *args[:3]):
            joined = " ".join(args)
            if re.search(r"\bmigrate\s+reset\b", joined) or re.search(r"\bdb\s+push\b.*--(force-reset|accept-data-loss)", joined):
                return "prisma reset / data-loss push needs the owner's approval (destructive)"
        if prog == "docker":
            joined = " ".join(args)
            if re.match(r"volume\s+(rm|prune)\b", joined) or (args[:2] == ["system", "prune"] and "--volumes" in args) \
                    or (args[:1] == ["compose"] and "down" in args and ("-v" in args or "--volumes" in args)):
                return "removing Docker volumes needs the owner's approval (destructive)"

        # 5. CI edits through the shell
        if not ctx.approved("ci-edit") and any(_ci_target(t.split("=", 1)[-1], cwd) for t in toks):
            writes = (prog == "git" and _git(args)[0] == "mv") or prog in {"tee", "cp", "mv", "rm", "install", "truncate", "patch", "ln", "touch", "rsync", "dd", "unzip", "tar"} or \
                (prog in {"sed", "perl"} and any(re.match(r"^-[a-zA-Z]*i", a) or a == "--in-place" for a in args)) or \
                (prog in INTERPRETERS and re.search(r"(write_text|open\([^)]*['\"][wa]|writeFileSync)", " ".join(args))) or \
                any(t in (">", ">>") and i + 1 < len(toks) and _ci_target(toks[i + 1], cwd) for i, t in enumerate(toks))
            if writes:
                return "CI workflows and actions change only with the owner's consent (approval file ci-edit missing)"

    # 6. Public texts
    return _public_text(segs, ctx, assigned)


def _ci_target(token: str, cwd: str) -> bool:
    if not token or token.startswith("-") or "://" in token:
        return False
    p = _norm(token, cwd)
    return bool(CI_PATH.search(p + "/")) or p.endswith("/.github") or "/.github/" in p + "/" and (
        "/.github/workflows" in p or "/.github/actions" in p or p.endswith("/.github"))


def _psql_dbs(toks: list[str]) -> list[str]:
    dbs = []
    for i, t in enumerate(toks):
        if t in ("-d", "--dbname") and i + 1 < len(toks):
            dbs.append(toks[i + 1])
        elif t.startswith("--dbname="):
            dbs.append(t.split("=", 1)[1])
        m = re.search(r"postgres(?:ql)?://[^/\s]+/([A-Za-z0-9_]+)", t)
        if m:
            dbs.append(m.group(1))
    return [d.strip("\"'") for d in dbs]


def _public_text(segs: list[list[str]], ctx: Context, assigned: dict) -> str | None:
    """Texts that become public on GitHub: PR / issue bodies, comments, reviews, release notes."""
    for toks in segs:
        prog, args = _program(toks)
        if prog not in {"gh", "ayvo-gh"}:
            continue
        publishing = (args[:1] in (["pr"], ["issue"], ["release"]) and
                      args[1:2] in (["create"], ["edit"], ["comment"], ["review"])) or args[:1] == ["api"]
        if not publishing:
            continue
        texts, files = [], []
        for i, a in enumerate(args):
            nxt = args[i + 1] if i + 1 < len(args) else None
            if a in ("--body", "-b", "--title", "-t", "--notes") and nxt is not None:
                texts.append(nxt)
            elif a.startswith(("--body=", "--title=", "--notes=")):
                texts.append(a.split("=", 1)[1])
            elif a in ("-f", "--field", "-F", "--raw-field") and nxt is not None and args[:1] == ["api"]:
                val = nxt.split("=", 1)[1] if "=" in nxt else nxt
                (files if a in ("-F", "--field") and val.startswith("@") else texts).append(val.lstrip("@") if val.startswith("@") else val)
            elif a == "-F" and args[:1] in (["pr"], ["issue"], ["release"]) and nxt is not None:
                files.append(nxt)
            elif re.match(r"^-[fF][A-Za-z_]+=", a):
                val = a[2:].split("=", 1)[1]
                (files if a[1] == "F" and val.startswith("@") else texts).append(val.lstrip("@"))
            elif a in ("--body-file", "--notes-file", "--input") and nxt is not None:
                files.append(nxt)
            elif a.startswith(("--body-file=", "--notes-file=", "--input=")):
                files.append(a.split("=", 1)[1])
        for t in texts:
            if "$(" in t or "`" in t:
                return "public text built by command substitution cannot be checked: write it to a file first"
        for f in files:
            path = _expand(f, assigned)
            try:
                if path == "-" or "$" in path:
                    raise OSError
                texts.append(Path(_norm(path, ctx.cwd)).read_text(encoding="utf-8", errors="replace"))
            except OSError:
                return (f"public text file {f} must exist before publishing so it can be checked: "
                        "write it in one call, publish it in the next")
        for t in texts:
            hit = scan_text(t, ctx, internal=True)
            if hit:
                return f"public GitHub text contains {hit}; the repository is public"
    return None


def staged_diff_in(default_cwd: str) -> Callable[[bool, str], str]:
    def run(all_changes: bool, cwd: str = "") -> str:
        cmd = ["git", "diff", "--no-color", "-U0"] + (["HEAD"] if all_changes else ["--cached"])
        try:
            return subprocess.run(cmd, cwd=cwd or default_cwd, capture_output=True, text=True, timeout=20).stdout
        except (OSError, subprocess.SubprocessError):
            return ""
    return run


def evaluate(event: dict, ctx: Context) -> str | None:
    tool = event.get("tool_name", "")
    tin = event.get("tool_input") or {}
    if tool == "Bash":
        return check_bash(str(tin.get("command", "")), ctx)
    return check_file_tool(tool, tin, ctx)
