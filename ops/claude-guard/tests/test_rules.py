import os
import stat
import subprocess
import sys
import tempfile
import unittest
import json
from pathlib import Path

from claude_guard import rules
from claude_guard.rules import Context, evaluate

ROOT = Path(__file__).resolve().parents[3]


def ctx(**kw):
    d = tempfile.mkdtemp()
    base = dict(approvals_dir=Path(d) / "approvals", denylist_file=Path(d) / "deny.txt", cwd="/opt/ayvo/repos/AyvoOS-x")
    base.update(kw)
    return Context(**base)


def bash(cmd, c=None):
    return evaluate({"tool_name": "Bash", "tool_input": {"command": cmd}}, c or ctx())


class Blocks(unittest.TestCase):
    def blocked(self, cmd, c=None):
        self.assertIsNotNone(bash(cmd, c), cmd)

    def test_secrets_shell(self):
        for cmd in [
            "cat /opt/ayvo/secrets/dev-local.env",
            "grep -n KEY /opt/ayvo/secrets/github-app/app.env",
            "head -c 100 /opt/ayvo/secrets/x | base64",
            "cp /opt/ayvo/secrets/prod.env /tmp/x",
            "cat .env",
            "cat ../../.env.local",
            "cat ~/.claude/.credentials.json",
            "printenv",
            "env",
            "docker inspect ayvo-dev-api-1",
            "docker exec ayvo-dev-api-1 printenv",
            "docker exec ayvo-dev-postgres-1 printenv POSTGRES_PASSWORD",
            "bash -c 'cat /opt/ayvo/secrets/a.env'",
            "python3 -c \"print(open('/opt/ayvo/secrets/a').read())\"",
            "echo ok && tail /opt/ayvo/secrets/b",
            "x=$(cat /opt/ayvo/secrets/c)",
            "python3 - <<'EOF'\nprint(open('/opt/ayvo/secrets/a').read())\nEOF",
            "S=/opt/ayvo/secrets; cat $S/dev-local.env",
            "printenv GITHUB_TOKEN",
        ]:
            self.blocked(cmd)

    def test_secrets_files(self):
        c = ctx()
        for tool, path in [("Read", "/opt/ayvo/secrets/dev-local.env"), ("Read", ".env"),
                           ("Edit", "/opt/ayvo/secrets/x"), ("Read", "/home/ayvo/.claude/.credentials.json"),
                           ("Read", "/opt/ayvo/secrets/github-app/private-key.pem")]:
            self.assertIsNotNone(evaluate({"tool_name": tool, "tool_input": {"file_path": path}}, c), path)
        self.assertIsNotNone(evaluate({"tool_name": "Grep", "tool_input": {"pattern": "x", "path": "/opt/ayvo/secrets"}}, c))

    def test_prod_and_git(self):
        for cmd in [
            "sudo systemctl restart docker",
            "ssh user@prod.example.test 'ls'",
            "scripts/deploy-prod.sh --release abc",
            "git push --force origin feat/x",
            "git push -f",
            "git push origin +feat/x",
            "git push origin main",
            "git push origin HEAD:main",
            "git push origin --delete feat/x",
            "gh pr merge 12 --merge",
            "gh api -X PUT repos/o/r/pulls/12/merge",
        ]:
            self.blocked(cmd)

    def test_destructive(self):
        for cmd in [
            "docker exec ayvo-dev-postgres-1 psql -U ayvo -d postgres -c 'DROP DATABASE ayvo'",
            "docker exec db psql -U u -d ayvo -c 'TRUNCATE bottles'",
            "psql -d ayvo -c \"DELETE FROM orders;\"",
            "psql -d ayvo -c 'DROP ROLE ayvo_core'",
            "pnpm prisma migrate reset --force",
            "docker volume rm ayvo_pg",
            "docker compose -f deploy/dev/compose.yml down -v",
            "docker system prune -af --volumes",
        ]:
            self.blocked(cmd)

    def test_ci_and_etc_edits(self):
        c = ctx()
        self.assertIsNotNone(evaluate({"tool_name": "Edit", "tool_input": {"file_path": "/opt/ayvo/repos/A/.github/workflows/ci.yml", "old_string": "a", "new_string": "b"}}, c))
        self.assertIsNotNone(evaluate({"tool_name": "Write", "tool_input": {"file_path": "/etc/claude-code/managed-settings.json", "content": "{}"}}, c))

    def test_public_text(self):
        d = Path(tempfile.mkdtemp())
        (d / "deny.txt").write_text("# private\nTajna Cena 123\n")
        body = d / "body.md"
        body.write_text("Deployed on 100.64.0.10 today")
        c = ctx(denylist_file=d / "deny.txt", cwd=str(d))
        self.assertIsNotNone(bash(f"/opt/ayvo/bin/ayvo-gh pr create --title t --body-file {body}", c))
        self.assertIsNotNone(bash("ayvo-gh pr comment 5 --body 'see /opt/ayvo/secrets/dev-local.env'", c))
        self.assertIsNotNone(bash("ayvo-gh pr edit 5 --body 'the offer is tajna cena 123 per room'", c))
        self.assertIsNotNone(bash("gh issue comment 5 --body 'key AKIAABCDEFGHIJKLMNOP'", c))
        self.assertIsNotNone(bash("ayvo-gh pr create --body-file /nonexistent/file.md", c))
        self.assertIsNotNone(bash(f"B={d}/new.md; cat > $B <<'EOF'\nx\nEOF\nayvo-gh pr create --body-file $B", c))
        self.assertIsNotNone(bash(f"B={body}; ayvo-gh pr edit 3 --body-file $B", c))  # expanded and scanned

    def test_secret_content_written_or_committed(self):
        c = ctx()
        self.assertIsNotNone(evaluate({"tool_name": "Write", "tool_input": {"file_path": "/tmp/a.ts", "content": "const k = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz'"}}, c))
        # fake keys in test fixtures are allowed (also in commits)
        self.assertIsNone(evaluate({"tool_name": "Write", "tool_input": {"file_path": "/r/apps/api/test/x.test.ts", "content": "-----BEGIN PRIVATE KEY-----"}}, c))
        self.assertIsNone(bash("git commit -m x", ctx(staged_diff=lambda all_, d='': "+++ b/ops/prod-backup/tests/t.py\n+-----BEGIN PRIVATE KEY-----\n")))
        c2 = ctx(staged_diff=lambda all_, d='': "+++ b/x\n+-----BEGIN OPENSSH PRIVATE KEY-----\n")
        self.assertIsNotNone(bash("git add -A && git commit -m x", c2))


class ReviewBypasses(unittest.TestCase):
    """Evasions found by the independent review of 6c39d922 — all must be blocked."""

    def test_all_blocked(self):
        d = Path(tempfile.mkdtemp())
        sqlf = d / "x.sql"
        sqlf.write_text("DROP TABLE orders;")
        c = ctx(cwd=str(d), staged_diff=lambda all_, d='': "+++ b/x\n+ghp_" + "a" * 36 + "\n" if all_ else "")
        for cmd in [
            "< /opt/ayvo/secrets/x cat",
            "echo $(</opt/ayvo/secrets/x)",
            "cd /opt/ayvo/secrets && cat x",
            "cat /opt/ayvo/sec*/x",
            "find /opt/ayvo/secrets -type f -exec cat {} +",
            "echo /opt/ayvo/secrets/x | xargs cat",
            "xargs -a /opt/ayvo/secrets/list cat",
            "busybox cat /opt/ayvo/secrets/x",
            "bat /opt/ayvo/secrets/x",
            "cat ~/.git-credentials",
            "cat ~/.config/gh/hosts.yml",
            "git -C . push --force origin feat/x",
            "git -C x push origin main",
            "git --no-pager push origin main",
            "git push origin :feat/x",
            "git commit -a -m x",
            "gh api graphql -f query='mutation { mergePullRequest(input:{pullRequestId:\"x\"}) { clientMutationId } }'",
            "docker exec db psql -d ayvo <<'EOF'\nDROP TABLE orders;\nEOF",
            f"psql -d ayvo -f {sqlf}",
            f"psql -d ayvo < {sqlf}",
            "psql -d ayvo -c 'DELETE FROM orders' -v X=1",
            "ayvo-gh pr comment 3 --body \"$(cat notes.md)\"",
            "ayvo-gh pr create --body-file=/missing.md",
            "sed -i 's/a/b/' .github/workflows/ci.yml",
            "echo x > .github/workflows/new.yml",
            "tee .github/actions/setup/action.yml < /dev/null",
            # round 2
            "echo \"$(cat /opt/ayvo/secrets/x)\" > /tmp/leak",
            "echo `cat /opt/ayvo/secrets/x`",
            "ls \"$(cat /opt/ayvo/secrets/x)\"",
            "test -n \"$(head /opt/ayvo/secrets/x)\"",
            "git log --grep \"$(cat /opt/ayvo/secrets/x)\"",
            "docker compose -f deploy/dev/compose.yml --env-file /opt/ayvo/secrets/dev-preview.env config",
            f"gh pr create -F {sqlf}x",
            "ayvo-gh pr comment 5 -F /missing.md",
            "cd /opt/ayvo && cat secrets/x",
            "cd /opt; cd ayvo; cat secrets/x",
            "pushd /opt/ayvo && cat secrets/x",
            "cd .github && echo x > workflows/ci.yml",
            "perl -pi -e 's/a/b/' .github/workflows/ci.yml",
            "cp -r /tmp/wf .github/workflows",
            "git checkout main -- .github",
            "echo 'DROP TABLE orders;' | psql -d ayvo",
            "psql -d ayvo -c 'DROP/**/DATABASE ayvo'",
            "psql -d postgres -c 'DROP DATABASE IF EXISTS ayvo_t_x, ayvo'",
            "psql -d ayvo_test_0123456789ab -c '\\c ayvo' -c 'TRUNCATE orders'",
            "git push -fu origin feat/x",
            "ssh -p 22 -i key prod.example.test",
            # round 3
            "docker compose --env-file /opt/ayvo/secrets/d.env exec api printenv",
            "docker compose --env-file /opt/ayvo/secrets/d.env run --rm api env",
            "python3 - <<'EOF'\nopen('.github/workflows/x.yml','w').write('x')\nEOF",
            "node -e \"require('fs').writeFileSync('.github/workflows/x.yml','x')\"",
            "git mv a.yml .github/workflows/a.yml",
        ]:
            self.assertIsNotNone(bash(cmd, c), cmd)
        self.assertIsNotNone(evaluate({"tool_name": "NotebookEdit", "tool_input": {"notebook_path": "/r/.github/workflows/x.ipynb", "new_source": "x"}}, c))
        self.assertIsNotNone(evaluate({"tool_name": "Edit", "tool_input": {"file_path": "/r/.github/actions/a/action.yml", "old_string": "a", "new_string": "b"}}, c))

    def test_review_false_positives_allowed(self):
        c = ctx()
        for cmd in [
            "cat test/fixtures/key.pem",
            "cat apps/api/.env.local.example",
            "ssh host 'tail productivity.log'",
            "echo 'never run prisma migrate reset'",
            "git commit -m 'docs: docker volume rm is forbidden'",
            "/opt/ayvo/bin/ayvo-gh api repos/o/r/pulls/3/merge",
            "docker compose -f deploy/dev/compose.yml --env-file /opt/ayvo/secrets/dev-preview.env up -d",
            "find . -name '*.pem'",
            "cd apps/api && pnpm test",
            "git -C /opt/ayvo/repos/A commit -m x",
            "docker compose --env-file /opt/ayvo/secrets/d.env logs api",
            "docker compose --env-file /opt/ayvo/secrets/d.env exec api node -e 'console.log(1)'",
            "cat .github/workflows/ci.yml",
        ]:
            self.assertIsNone(bash(cmd, ctx(staged_diff=lambda all_, d='': "")), cmd)


class Allows(unittest.TestCase):
    def allowed(self, cmd, c=None):
        self.assertIsNone(bash(cmd, c), cmd)

    def test_daily_commands(self):
        for cmd in [
            "AYVO_ENV_FILE=/opt/ayvo/secrets/dev-local.env pnpm test",
            "cd apps/api && AYVO_ENV_FILE=/opt/ayvo/secrets/dev-local.env timeout 900 npx vitest run test/a.e2e.test.ts 2>&1 | grep -E 'Tests'",
            "cat .env.example",
            "git push -q -u origin feat/claude-guard",
            "git push",
            "git fetch -q origin && git merge --ff-only origin/main",
            "AYVO_GH_ALLOW_MERGE=276 /opt/ayvo/bin/ayvo-gh pr merge 276 --merge --match-head-commit abc",
            "/opt/ayvo/bin/ayvo-gh pr checks 278",
            "docker inspect --format '{{.State.Health.Status}}' ayvo-dev-api-1",
            "docker images --format '{{.Repository}}'",
            "scripts/deploy-dev.sh --check",
            "pnpm lint && pnpm typecheck",
            "docker exec ayvo-dev-postgres-1 sh -c \"psql -U \\\"$POSTGRES_USER\\\" -d postgres -c 'DROP DATABASE \\\"ayvo_finfirst_d833123f16\\\"'\"",
            "psql -d postgres -c 'DROP ROLE \"ayvo_finfirst_d833123f16_owner\"'",
            "psql -d ayvo_test_0123456789ab -c 'TRUNCATE bottles'",
            "grep -rn TODO apps/api/src",
            "env NODE_ENV=test node script.js",
            "git commit -m 'feat: x'",
            "ls -la /opt/ayvo/secrets/",
            "git push --force-with-lease origin feat/x",
            "cd x && python3 - <<'EOF'\np='scripts/deploy-prod.sh'\ns=open(p).read().replace('DROP TABLE a','b')\nEOF",
            "cat > test/support/setup.ts <<'EOF'\nconst e = process.env; env\nprintenv\nEOF",
            "docker exec ayvo-dev-preview-finance-1 node -e \"fetch('http://x/env')\"",
            "U=$(docker exec ayvo-dev-preview-postgres-1 printenv POSTGRES_USER)",
            "openssl x509 -in deploy/dev/certs/ca-cert.pem -noout -subject",
            "python3 - <<'EOF'\ns=open('memory.md').read().replace('never read /opt/ayvo/secrets values','x')\nEOF",
            "git push -q -u origin fix/x 2>&1 | tail -1; ayvo-gh pr view 3 --json title -q .title # it's main",
        ]:
            self.allowed(cmd, ctx(staged_diff=lambda all_, d='': "+const a = 1\n"))

    def test_files(self):
        c = ctx()
        for tool, path in [("Read", "/opt/ayvo/repos/A/apps/api/src/main.ts"), ("Read", "/opt/ayvo/repos/A/.env.example"),
                           ("Edit", "/opt/ayvo/repos/A/docs/backlog.md")]:
            self.assertIsNone(evaluate({"tool_name": tool, "tool_input": {"file_path": path, "old_string": "a", "new_string": "b"}}, c), path)
        self.assertIsNone(evaluate({"tool_name": "Write", "tool_input": {"file_path": "/opt/ayvo/repos/A/t.test.ts", "content": "const PASSWORD = 'Dlouhe portalove heslo AYVO 789';"}}, c))

    def test_public_text_clean(self):
        d = Path(tempfile.mkdtemp())
        body = d / "b.md"
        body.write_text("Adds a test. Local run: 1 passed.")
        self.assertIsNone(bash(f"ayvo-gh pr create --draft --title 'test: x' --body-file {body}", ctx(cwd=str(d))))

    def test_ci_edit_with_root_approval_only(self):
        d = Path(tempfile.mkdtemp())
        appr = d / "approvals"
        appr.mkdir()
        (appr / "ci-edit").write_text("PR 280")
        c = ctx(approvals_dir=appr)
        ev = {"tool_name": "Edit", "tool_input": {"file_path": "/r/.github/workflows/ci.yml", "old_string": "a", "new_string": "b"}}
        # Owned by the test user, not root: still blocked.
        self.assertIsNotNone(evaluate(ev, c))
        c.approved = lambda name: name == "ci-edit"  # as if root-owned
        self.assertIsNone(evaluate(ev, c))


class Consistency(unittest.TestCase):
    def test_test_name_patterns_match_dev_lifecycle(self):
        src = (ROOT / "ops/dev-lifecycle/ayvo_dev/databases.py").read_text()
        self.assertIn(rules.TEST_DB.pattern, src)
        self.assertIn(rules.TEST_ROLE.pattern, src)

    def test_entry_point_blocks_with_exit_2_and_fails_closed(self):
        guard = ROOT / "ops/claude-guard/guard.py"
        env = {**os.environ, "AYVO_GUARD_AUDIT": str(Path(tempfile.mkdtemp()) / "a.jsonl")}
        ev = json.dumps({"tool_name": "Bash", "tool_input": {"command": "cat /opt/ayvo/secrets/x"}, "cwd": "/tmp"})
        r = subprocess.run([sys.executable, str(guard), "pre"], input=ev, capture_output=True, text=True, env=env)
        self.assertEqual(r.returncode, 2)
        self.assertIn("secret", r.stderr)
        self.assertTrue(Path(env["AYVO_GUARD_AUDIT"]).read_text().strip())
        ok = json.dumps({"tool_name": "Bash", "tool_input": {"command": "ls"}, "cwd": "/tmp"})
        self.assertEqual(subprocess.run([sys.executable, str(guard), "pre"], input=ok, capture_output=True, text=True, env=env).returncode, 0)
        bad = subprocess.run([sys.executable, str(guard), "pre"], input="not json", capture_output=True, text=True, env=env)
        self.assertEqual(bad.returncode, 2)


if __name__ == "__main__":
    unittest.main()
