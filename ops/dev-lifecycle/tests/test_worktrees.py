import json
import os
import re
import subprocess
import threading
from pathlib import Path

from support import GitCase, sh

from ayvo_dev import worktrees as W
from ayvo_dev.core import Busy, LifecycleError, Registry, global_lock


class RemovalSafety(GitCase):
    def removable(self, p: Path) -> tuple[bool, list[str]]:
        return W.done(self.cfg, self.host, str(p), apply=True)

    def test_clean_merged_idle_worktree_is_removed_with_its_reproducible_files(self):
        p = self.worktree("merged")
        (p / "node_modules").mkdir()
        (p / "node_modules" / "x.js").write_text("1")
        out = W.clean(self.cfg, self.host, apply=True)
        self.assertEqual(out["removed"], ["AyvoOS-merged"])
        self.assertFalse(p.exists())
        # the branch (the work) stays in the repository
        self.assertIn("feat/merged", sh("git", "branch", "--list", "feat/merged", cwd=self.repo))
        lines = (self.cfg.state_dir / "audit.jsonl").read_text().splitlines()
        self.assertTrue(any(json.loads(l)["result"] == "done" for l in lines))

    def test_dry_run_removes_nothing(self):
        p = self.worktree("dry")
        out = W.clean(self.cfg, self.host, apply=False)
        self.assertEqual(out["would_remove"], ["AyvoOS-dry"])
        self.assertTrue(p.exists())

    def assertKept(self, p: Path, reason: str):
        ok, why = self.removable(p)
        self.assertFalse(ok, why)
        self.assertTrue(p.exists())
        self.assertTrue(any(reason in w for w in why), why)

    def test_unpushed_commit_blocks(self):
        p = self.worktree("unpushed", merged=False, push=False)
        self.assertKept(p, "on no remote branch")

    def test_unmerged_branch_without_closed_pr_blocks(self):
        p = self.worktree("open", merged=False)
        self.assertKept(p, "not merged")

    def test_changed_file_blocks(self):
        p = self.worktree("changed")
        (p / "README").write_text("edited\n")
        self.assertKept(p, "changed file")

    def test_untracked_file_blocks(self):
        p = self.worktree("untracked")
        (p / "new.txt").write_text("unique work")
        self.assertKept(p, "untracked")

    def test_regular_env_file_blocks_but_a_link_does_not(self):
        p = self.worktree("env")
        (p / ".env").write_text("SECRET=x\n")
        self.assertKept(p, "regular .env")
        os.remove(p / ".env")
        os.symlink(self.cfg.env_file, p / ".env")
        ok, why = self.removable(p)
        self.assertTrue(ok, why)

    def test_ignored_file_that_is_not_reproducible_blocks(self):
        p = self.worktree("notes")
        (p / "local-notes").mkdir()
        (p / "local-notes" / "plan.md").write_text("only here")
        self.assertKept(p, "not reproducible")

    def test_git_lock_blocks(self):
        p = self.worktree("locked")
        W.lock(self.cfg, self.host, str(p), "working")
        self.assertKept(p, "locked")

    def test_process_inside_blocks(self):
        p = self.worktree("busy")
        self.fake_process_in(p)
        self.assertKept(p, "process")

    def test_container_mount_blocks(self):
        p = self.worktree("mounted")
        self.docker.mounts = [str(p / "deploy/dev")]
        self.assertKept(p, "mounted")

    def test_deployment_kept_for_rollback_blocks(self):
        p = self.worktree("deploy-a")
        W.deployed(self.cfg, self.host, "core", str(p))
        self.assertKept(p, "deployment kept")

    def test_recent_activity_blocks_clean_but_not_done(self):
        p = self.worktree("recent", when="2099-01-01T00:00:00+00:00")
        out = W.clean(self.cfg, self.host, apply=True)
        self.assertEqual(out["removed"], [])
        self.assertTrue(p.exists())
        ok, why = self.removable(p)  # its owner says the task is done
        self.assertTrue(ok, why)

    def test_main_checkout_is_never_removed(self):
        rows = W.audit(self.cfg, self.host)
        main = next(r for r in rows if r["is_main"])
        self.assertIn("main checkout", main["why"])

    def test_state_is_rechecked_immediately_before_removal(self):
        p = self.worktree("race")
        rows = W.audit(self.cfg, self.host)
        self.assertEqual(next(r for r in rows if r["path"] == str(p))["class"], "REMOVABLE")
        (p / "late.txt").write_text("written after the audit")  # an agent starts working
        ok, why = W.remove_one(self.cfg, self.host, str(p), W.Audit(self.cfg, "t", False),
                               finishing=False, apply=True)
        self.assertFalse(ok)
        self.assertTrue(p.exists())

    def test_a_second_cleanup_never_runs_concurrently(self):
        self.worktree("concurrent")
        with global_lock(self.cfg):
            with self.assertRaises(Busy):
                W.clean(self.cfg, self.host, apply=True)

    def test_registry_edits_are_serialized(self):
        reg = Registry(self.cfg)
        def add(i):
            with reg.edit() as d:
                d[f"/x/{i}"] = {"path": f"/x/{i}"}
        ts = [threading.Thread(target=add, args=(i,)) for i in range(20)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.assertEqual(len(reg.read()), 20)


class CreateAndRecord(GitCase):
    def test_create_records_owner_purpose_and_refuses_bad_input(self):
        self.cfg.build_min_free_gib = 0
        p = W.create(self.cfg, self.host, "feature-x", "claude", "test task", branch="feat/x",
                     base="origin/main", pr=12, need_gib=0)
        rec = Registry(self.cfg).read()[str(p)]
        self.assertEqual((rec["owner"], rec["state"], rec["pr"]), ("claude", "ACTIVE", 12))
        with self.assertRaises(LifecycleError):
            W.create(self.cfg, self.host, "feature-x", "claude", "again", branch="feat/y", base="origin/main", pr=None, need_gib=0)
        with self.assertRaises(LifecycleError):
            W.create(self.cfg, self.host, "y", "nobody", "x", branch=None, base="origin/main", pr=None, need_gib=0)
        with self.assertRaises(LifecycleError):
            W.create(self.cfg, self.host, "zz", "codex", "  ", branch=None, base="origin/main", pr=None, need_gib=0)

    def test_registered_active_worktree_is_kept_by_clean(self):
        p = W.create(self.cfg, self.host, "active", "codex", "x", branch=None, base="origin/main", pr=None, need_gib=0)
        rows = W.audit(self.cfg, self.host)
        self.assertEqual(next(r for r in rows if r["path"] == str(p))["class"], "KEEP")

    def test_unmanaged_worktrees_get_a_record(self):
        p = self.worktree("manual")
        W.audit(self.cfg, self.host)
        self.assertEqual(Registry(self.cfg).read()[str(p)]["state"], "UNMANAGED")

    def test_set_owner_and_purpose_records_it_and_a_vanished_worktree_is_closed(self):
        p = self.worktree("recorded")
        W.audit(self.cfg, self.host)
        W.set_fields(self.cfg, self.host, str(p), owner="claude", purpose="review", pr=None, state=None)
        self.assertEqual(Registry(self.cfg).read()[str(p)]["state"], "RECORDED")
        sh("git", "worktree", "remove", str(p), cwd=self.repo)
        W.audit(self.cfg, self.host)
        recs = Registry(self.cfg).read()
        self.assertNotIn(str(p), recs)
        self.assertTrue(any(v["state"] == "REMOVED" and v["path"] == str(p) for v in recs.values()))

    def test_only_the_newest_three_deployments_per_unit_stay_kept(self):
        ps = [self.worktree(f"d{i}") for i in range(4)]
        for p in ps:
            W.deployed(self.cfg, self.host, "core", str(p))
        states = {Path(k).name: v["state"] for k, v in Registry(self.cfg).read().items()}
        self.assertEqual(states["AyvoOS-d0"], "DONE")
        self.assertEqual([states[f"AyvoOS-d{i}"] for i in (1, 2, 3)], ["DEPLOY_KEEP"] * 3)

    def test_a_worktree_shared_by_two_units_stays_kept_while_one_keeps_it(self):
        shared = self.worktree("shared")
        W.deployed(self.cfg, self.host, "core", str(shared))
        W.deployed(self.cfg, self.host, "finance", str(shared))
        for i in range(3):
            W.deployed(self.cfg, self.host, "core", str(self.worktree(f"c{i}")))
        rec = Registry(self.cfg).read()[str(shared)]
        self.assertEqual((rec["state"], list(rec["units"])), ("DEPLOY_KEEP", ["finance"]))

    def test_git_hook_records_a_worktree_made_without_the_tool(self):
        hooks = Path(__file__).resolve().parents[1] / "hooks"
        tool = Path(__file__).resolve().parents[3] / "scripts" / "ayvo-dev"
        sh("git", "config", "core.hooksPath", str(hooks), cwd=self.repo)
        env = {"AYVO_DEV_TOOL": str(tool), "AYVO_DEV_REPO": str(self.repo), "AYVO_DEV_STATE": str(self.cfg.state_dir),
               "AYVO_DEV_CONFIG": str(self.tmp / "none.json")}
        p = self.repo.parent / "AyvoOS-hooked"
        subprocess.run(["git", "worktree", "add", "-q", "--detach", str(p), "origin/main"], cwd=self.repo,
                       env={**os.environ, **env}, check=True, capture_output=True)
        self.assertEqual(Registry(self.cfg).read()[str(p)]["state"], "UNMANAGED")


class SourceRules(GitCase):
    def test_no_forced_or_blanket_removal_anywhere_in_the_tool(self):
        src = "".join(p.read_text() for p in (Path(__file__).resolve().parents[1] / "ayvo_dev").glob("*.py"))
        self.assertNotIn('"--force"', src)
        self.assertNotIn("'--force'", src)
        self.assertNotIn("system\", \"prune", src)
        self.assertNotIn("volume\", \"rm", src)
        self.assertNotIn("volume\", \"prune", src)
        self.assertIsNone(re.search(r"['\"]DROP DATABASE[^'\"]*FORCE", src, re.I))
        self.assertNotIn('"rmi", "-f"', src)
        # image removal never forced; the build-cache prune only skips the prompt (-f) and is age-limited
        self.assertIsNone(re.search(r'"image", "rm", "-f"|"rm", "-f"|"rm", "-rf"', src))
        self.assertIn('"builder", "prune", "-f", "--filter", "until=168h"', src)
        self.assertNotIn('"builder", "prune", "-a"', src)
        self.assertNotIn('"--all"', src)


class NewGuards(GitCase):
    def test_cleanup_waits_while_a_deployment_holds_its_lock(self):
        import fcntl
        self.worktree("during-deploy")
        lock = self.cfg.deploy_log_dir / ".deploy-dev-preview.lock"
        fd = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
            with self.assertRaises(Busy):
                W.clean(self.cfg, self.host, apply=True)
        finally:
            os.close(fd)
        self.assertEqual(W.clean(self.cfg, self.host, apply=True)["removed"], ["AyvoOS-during-deploy"])

    def test_artifacts_of_an_active_or_locked_worktree_are_kept(self):
        a = W.create(self.cfg, self.host, "busy-a", "claude", "x", branch=None, base="origin/main", pr=None, need_gib=0)
        (a / "node_modules").mkdir()
        b = self.worktree("locked-b")
        (b / "node_modules").mkdir()
        W.lock(self.cfg, self.host, str(b), "work")
        with Registry(self.cfg).edit() as d:  # both idle for a long time
            d[str(a)]["last_activity"] = d[str(a)]["created_at"] = "2026-01-01T00:00:00Z"
            d[str(b)]["last_activity"] = "2026-01-01T00:00:00Z"
        W.clean_artifacts(self.cfg, self.host, apply=True)
        self.assertTrue((a / "node_modules").exists())
        self.assertTrue((b / "node_modules").exists())

    def test_a_damaged_registry_is_never_silently_replaced(self):
        self.cfg.state_dir.mkdir(parents=True, exist_ok=True)
        (self.cfg.state_dir / "registry.json").write_text("{broken")
        with self.assertRaises(LifecycleError):
            Registry(self.cfg).read()
        self.assertEqual((self.cfg.state_dir / "registry.json").read_text(), "{broken")
        self.assertTrue(list(self.cfg.state_dir.glob("registry.corrupt-*.json")))


class ReviewFindings(GitCase):
    """Independent review of #274 (2026-12-30): B1, B2, should-fix 1–4."""

    def test_b1_done_twice_never_removes_a_deployment_kept_for_rollback(self):
        p = self.worktree("deploy-x")
        W.deployed(self.cfg, self.host, "core", str(p))
        for _ in range(2):
            ok, why = W.done(self.cfg, self.host, str(p), apply=True)
            self.assertFalse(ok)
        self.assertTrue(p.exists())
        self.assertEqual(Registry(self.cfg).read()[str(p)]["state"], "DEPLOY_KEEP")

    def test_b1_set_cannot_downgrade_a_kept_deployment(self):
        p = self.worktree("deploy-y")
        W.deployed(self.cfg, self.host, "core", str(p))
        with self.assertRaises(LifecycleError):
            W.set_fields(self.cfg, self.host, str(p), state="DONE")
        self.assertFalse(W.done(self.cfg, self.host, str(p), apply=True)[0])

    def test_b2_docker_failure_refuses_every_removal(self):
        p = self.worktree("docker-down")
        real = self.docker.__call__
        def failing(args, cwd=None, check=False, timeout=600):
            if list(args)[:3] == ["docker", "ps", "-aq"]:
                return subprocess.CompletedProcess(args, 1, "", "Cannot connect to the Docker daemon")
            return real(args, cwd, check, timeout)
        self.host.run = failing
        with self.assertRaises(LifecycleError):
            W.done(self.cfg, self.host, str(p), apply=True)
        self.assertTrue(p.exists())

    def test_git_status_failure_fails_closed(self):
        p = self.worktree("git-broken")
        real = self.host.run
        def failing(args, cwd=None, check=False, timeout=600):
            if "status" in args and cwd == str(p):
                return subprocess.CompletedProcess(args, 128, "", "fatal")
            return real(args, cwd=cwd, check=check, timeout=timeout)
        self.host.run = failing
        ok, why = W.done(self.cfg, self.host, str(p), apply=True)
        self.assertFalse(ok)
        self.assertTrue(any("git failed" in w for w in why), why)

    def test_commits_only_in_a_detached_heads_reflog_block_removal(self):
        p = self.repo.parent / "AyvoOS-detached"
        sh("git", "worktree", "add", "-q", "--detach", str(p), "origin/main", cwd=self.repo)
        (p / "lost.txt").write_text("x")
        self.commit("only here", cwd=p)
        sh("git", "checkout", "-q", "--detach", "origin/main", cwd=p)  # HEAD moved away again
        ok, why = W.done(self.cfg, self.host, str(p), apply=True)
        self.assertFalse(ok)
        self.assertTrue(any("reflog" in w for w in why), why)

    def test_audit_does_not_overwrite_records_written_meanwhile(self):
        p = self.worktree("busy-audit")
        W.audit(self.cfg, self.host)
        orig = W.inspect
        def slow_inspect(host, wt):
            f = orig(host, wt)
            if wt["worktree"] == str(p):
                W.deployed(self.cfg, self.host, "core", str(p))  # written during the audit
            return f
        W.inspect = slow_inspect
        try:
            W.audit(self.cfg, self.host)
        finally:
            W.inspect = orig
        self.assertEqual(Registry(self.cfg).read()[str(p)]["state"], "DEPLOY_KEEP")

    def test_removed_records_never_hold_a_keep_slot(self):
        gone = self.worktree("gone")
        W.deployed(self.cfg, self.host, "core", str(gone))
        with Registry(self.cfg).edit() as d:  # removed earlier, record still carries the unit
            r = d.pop(str(gone))
            d[f"removed:{gone}:x"] = {**r, "state": "REMOVED"}
        sh("git", "worktree", "remove", str(gone), cwd=self.repo)
        ps = [self.worktree(f"k{i}") for i in range(3)]
        for p in ps:
            W.deployed(self.cfg, self.host, "core", str(p))
        recs = Registry(self.cfg).read()
        self.assertEqual([recs[str(p)]["state"] for p in ps], ["DEPLOY_KEEP"] * 3)

    def test_prefix_paths_are_not_confused(self):
        a = self.worktree("pre")
        b = self.worktree("prefix")
        self.fake_process_in(b)
        self.docker.mounts = [str(b)]
        ok, why = W.done(self.cfg, self.host, str(a), apply=True)
        self.assertTrue(ok, why)
        self.assertTrue(b.exists())


class ReReviewFindings(GitCase):
    def test_a_failing_reflog_read_refuses_removal(self):
        p = self.worktree("reflog-broken")
        real = self.host.run
        def failing(args, cwd=None, check=False, timeout=600):
            if "-g" in args and "log" in args:
                return subprocess.CompletedProcess(args, 128, "", "fatal")
            return real(args, cwd=cwd, check=check, timeout=timeout)
        self.host.run = failing
        ok, why = W.done(self.cfg, self.host, str(p), apply=True)
        self.assertFalse(ok)
        self.assertTrue(any("reflog check failed" in w for w in why), why)

    def test_a_current_base_gets_no_env_file_at_all(self):
        self.cfg.env_file.write_text("X=1\n")
        p = W.create(self.cfg, self.host, "no-env", "claude", "x", branch=None, base="origin/main", pr=None, need_gib=0)
        self.assertFalse(os.path.lexists(p / ".env"))  # the test base has no loaders: nothing to link
