# AYVO Claude Code guard (audit phase 1)

Technical enforcement of the hard rules for every Claude Code session on the DEV server, including subagents. Text instructions are not enough. It uses deterministic `PreToolUse` hooks with no model involved, plus deny rules in the root-owned managed settings, which have the highest precedence. An agent can neither edit nor switch off these settings.

## What it blocks (exit code 2, the reason goes to the model and the audit log)

| Area          | Blocked                                                                                                                                                                                                                                                          | Allowed                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Secrets       | Read/Edit/Grep of `/opt/ayvo/secrets/**`, `.env*` (not `.env.example`), private keys; shell readers (`cat`, `grep`, `cp`, …) of them; scripts that open them; `printenv` / bare `env`; `docker inspect` without `--format`; container `printenv` of secret names | `AYVO_ENV_FILE=/opt/ayvo/secrets/… pnpm test` (the path is passed, never printed); `ls` of the directory; public certificates |
| Database      | `DROP DATABASE/SCHEMA/TABLE/ROLE`, `TRUNCATE`, `ALTER TABLE … DROP`, `DELETE` without `WHERE`, `prisma migrate reset`, `db push --accept-data-loss`, `dropdb`                                                                                                    | the same on test databases and roles (patterns shared with `ops/dev-lifecycle`, doc 075)                                      |
| Volumes       | `docker volume rm/prune`, `system prune --volumes`, `compose down -v`                                                                                                                                                                                            | — (`ayvo-dev maintain` runs from cron, not from a session)                                                                    |
| Git / GitHub  | push to `main`, `--force`, `--mirror`, remote deletion; `gh pr merge` or the merge API outside `ayvo-gh`; `gh repo edit/delete`                                                                                                                                  | push of working branches, `--force-with-lease` on them, `AYVO_GH_ALLOW_MERGE=<n> ayvo-gh pr merge`                            |
| Public texts  | PR, issue and release bodies, titles and comments that contain secrets, internal addresses, the secrets path or a term from the private denylist; a body file that does not exist yet                                                                            | write the body file in one call, publish it in the next                                                                       |
| Commits       | staged additions that contain a secret format (test and fixture files excepted)                                                                                                                                                                                  | —                                                                                                                             |
| PROD          | `sudo`, `ssh`/`scp` to PROD hosts, running `deploy-prod.sh`                                                                                                                                                                                                      | DEV deploy scripts                                                                                                            |
| Configuration | editing `.github/workflows/**` without the owner's root-owned approval file `ci-edit`; editing `/etc/**`                                                                                                                                                         | —                                                                                                                             |

`SessionStart` warns when a `main` checkout is behind `origin/main`, so its CLAUDE.md may be outdated.

**Limits:**

- This is defence in depth against mistakes, not a sandbox.
- The agent user is in the `docker` group, which is root-equivalent on this host.
- A hook that cannot run (missing interpreter, timeout) is a non-blocking error in Claude Code. The guard itself fails closed on internal errors.
- Existing managed settings are merged, never replaced: every existing rule stays, the guard's are added, and a conflicting value (e.g. another `disableBypassPermissionsMode`) stops the installation before any write. Existing files and directories keep their owner, group and mode. A layout the agent user cannot read is refused, not changed.

- Not covered (static analysis): git aliases, `$'…'` quoting and brace expansion in paths, writes by arbitrary programs that only take a path inside a script.

Further limits: Bash is analysed as text. A determined detour, such as obfuscated code or variables built at runtime, is possible. CI, the `main` ruleset and `ayvo-gh` remain the authoritative barriers. The guard does not apply inside the night-shift container, which has its own allow-list (doc 024).

## Install (owner, once per change of the guard)

**Trust in the approved commit.** Root runs code of exactly one commit approved by the owner:

- `install.sh` from the checkout;
- `settings_merge.py` from the archive of that commit.

The hook itself always runs as the agent user. The agent user owns the checkout and runs git, so the anchors are:

- **The owner's comparison:** the commit SHA must match the merge commit of the PR on GitHub, and before sudo the checkout's `ops/claude-guard` must equal `origin/main`.
- **The installer's own checks** (all before the first write):
  - the commit is named as a full SHA and is on `origin/main`;
  - the checkout's `ops/claude-guard` equals that commit;
  - git runs as the agent user only, never as root and without changing `safe.directory`; replace objects are ignored.
- **Root's content check:** every unpacked file's git blob hash must match the commit's tree. Links, `export-subst` changes and extra or missing files are refused.
- **Tests:** the guard tests of that commit must pass, run as the agent user on a separate copy.

From the main checkout:

```bash
cd /opt/ayvo/repos/AyvoOS && git fetch origin && git merge --ff-only origin/main
git status                                     # clean
git diff origin/main -- ops/claude-guard        # empty
C=<merge commit of the PR, full SHA, compared with GitHub>
sudo ops/claude-guard/install.sh --check "$C"   # validates everything, writes nothing
sudo ops/claude-guard/install.sh --apply "$C"
```

Then start new Claude Code sessions; running sessions load the settings on restart.

**State and repeat runs.** The root-only record `/var/lib/ayvo-claude-guard` holds:

- whether managed settings existed before the first installation, with an exact copy (owner, mode, times);
- one metadata file with the hash of the installed managed settings, their owner, group and mode, and the commit (replaced in one rename).

Running `--apply` again repeats or updates the installation; like `--remove`, it refuses without writing anything when the installed settings changed since (content, owner, group or mode). An update keeps the last working program, settings and metadata until the new pair has passed its smoke test. Any failure after the first write restores them; on a first installation it restores the state before it.

**Uninstall** (needs no checkout): `sudo /usr/local/lib/ayvo-claude-guard/install.sh --remove`.

- It restores the managed settings exactly as before the first installation, or deletes them if there were none.
- It removes the program and the record. Approvals, the denylist and the audit log are kept.
- Repeating it, or running it where the guard was never installed, changes nothing.
- It refuses and changes nothing when the installed settings changed later (content, owner, group or mode — a narrowed mode is never widened again), the record or the original's copy is missing or damaged, or a leftover of an interrupted run exists.

**Manual recovery** (only after a refusal or "ROLLBACK INCOMPLETE"):

1. Read the listed reason.
2. Compare `/etc/claude-code/managed-settings.json` with `/var/lib/ayvo-claude-guard/original.json`. If the record says `absent`, there were no managed settings before.
3. Restore the intended file with `cp -p`, remove the listed leftover (`*.guard-tmp`, `ayvo-claude-guard.prev`/`.new`, `managed.prev`), and run `--remove` or `--apply` again.

**Approval for one consented CI change:**

```bash
sudo touch /etc/ayvo/claude-guard/approvals/ci-edit
```

When the change is merged, run `sudo rm …/ci-edit`.

**Private denylist:** `sudo editor /etc/ayvo/claude-guard/public-denylist.txt`, one term per line. Use it for figures, customer names and internal host names that must never reach the public repository.

## Evidence

- **Unit tests:** `pnpm --filter @ayvo/claude-guard test`. They cover the blocked cases, everyday commands that must stay allowed, the exit code, fail-closed behaviour and pattern parity with `ops/dev-lifecycle`. `tests/test_install.py` runs the installer's whole lifecycle as an ordinary user on fictitious system files under a temporary root (`AYVO_GUARD_TEST_ROOT`): first installation, repeat, update, failures injected at each step, removal (repeated, without installation, without a backup, after another edit), the commit and archive checks, and the owner, group and mode of existing files and directories at every step.
- **Replay** of 30 658 historical tool calls from the DEV sessions:
  - the remaining blocks are secret reads (forbidden today), destructive SQL on non-test databases, `sudo`, PROD access, and push to `main`;
  - the publish-in-one-call pattern changes to write first, then publish.
- **Audit:** `/opt/ayvo/state/claude-guard/audit.jsonl` holds one line per block with the time, the tool and the reason. The tool input is not stored.
