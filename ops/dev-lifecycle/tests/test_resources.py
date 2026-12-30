import datetime as dt
from unittest import mock

from support import GitCase

from ayvo_dev import databases, docker_retain, health, space
from ayvo_dev.core import iso, utcnow

OLD = "2026-01-01T00:00:00Z"


class Databases(GitCase):
    def rows(self, *rows):
        self.docker.psql_rows = [list(map(str, r)) for r in rows]

    def test_only_idle_old_test_databases_are_candidates(self):
        young = iso(utcnow() - dt.timedelta(hours=1))
        self.rows(["ayvo_test_0123456789ab", 0, 10, OLD, ""],
                  ["ayvo_test_aaaaaaaaaaaa", 1, 10, OLD, ""],
                  ["ayvo_test_bbbbbbbbbbbb", 0, 10, young, ""],
                  ["ayvo_test_r3a_devcopy_1122", 0, 10, OLD, ""],
                  ["ayvo_dev", 0, 10, OLD, ""],
                  ["ayvo_customer_copy", 0, 10, OLD, ""])
        inv = {r["name"]: r["why"] for r in databases.inventory(self.cfg, databases.Psql(self.cfg, self.docker))}
        self.assertEqual(inv["ayvo_test_0123456789ab"], [])
        self.assertIn("1 connection(s)", inv["ayvo_test_aaaaaaaaaaaa"])
        self.assertTrue(any("younger" in w for w in inv["ayvo_test_bbbbbbbbbbbb"]))
        self.assertTrue(any("never" in w for w in inv["ayvo_test_r3a_devcopy_1122"]))
        self.assertTrue(any("never" in w for w in inv["ayvo_dev"]))
        self.assertTrue(any("person decides" in w for w in inv["ayvo_customer_copy"]))

    def test_dry_run_drops_nothing_and_apply_never_forces(self):
        self.rows(["ayvo_test_0123456789ab", 0, 10, OLD, ""])
        psql = databases.Psql(self.cfg, self.docker)
        out = databases.clean(self.cfg, psql, apply=False)
        self.assertEqual(out["would_drop"], ["ayvo_test_0123456789ab"])
        self.assertEqual(self.docker.executed, [])
        databases.clean(self.cfg, psql, apply=True, backup=False)
        self.assertEqual(self.docker.executed, ['DROP DATABASE "ayvo_test_0123456789ab"'])
        self.assertNotIn("FORCE", " ".join(self.docker.executed).upper())


class DockerRetention(GitCase):
    def test_keeps_containers_rollbacks_newest_and_configured_ids(self):
        P = "ayvo-dev-preview/api"
        self.docker.images = [{"repo": P, "tag": f"t{i}", "id": "sha256:" + (str(i) * 64), "created": f"2026-12-{10 + i:02d}"} for i in range(8)]
        self.docker.images.append({"repo": "postgres", "tag": "18", "id": "sha256:" + "f" * 64, "created": "2026-01-01"})
        self.docker.containers = {"c1": "sha256:" + "0" * 64}         # oldest image still runs
        (self.cfg.deploy_log_dir / "deployments-dev-preview.log").write_text(
            "2026-12-11T00:00:00Z SUCCESS tag=t1 git=x mode=deploy\n")
        self.cfg.keep_image_ids = ("2" * 12,)
        p = docker_retain.plan(self.cfg, self.docker)
        kept = {i["tag"] for i in p["keep"]}
        self.assertEqual(kept, {"t0", "t1", "t2", "t5", "t6", "t7"})
        self.assertEqual({i["tag"] for i in p["remove"]}, {"t3", "t4"})
        docker_retain.retain(self.cfg, apply=False, run=self.docker)
        self.assertFalse(any(c[1:3] == ["image", "rm"] for c in self.docker.calls))
        docker_retain.retain(self.cfg, apply=True, run=self.docker)
        removed = [c[-1] for c in self.docker.calls if c[1:3] == ["image", "rm"]]
        self.assertEqual(sorted(removed), [f"{P}:t3", f"{P}:t4"])
        self.assertTrue(any(c[1:3] == ["builder", "prune"] and "until=168h" in c for c in self.docker.calls))


class SpaceAndHealth(GitCase):
    def test_space_check_blocks_at_critical_and_when_too_little_free(self):
        with mock.patch.object(space, "usage", return_value={"free": 50 * 2 ** 30, "used_pct": 91, "inodes_pct": 10, "total": 1}):
            with self.assertRaises(space.SpaceError):
                space.check(self.cfg, 1)
        with mock.patch.object(space, "usage", return_value={"free": 2 * 2 ** 30, "used_pct": 40, "inodes_pct": 10, "total": 1}):
            with self.assertRaises(space.SpaceError):
                space.check(self.cfg, 10)
            self.assertTrue(space.check(self.cfg, 1))

    def metrics(self, disk):
        return {"disk_pct": disk, "inodes_pct": 10, "swap_pct": 0, "mem_avail_pct": 50, "load_per_cpu": 0.2,
                "containers_bad": [], "worktrees_unmanaged": 0, "reboot_required_since": None}

    def test_thresholds(self):
        lv = lambda d: health.evaluate(self.cfg, self.metrics(d)).get("disk", ("OK",))[0]
        self.assertEqual([lv(69), lv(70), lv(80), lv(90)], ["OK", "WARN", "HIGH", "CRITICAL"])

    def test_alert_only_on_change(self):
        sent = []
        with mock.patch.object(health, "collect", side_effect=lambda *a, **k: self.metrics(85)), \
             mock.patch.object(health, "send", side_effect=lambda cfg, s, b: sent.append(s) or "sent"):
            health.run_check(self.cfg)
            health.run_check(self.cfg)
        self.assertEqual(len(sent), 1)
        self.assertIn("disk HIGH", sent[0])
        # 30 minutes later (the rate-limit window has passed)
        import json as _j
        (self.cfg.state_dir / "alert-state.json").write_text(_j.dumps({"sent": [iso(utcnow() - dt.timedelta(hours=1))]}))
        with mock.patch.object(health, "collect", side_effect=lambda *a, **k: self.metrics(40)), \
             mock.patch.object(health, "send", side_effect=lambda cfg, s, b: sent.append(s) or "sent"):
            health.run_check(self.cfg)
        self.assertIn("resolved", sent[-1])


class MailRateLimit(GitCase):
    def test_flapping_problems_do_not_flood_the_mailbox(self):
        sent = []
        metrics = iter([85, 40, 85, 40, 85])
        def m(*a, **k):
            d = next(metrics)
            return {"disk_pct": d, "inodes_pct": 10, "swap_pct": 0, "mem_avail_pct": 50, "load_per_cpu": 0.2,
                    "containers_bad": [], "worktrees_unmanaged": 0, "reboot_required_since": None}
        with mock.patch.object(health, "collect", side_effect=m), \
             mock.patch.object(health, "send", side_effect=lambda cfg, s, b: sent.append(s) or "sent"):
            for _ in range(5):
                health.run_check(self.cfg)
        self.assertEqual(len(sent), 1)  # one mail, the rest held back within 30 minutes
        self.assertIn("HELD BACK", (self.cfg.state_dir / "alerts.log").read_text())

    def test_a_new_critical_problem_is_never_held_back(self):
        sent = []
        seq = iter([75, 95])
        def m(*a, **k):
            return {"disk_pct": next(seq), "inodes_pct": 10, "swap_pct": 0, "mem_avail_pct": 50, "load_per_cpu": 0.2,
                    "containers_bad": [], "worktrees_unmanaged": 0, "reboot_required_since": None}
        with mock.patch.object(health, "collect", side_effect=m), \
             mock.patch.object(health, "send", side_effect=lambda cfg, s, b: sent.append(s) or "sent"):
            health.run_check(self.cfg)
            health.run_check(self.cfg)
        self.assertEqual(len(sent), 2)
        self.assertIn("CRITICAL", sent[1])


class Housekeeping(GitCase):
    def test_own_logs_rotate_and_never_grow_without_bound(self):
        from ayvo_dev.core import rotate_if_large
        log = self.tmp / "state" / "cron.log"
        log.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(5):
            log.write_bytes(b"x" * 2048)
            rotate_if_large(log, max_bytes=1024, keep=3)
        names = sorted(p.name for p in log.parent.glob("cron.log*"))
        self.assertEqual(names, ["cron.log.1", "cron.log.2", "cron.log.3"])

    def test_a_failed_maintenance_and_large_backups_are_alerts(self):
        m = {"disk_pct": 30, "inodes_pct": 10, "swap_pct": 0, "mem_avail_pct": 50, "load_per_cpu": 0.2,
             "containers_bad": [], "worktrees_unmanaged": 0, "reboot_required_since": None,
             "maintain_error": "Busy: deployment", "backups_gib": 12.0, "state_mib": 1}
        p = health.evaluate(self.cfg, m)
        self.assertEqual(p["maintenance"][0], "HIGH")
        self.assertEqual(p["backups"][0], "WARN")
