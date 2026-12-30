"""Deterministic rules of the AYVO Claude Code guard (audit phase 1, owner GO 2026-12-30).

Pure functions: given a tool call (name + input) they return None (allowed) or a reason (blocked).
No model, no network. The hook entry point (`guard.py`) turns a reason into exit code 2, which
Claude Code treats as a blocked tool call and shows to the model.

Scope: what must never happen from an agent session on the DEV server, whatever the model believes
it was told: reading secrets, destructive database or volume operations outside test databases,
force-pushing or pushing to main, merging outside `ayvo-gh`, publishing secrets or internal data to
the public repository, production deployment, and editing CI or system configuration without the
owner's root-owned approval file. Anything else stays with the normal permission rules.
"""

from __future__ import annotations

import os
import re
import shlex
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

SECRETS_DIR = "/opt/ayvo/secrets"

# Test database / role names: the single source is ops/dev-lifecycle (doc 075); kept in sync by a
# unit test that compares both patterns.
TEST_DB = re.compile(r"^ayvo_(test_[0-9a-f]{12}|t_[a-z0-9_]+|e2e_[a-z0-9_]+|fin[a-z]*_[0-9a-f]{10,12})$")
TEST_ROLE = re.compile(r"^ayvo_(core_test_[0-9a-f]{12}|fin[a-z]*_[0-9a-f]{10,12}(_owner)?|t_[a-z0-9_]+)$")

SECRET_FILE = re.compile(
    r"(^|/)(\.env(\.[^/]*)?|[^/]*\.pem|[^/]*\.p12|[^/]*\.key|\.credentials\.json|credentials\.json|id_(rsa|ed25519|ecdsa)[^/]*)$"
)
NOT_SECRET_FILE = re.compile(r"(^|/)(\.env\.example|[^/]*(public|cert|chain|ca)[^/]*\.pem|[^/]*\.pub)$")

# Commands that print, copy or transfer file contents.
READERS = {
    "cat", "tac", "less", "more", "head", "tail", "grep", "egrep", "fgrep", "rg", "sed", "awk",
    "cut", "sort", "uniq", "strings", "xxd", "od", "hexdump", "base64", "base32", "cp", "mv",
    "rsync", "scp", "tar", "zip", "gzip", "openssl", "python", "python3", "node", "perl", "ruby",
    "jq", "diff", "cmp", "nl", "tee", "dd", "vim", "vi", "nano", "source", ".", "curl",
}
# Code that opens or reads a file under the secrets directory (a mere mention in text is fine).
SECRET_READ = re.compile(
    r"(open|read_text|read_bytes|readFileSync|readFile|load_dotenv|dotenv|cat|source|Path)\s*\(?\s*[\"'`]?"
    + re.escape(SECRETS_DIR)
)
INTERPRETERS = {"python", "python3", "node", "perl", "ruby", "php"}
TEST_PATH = re.compile(r"(^|/)(test|tests|__tests__|fixtures|e2e)/")

# Secret-looking content (for commits and public texts).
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
    ("tailnet address", re.compile(r"\b100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
    ("private network address", re.compile(r"\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b")),
    ("secrets path", re.compile(re.escape(SECRETS_DIR) + r"/\S+")),
]

SECRET_NAME = re.compile(r"(?i)(pass|secret|token|key|credential|private|auth)")
DESTRUCTIVE_SQL = re.compile(
    r"(?i)\b(drop\s+(database|schema|table|role|user|owned)|truncate\b|alter\s+table\s+\S+\s+drop\b|"
    r"delete\s+from\s+[\w.\"]+\s*(;|$|\"|'))"
)
DESTRUCTIVE_TOOLS = [
    (re.compile(r"\bprisma\s+migrate\s+reset\b"), "prisma migrate reset"),
    (re.compile(r"\bprisma\s+db\s+push\b.*--(force-reset|accept-data-loss)"), "prisma db push with data loss"),
    (re.compile(r"\bdocker\s+volume\s+(rm|prune)\b"), "docker volume removal"),
    (re.compile(r"\bdocker\s+system\s+prune\b.*--volumes"), "docker system prune --volumes"),
    (re.compile(r"\bdocker\s+compose\b.*\bdown\b.*(\s-v\b|--volumes)"), "docker compose down with volumes"),
    (re.compile(r"\bdropdb\b"), "dropdb"),
]


@dataclass
class Context:
    """Server-side state the rules may consult (injected in tests)."""

    approvals_dir: Path = Path("/etc/ayvo/claude-guard/approvals")
    denylist_file: Path = Path("/etc/ayvo/claude-guard/public-denylist.txt")
    cwd: str = field(default_factory=os.getcwd)
    staged_diff: "callable | None" = None  # () -> str, the staged diff of the commit being made

    def approved(self, name: str) -> bool:
        """A root-owned approval file the owner creates for one consented change (e.g. ci-edit)."""
        p = self.approvals_dir / name
        try:
            st = p.stat()
        except OSError:
            return False
        return st.st_uid == 0 and not (st.st_mode & 0o022)

    def denylist(self) -> list[str]:
        try:
            lines = self.denylist_file.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        return [l.strip() for l in lines if l.strip() and not l.lstrip().startswith("#")]


# --- helpers ------------------------------------------------------------------------------------


def _norm(path: str, cwd: str) -> str:
    p = os.path.expanduser(path)
    if not os.path.isabs(p):
        p = os.path.join(cwd, p)
    return os.path.normpath(p)


def _is_secret_path(path: str, cwd: str) -> bool:
    p = _norm(path, cwd)
    if p == SECRETS_DIR or p.startswith(SECRETS_DIR + "/"):
        return True
    return bool(SECRET_FILE.search(p)) and not NOT_SECRET_FILE.search(p)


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
    """Split a shell command into simple commands at ; & | ( ) and newlines, respecting quotes."""
    lex = shlex.shlex(command, posix=True, punctuation_chars=True)
    lex.whitespace_split = True
    lex.commenters = ""
    out, cur = [], []
    try:
        for tok in lex:
            if tok and all(ch in "();&|<>" for ch in tok) and tok not in ("<", ">", ">>", "2>", "<<"):
                if cur:
                    out.append(cur)
                cur = []
            elif tok == "\n":
                if cur:
                    out.append(cur)
                cur = []
            else:
                cur.append(tok)
    except ValueError:
        # Unbalanced quotes (e.g. an apostrophe in a title): split at separators, then on spaces.
        return [p.split() for p in re.split(r"\|\||&&|[|;&()]", command) if p.split()]
    if cur:
        out.append(cur)
    # newline-separated commands inside one lexer token stream
    final = []
    for seg in out:
        final.append(seg)
    return final


def _program(tokens: list[str]) -> tuple[str, list[str]]:
    """Skip env assignments and wrappers (sudo, env, timeout, nice, xargs) to the real program."""
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", t):
            i += 1
            continue
        base = os.path.basename(t)
        if base in {"env", "nice", "nohup", "time", "xargs", "command", "exec"}:
            i += 1
            continue
        if base == "timeout":
            i += 2 if i + 1 < len(tokens) else 1
            continue
        return base, tokens[i + 1:]
    return "", []


def scan_text(text: str, ctx: Context, internal: bool) -> str | None:
    """Secret-looking content; with `internal`, also internal details (public GitHub texts only).

    File writes and commits use only the unambiguous secret formats: a "password = …" heuristic
    there would block ordinary test fixtures."""
    for name, rx in SECRET_PATTERNS:
        if not internal and name in ("password assignment",):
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


# --- rules ----------------------------------------------------------------------------------------


def check_file_tool(tool: str, tin: dict, ctx: Context) -> str | None:
    path = tin.get("file_path") or tin.get("notebook_path") or tin.get("path") or ""
    if tool in {"Read", "Edit", "Write", "MultiEdit", "NotebookEdit"} and path:
        if _is_secret_path(path, ctx.cwd):
            return f"{tool} of a secret file is not allowed ({os.path.basename(path)})"
    if tool in {"Grep", "Glob"}:
        target = tin.get("path") or ctx.cwd
        if _norm(target, ctx.cwd).startswith(SECRETS_DIR):
            return "searching the secrets directory is not allowed"
    if tool in {"Edit", "Write", "MultiEdit"} and path:
        p = _norm(path, ctx.cwd)
        if "/.github/workflows/" in p and not ctx.approved("ci-edit"):
            return "CI workflows change only with the owner's consent (approval file ci-edit missing)"
        if p.startswith("/etc/"):
            return "system configuration is not edited from an agent session"
    if tool in {"Write", "Edit", "MultiEdit"} and not TEST_PATH.search(_norm(path or "x", ctx.cwd)):
        content = tin.get("content") or tin.get("new_string") or ""
        if isinstance(content, str) and content:
            hit = scan_text(content, ctx, internal=False)
            if hit:
                return f"refusing to write content that {hit}"
    return None


def check_bash(command: str, ctx: Context) -> str | None:
    command, heredocs = split_heredocs(command)
    for line, body in heredocs:
        lsegs = _segments(line)
        prog = _program(lsegs[-1])[0] if lsegs else ""
        if (prog in INTERPRETERS or prog in {"bash", "sh", "psql"}) and SECRET_READ.search(body):
            return "a script reading from the secrets directory is not run from an agent session"
    segs = []
    for line in command.split("\n"):
        segs.extend(_segments(line))
    flat = " ".join(" ".join(s) for s in segs)
    assigned = dict(re.findall(r"(?:^|[\s;&|(])([A-Za-z_][A-Za-z0-9_]*)=([^\s;&|)]+)", command))

    for toks in segs:
        prog, args = _program(toks)
        if os.path.basename(toks[0]) == "env" and not prog:
            return "printing the whole environment is not allowed (it may hold secrets)"
        # 1. Secrets
        if prog in READERS:
            for a in args:
                if a.startswith("-") and "=" not in a:
                    continue
                val = a.split("=", 1)[1] if a.startswith("-") else a
                if _is_secret_path(_expand(val, assigned), ctx.cwd):
                    return f"reading or copying a secret file is not allowed ({os.path.basename(val)})"
        if prog in {"bash", "sh", "zsh", "dash"} and "-c" in args:
            i = args.index("-c")
            hit = check_bash(args[i + 1], ctx) if i + 1 < len(args) else None
            if hit:
                return hit
        if prog in INTERPRETERS and any(SECRET_READ.search(a) for a in args):
            return "a script reading from the secrets directory is not run from an agent session"
        if (prog == "printenv" and (not args or any(SECRET_NAME.search(a) for a in args))) or (prog == "set" and not args):
            return "printing the whole environment is not allowed (it may hold secrets)"
        if prog == "docker" and args[:1] == ["inspect"] and not any(
            a in ("-f", "--format") or a.startswith("--format=") for a in args
        ):
            return "docker inspect without --format prints container environment (secrets)"
        if prog == "docker" and args[:1] == ["exec"]:
            rest = [a for a in args[1:] if not a.startswith("-")]
            if len(rest) >= 2 and (os.path.basename(rest[1]) == "env" and len(rest) == 2 or
                                   os.path.basename(rest[1]) == "printenv" and (len(rest) == 2 or any(SECRET_NAME.search(a) for a in rest[2:]))):
                return "printing a container's environment (or a secret variable) is not allowed"
        # 2. Production
        if prog == "sudo":
            return "sudo is run by the owner, never from an agent session"
        if prog in {"ssh", "scp", "sftp"} and any("prod" in a.lower() for a in args):
            return "no access to PROD from an agent session"
        if prog == "deploy-prod.sh" or (prog in {"bash", "sh"} and args[:1] and args[0].endswith("deploy-prod.sh")):
            return "PROD deployment runs only by the owner (or a future approved wrapper)"
        # 3. Git
        if prog == "git" and args[:1] == ["push"]:
            rest = args[1:]
            to_main = any(re.search(r"(^|:)(refs/heads/)?(main|master)$", a) for a in rest)
            if to_main:
                return "never push to main; push a working branch and open a PR"
            if any(a in ("-f", "--force", "--mirror", "--delete", "-d") or a.startswith("+") or
                   (a.startswith("--force") and not a.startswith("--force-with-lease")) for a in rest):
                return "force-push, mirror or remote deletion is not allowed (--force-with-lease on a working branch is)"
        if prog == "gh":
            if args[:2] == ["pr", "merge"] or (args[:1] == ["api"] and any("/merge" in a for a in args)):
                return "merge only through ayvo-gh with the owner's per-PR authorization"
            if args[:1] == ["repo"] and args[1:2] in (["edit"], ["delete"]):
                return "repository settings change only with the owner"
        # 4. Destructive database
        if prog in {"psql", "docker", "sh", "bash"} or "psql" in toks:
            seg = " ".join(toks)
            m = DESTRUCTIVE_SQL.search(seg)
            if m and not _targets_only_test_dbs(seg):
                return f"destructive SQL ({m.group(1).split()[0].upper()}) only on test databases"
    for rx, name in DESTRUCTIVE_TOOLS:
        if rx.search(flat):
            return f"{name} needs the owner's approval (destructive)"

    # 5. Public texts and commits
    pub = _public_text(segs, ctx, assigned)
    if pub:
        return pub
    for toks in segs:
        prog, args = _program(toks)
        if prog == "git" and args[:1] == ["commit"] and ctx.staged_diff:
            hit = scan_diff(ctx.staged_diff(), ctx)
            if hit:
                return f"the staged change {hit}; remove it before committing"
    return None


def _expand(val: str, assigned: dict) -> str:
    def sub(m: re.Match) -> str:
        name = m.group(1) or m.group(2)
        return assigned.get(name, os.environ.get(name, m.group(0)) if name == "HOME" else m.group(0))
    return re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)", sub, val.strip("\"'"))


def scan_diff(diff: str, ctx: Context) -> str | None:
    """Added lines of a unified diff, skipping test and fixture files (fake keys live there)."""
    path, added = "", []
    for line in diff.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else line[4:]
        elif line.startswith("+") and not TEST_PATH.search(path):
            added.append(line[1:])
    return scan_text("\n".join(added), ctx, internal=False)


def _targets_only_test_dbs(seg: str) -> bool:
    """True when every database or role named in the destructive statement is a test name."""
    names = re.findall(
        r"(?i)\b(?:database|role|user)\s+(?:if\s+exists\s+)?\"?([a-z0-9_]+)\"?", seg
    )
    dbs = re.findall(r"(?:-d|--dbname)\s*=?\s*\"?([a-z0-9_]+)", seg) + re.findall(
        r"postgres(?:ql)?://[^/\s]+/([a-z0-9_]+)", seg
    )
    if re.search(r"(?i)\b(truncate|drop\s+table|drop\s+schema|drop\s+owned|alter\s+table|delete\s+from)\b", seg):
        # Table-level statements: the connected database must be a test database.
        return bool(dbs) and all(TEST_DB.match(d) for d in dbs)
    if not names:
        return False
    return all(TEST_DB.match(n) or TEST_ROLE.match(n) for n in names)


def _public_text(segs: list[list[str]], ctx: Context, assigned: dict | None = None) -> str | None:
    """Texts that become public on GitHub: PR / issue bodies, comments, reviews, release notes."""
    for toks in segs:
        prog, args = _program(toks)
        if prog not in {"gh", "ayvo-gh"}:
            continue
        if not (args[:1] in (["pr"], ["issue"], ["release"]) and args[1:2] in
                (["create"], ["edit"], ["comment"], ["review"])) and args[:1] != ["api"]:
            continue
        texts = []
        for i, a in enumerate(args):
            if a in ("--body", "-b", "--title", "-t", "--notes", "-f", "--field", "-F", "--raw-field") and i + 1 < len(args):
                texts.append(args[i + 1])
            elif a.startswith(("--body=", "--title=", "--notes=")):
                texts.append(a.split("=", 1)[1])
            elif a in ("--body-file", "--notes-file", "--input") and i + 1 < len(args):
                f = _expand(args[i + 1], assigned or {})
                try:
                    if f == "-" or "$" in f:
                        raise OSError
                    texts.append(Path(_norm(f, ctx.cwd)).read_text(encoding="utf-8", errors="replace"))
                except OSError:
                    return (f"public text file {args[i + 1]} must exist before publishing so it can be "
                            "checked: write it in one call, publish it in the next")
        for t in texts:
            hit = scan_text(t, ctx, internal=True)
            if hit:
                return f"public GitHub text contains {hit}; the repository is public"
    return None


def staged_diff_in(cwd: str):
    def run() -> str:
        try:
            return subprocess.run(["git", "diff", "--cached", "--no-color", "-U0"], cwd=cwd,
                                  capture_output=True, text=True, timeout=20).stdout
        except (OSError, subprocess.SubprocessError):
            return ""
    return run


def evaluate(event: dict, ctx: Context) -> str | None:
    tool = event.get("tool_name", "")
    tin = event.get("tool_input") or {}
    if tool == "Bash":
        return check_bash(str(tin.get("command", "")), ctx)
    return check_file_tool(tool, tin, ctx)
