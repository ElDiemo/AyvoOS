"""Lifecycle of install.sh in isolation: fictitious system files under a temporary root, a throwaway
git repository as the checkout, run as the ordinary user (AYVO_GUARD_TEST_ROOT). Nothing outside the
temporary directories is read for writing or changed. Covers first installation, repeat, update,
failed update and failed first installation (injected at copy, managed settings and smoke test),
removal (repeated, without installation, without a backup, after another administrator's edit),
preservation of the original settings with their mode and times, and the commit checks.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from claude_guard.settings_merge import Conflict, merge

HERE = Path(__file__).resolve().parents[1]  # ops/claude-guard
REPO_ROOT = HERE.parents[1]
GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false"]
ADMIN = {"permissions": {"deny": ["Bash(rm -rf /*)"], "defaultMode": "default"}, "env": {"X": "1"}}


def tree(path: Path) -> dict:
    """Every file and directory below path: relative path -> (mode, sha256 or 'dir', mtime_ns)."""
    out = {}
    if not path.exists():
        return out
    for p in sorted(path.rglob("*")):
        st = p.lstat()
        rel = str(p.relative_to(path))
        if p.is_dir():
            out[rel] = (oct(st.st_mode & 0o7777), "dir")
        else:
            out[rel] = (oct(st.st_mode & 0o7777), hashlib.sha256(p.read_bytes()).hexdigest(), st.st_mtime_ns)
    return out


class Lifecycle(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="guard-install-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = self.tmp / "root"
        self.root.mkdir()
        self.repo = self.tmp / "repo"
        shutil.copytree(HERE, self.repo / "ops/claude-guard",
                        ignore=shutil.ignore_patterns("__pycache__", "node_modules"))
        db = self.repo / "ops/dev-lifecycle/ayvo_dev"
        db.mkdir(parents=True)
        shutil.copy(REPO_ROOT / "ops/dev-lifecycle/ayvo_dev/databases.py", db / "databases.py")
        self.git("init", "-q", "-b", "main")
        self.v1 = self.commit("v1")
        self.managed = self.root / "etc/claude-code/managed-settings.json"
        self.dest = self.root / "usr/local/lib/ayvo-claude-guard"
        self.record = self.root / "var/lib/ayvo-claude-guard"
        self.trace = self.tmp / "trace.log"

    # --- helpers -------------------------------------------------------------------------------
    def git(self, *args):
        return subprocess.run(GIT + ["-C", str(self.repo), *args], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, msg, change=None):
        if change:
            path, text = change
            (self.repo / path).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)
        sha = self.git("rev-parse", "HEAD")
        self.git("update-ref", "refs/remotes/origin/main", sha)
        return sha

    def run_installer(self, *args, fail=None, script=None):
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": str(self.tmp),
               "AYVO_GUARD_TEST_ROOT": str(self.root)}
        if fail:
            env["AYVO_GUARD_TEST_FAIL"] = fail
        env["AYVO_GUARD_TEST_TRACE"] = str(self.trace)
        script = script or self.repo / "ops/claude-guard/install.sh"
        return subprocess.run(["bash", str(script), *args], env=env, capture_output=True, text=True, timeout=120)

    def ok(self, *args, **kw):
        r = self.run_installer(*args, **kw)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return r

    def refused(self, *args, code=1, **kw):
        before = tree(self.root)
        r = self.run_installer(*args, **kw)
        self.assertEqual(r.returncode, code, r.stdout + r.stderr)
        self.assertEqual(tree(self.root), before, "a refused run changed something")
        return r

    def admin_original(self, mode=0o640, dir_mode=0o750):
        self.managed.parent.mkdir(parents=True)
        os.chmod(self.managed.parent, dir_mode)
        self.managed.write_text(json.dumps(ADMIN, indent=2) + "\n")
        os.chmod(self.managed, mode)
        os.utime(self.managed, ns=(1_700_000_000_000_000_000, 1_700_000_000_000_000_000))
        return tree(self.root)

    def settings(self):
        return json.loads(self.managed.read_text())

    def guard_settings(self):
        return json.loads((self.repo / "ops/claude-guard/managed-settings.json").read_text())

    def assert_installed(self, commit, with_admin):
        s = self.settings()
        g = self.guard_settings()
        for rule in g["permissions"]["deny"]:
            self.assertIn(rule, s["permissions"]["deny"])
        self.assertEqual(s["hooks"], g["hooks"])
        if with_admin:
            self.assertIn("Bash(rm -rf /*)", s["permissions"]["deny"])
            self.assertEqual(s["permissions"]["defaultMode"], "default")
            self.assertEqual(s["env"], {"X": "1"})
        sha, installed_commit, perms = (self.record / "installed").read_text().split("\n", 2)
        self.assertEqual(installed_commit, commit)
        st = self.managed.stat()
        self.assertEqual(perms.strip(), "%o %d %d" % (st.st_mode & 0o7777, st.st_uid, st.st_gid))
        self.assertEqual(sha, hashlib.sha256(self.managed.read_bytes()).hexdigest())
        self.assertEqual(oct(self.record.stat().st_mode & 0o777), "0o700")
        self.assertEqual(oct((self.dest / "guard.py").stat().st_mode & 0o777), "0o755")
        self.assertTrue((self.dest / "install.sh").is_file())
        for leftover in (self.dest.with_name(self.dest.name + ".prev"), self.dest.with_name(self.dest.name + ".new"),
                         self.record / "managed.prev"):
            self.assertFalse(leftover.exists(), leftover)

    def system_without_state(self):
        """The system files that removal must give back exactly (the kept conf and audit excluded)."""
        return {k: v for k, v in tree(self.root).items()
                if k != "etc" and not k.startswith(("etc/ayvo", "opt", "usr", "var"))}

    # --- removal without installation ----------------------------------------------------------
    def test_remove_without_installation_touches_nothing(self):
        r = self.refused("--remove", code=0)
        self.assertIn("not installed", r.stdout)
        self.admin_original()
        self.refused("--remove", code=0)

    # --- full lifecycle for both initial situations --------------------------------------------
    def lifecycle(self, with_admin):
        original = self.admin_original() if with_admin else tree(self.root)
        self.refused("--check", self.v1, code=0)
        self.ok("--apply", self.v1)
        self.assert_installed(self.v1, with_admin)
        installed = tree(self.root)
        settings = self.managed.read_bytes()
        self.ok("--apply", self.v1)  # repeat: same content, same settings
        self.assert_installed(self.v1, with_admin)
        self.assertEqual(self.managed.read_bytes(), settings)
        v2 = self.commit("v2", ("ops/claude-guard/claude_guard/__init__.py", "# v2\n"))
        self.ok("--apply", v2)
        self.assert_installed(v2, with_admin)
        self.assertEqual((self.dest / "claude_guard/__init__.py").read_text(), "# v2\n")
        self.assertNotEqual(tree(self.root), installed)
        # remove from the installed copy: no checkout or git involved
        shutil.rmtree(self.repo)
        self.ok("--remove", script=self.dest / "install.sh")
        self.assertEqual(self.system_without_state(), {k: v for k, v in original.items() if k != "etc"},
                         "the original managed settings (content, mode, times) are not back")
        self.assertFalse(self.dest.exists())
        self.assertFalse(self.record.exists())
        if not with_admin:
            self.assertFalse(self.managed.parent.exists(), "the created /etc/claude-code stays")
        # repeated removal: nothing left to do, nothing changed
        r = self.refused("--remove", code=0, script=HERE / "install.sh")
        self.assertIn("not installed", r.stdout)

    def test_lifecycle_without_original(self):
        self.lifecycle(with_admin=False)

    def test_lifecycle_with_original_settings_kept_and_restored(self):
        self.lifecycle(with_admin=True)

    # --- failures -------------------------------------------------------------------------------
    def failed_update(self, with_admin):
        if with_admin:
            self.admin_original()
        self.ok("--apply", self.v1)
        working = tree(self.root)
        for i, step in enumerate(("copy", "managed", "smoke")):
            v = self.commit(f"v-{step}", ("ops/claude-guard/claude_guard/__init__.py", f"# {step} {i}\n"))
            r = self.run_installer("--apply", v, fail=step)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn("rolled back", r.stderr)
            after = tree(self.root)
            # the working pair is back byte for byte (mode too); only the audit log may grow
            self.assertEqual({k: v for k, v in after.items() if "audit" not in k},
                             {k: v for k, v in working.items() if "audit" not in k}, step)
            self.assert_installed(self.v1, with_admin)
        self.ok("--remove")
        self.assertFalse(self.record.exists())

    def test_failed_update_keeps_last_working_pair_without_original(self):
        self.failed_update(with_admin=False)

    def test_failed_update_keeps_last_working_pair_with_original(self):
        self.failed_update(with_admin=True)

    def test_failed_first_installation_restores_the_state_before(self):
        for with_admin in (False, True):
            with self.subTest(with_admin=with_admin):
                shutil.rmtree(self.root)
                self.root.mkdir()
                before = self.admin_original() if with_admin else tree(self.root)
                before.pop("etc", None)
                for step in ("copy", "managed-tmp", "managed", "smoke", "metadata"):
                    r = self.run_installer("--apply", self.v1, fail=step)
                    self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                    self.assertEqual(self.system_without_state(), before, step)
                    self.assertFalse(self.dest.exists(), step)
                    self.assertFalse(self.record.exists(), step)

    # --- owner, group and mode of existing files and directories ------------------------------
    def test_existing_modes_kept_at_every_step(self):
        self.admin_original(mode=0o640, dir_mode=0o750)
        st = self.managed.stat()
        expected = {"%o %d %d" % (st.st_mode & 0o7777, st.st_uid, st.st_gid)}
        dst = self.managed.parent.stat()
        expected_dir = "%o %d %d" % (dst.st_mode & 0o7777, dst.st_uid, dst.st_gid)
        self.ok("--apply", self.v1)
        v2 = self.commit("v2", ("ops/claude-guard/claude_guard/__init__.py", "# v2\n"))
        for step in ("copy", "managed-tmp", "managed", "smoke", "metadata"):
            self.run_installer("--apply", v2, fail=step)
        self.ok("--apply", v2)
        self.ok("--remove")
        seen_file, seen_dir = set(), set()
        for line in self.trace.read_text().splitlines():
            point, mode, uid, gid, path = line.split(" ", 4)
            (seen_dir if path == str(self.managed.parent) else seen_file).add(f"{mode} {uid} {gid}")
        self.assertEqual(seen_file, expected, "the settings were readable more widely at some point")
        self.assertEqual(seen_dir, {expected_dir})
        self.assertEqual("%o" % (self.managed.stat().st_mode & 0o7777), "640")
        self.assertEqual("%o" % (self.managed.parent.stat().st_mode & 0o7777), "750")

    def test_existing_conf_and_state_directories_unchanged(self):
        conf = self.root / "etc/ayvo/claude-guard/approvals"
        state = self.root / "opt/ayvo/state/claude-guard"
        for d in (conf, state):
            d.mkdir(parents=True)
            os.chmod(d, 0o700)
        os.chmod(conf.parent, 0o710)
        self.ok("--apply", self.v1)
        self.ok("--remove")
        for d, m in ((conf, "700"), (conf.parent, "710"), (state, "700")):
            self.assertEqual("%o" % (d.stat().st_mode & 0o7777), m, d)

    def test_failed_metadata_write_keeps_previous_metadata(self):
        self.ok("--apply", self.v1)
        meta = (self.record / "installed").read_bytes()
        v2 = self.commit("v2", ("ops/claude-guard/claude_guard/__init__.py", "# v2\n"))
        r = self.run_installer("--apply", v2, fail="metadata")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual((self.record / "installed").read_bytes(), meta)
        self.assert_installed(self.v1, with_admin=False)
        self.ok("--apply", v2)  # the next upgrade works from the previous metadata
        self.assert_installed(v2, with_admin=False)
        self.ok("--remove")
        self.assertFalse(self.managed.exists())

    def test_archive_mismatch_is_refused(self):
        (self.repo / ".gitattributes").write_text("ops/claude-guard/claude_guard/__init__.py export-subst\n")
        (self.repo / "ops/claude-guard/claude_guard/__init__.py").write_text("# $Format:%H$\n")
        v = self.commit("export-subst")
        r = self.refused("--apply", v)
        self.assertIn("does not match", r.stderr)

    # --- ambiguous or foreign state --------------------------------------------------------------
    def test_missing_backup_refuses_removal_and_update(self):
        self.admin_original()
        self.ok("--apply", self.v1)
        (self.record / "original.json").unlink()
        r = self.refused("--remove")
        self.assertIn("missing or damaged", r.stderr)
        self.refused("--apply", self.v1)

    def test_later_admin_edit_refuses_removal_and_update(self):
        self.ok("--apply", self.v1)
        s = self.settings()
        s["permissions"]["deny"].append("Bash(curl *)")
        self.managed.write_text(json.dumps(s))
        r = self.refused("--remove")
        self.assertIn("changed since the installation", r.stderr)
        self.refused("--apply", self.v1)

    def test_later_mode_change_refuses_update_and_removal(self):
        for with_admin in (False, True):
            with self.subTest(with_admin=with_admin):
                shutil.rmtree(self.root)
                self.root.mkdir()
                if with_admin:
                    self.admin_original(mode=0o644, dir_mode=0o755)
                self.ok("--apply", self.v1)
                self.assertEqual("%o" % (self.managed.stat().st_mode & 0o7777), "644")
                os.chmod(self.managed, 0o640)  # narrowed by an administrator, content unchanged
                r = self.refused("--apply", self.v1)
                self.assertIn("owner, group or mode", r.stderr)
                r = self.refused("--remove")
                self.assertIn("owner, group or mode", r.stderr)
                self.assertEqual("%o" % (self.managed.stat().st_mode & 0o7777), "640")
                os.chmod(self.managed, 0o644)  # back as installed: both work again
                self.ok("--apply", self.v1)
                self.ok("--remove")

    def test_old_pre_guard_backup_or_unrecorded_install_is_ambiguous(self):
        self.admin_original()
        Path(str(self.managed) + ".pre-guard").write_text("{}")
        self.refused("--apply", self.v1)
        self.refused("--remove")
        Path(str(self.managed) + ".pre-guard").unlink()
        self.dest.mkdir(parents=True)
        self.refused("--apply", self.v1)
        self.refused("--remove")

    def test_conflicting_admin_value_stops_before_any_write(self):
        self.managed.parent.mkdir(parents=True)
        self.managed.write_text(json.dumps({"permissions": {"disableBypassPermissionsMode": "enable"}}))
        r = self.refused("--apply", self.v1)
        self.assertIn("cannot be merged", r.stderr)

    # --- the approved commit -------------------------------------------------------------------
    def test_commit_checks_before_any_write(self):
        self.refused("--apply", self.v1[:12])                      # abbreviated
        self.refused("--apply", "0" * 40)                          # unknown
        self.git("checkout", "-q", "-b", "side")
        side = self.commit("side", ("README", "x\n"))
        self.git("update-ref", "refs/remotes/origin/main", self.v1)
        self.refused("--apply", side)                              # not on origin/main
        (self.repo / "ops/claude-guard/extra.py").write_text("x = 1\n")
        self.refused("--apply", self.v1)                           # untracked file in ops/claude-guard
        (self.repo / "ops/claude-guard/extra.py").unlink()
        (self.repo / "ops/claude-guard/guard.py").write_text("# changed\n")
        self.refused("--apply", self.v1)                           # modified installer tree
        self.git("checkout", "-q", "--", "ops/claude-guard/guard.py")

    def test_installs_the_named_commit_not_head(self):
        later = self.commit("later, outside ops/claude-guard", ("README", "later\n"))
        self.assertNotEqual(later, self.v1)
        self.ok("--apply", self.v1)
        self.assert_installed(self.v1, with_admin=False)
        newer = self.commit("guard change", ("ops/claude-guard/claude_guard/__init__.py", "# newer\n"))
        self.refused("--apply", self.v1)  # HEAD's installer differs from the named commit
        self.ok("--apply", newer)


class Merge(unittest.TestCase):
    def test_keeps_everything_and_appends_missing(self):
        base = {"permissions": {"deny": ["A", "B"], "allow": ["C"]}, "hooks": {"PreToolUse": [{"m": 1}]}, "x": 1}
        ours = {"permissions": {"deny": ["B", "D"], "disableBypassPermissionsMode": "disable"},
                "hooks": {"PreToolUse": [{"m": 2}], "SessionStart": [{"s": 1}]}}
        self.assertEqual(merge(base, ours), {
            "permissions": {"deny": ["A", "B", "D"], "allow": ["C"], "disableBypassPermissionsMode": "disable"},
            "hooks": {"PreToolUse": [{"m": 1}, {"m": 2}], "SessionStart": [{"s": 1}]}, "x": 1})

    def test_conflicts(self):
        for base, ours in [({"a": "x"}, {"a": "y"}), ({"a": []}, {"a": {}}), ({"a": 1}, {"a": True})]:
            with self.assertRaises(Conflict):
                merge(base, ours)


if __name__ == "__main__":
    unittest.main()
