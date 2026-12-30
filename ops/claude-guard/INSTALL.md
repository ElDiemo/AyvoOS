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
- Installing replaces existing managed settings; the previous file is kept as `.pre-guard`.

- Not covered (static analysis): git aliases, `$'…'` quoting and brace expansion in paths, writes by arbitrary programs that only take a path inside a script.

Further limits: Bash is analysed as text. A determined detour, such as obfuscated code or variables built at runtime, is possible. CI, the `main` ruleset and `ayvo-gh` remain the authoritative barriers. The guard does not apply inside the night-shift container, which has its own allow-list (doc 024).

## Install (owner, once per change of the guard)

Before running sudo, check that the checkout is unchanged: `git -C /opt/ayvo/repos/AyvoOS status` must be clean and `git -C /opt/ayvo/repos/AyvoOS diff origin/main -- ops/claude-guard` empty. Both the checkout and the archive's git run as the agent user, so the installed content is only as trustworthy as that account (the same limit as the docker group).

From the main checkout, **at a merged commit**. The script installs only committed content (`git archive HEAD`), runs the tests as the agent user and puts the copy under root-owned `/usr/local/lib/ayvo-claude-guard`:

```bash
cd /opt/ayvo/repos/AyvoOS && git merge --ff-only origin/main
sudo ops/claude-guard/install.sh --check
sudo ops/claude-guard/install.sh --apply
```

Then start new Claude Code sessions; running sessions load the settings on restart. To uninstall: `sudo ops/claude-guard/install.sh --remove`. That restores the previous managed settings and keeps the audit log.

**Approval for one consented CI change:**

```bash
sudo touch /etc/ayvo/claude-guard/approvals/ci-edit
```

When the change is merged, run `sudo rm …/ci-edit`.

**Private denylist:** `sudo editor /etc/ayvo/claude-guard/public-denylist.txt`, one term per line. Use it for figures, customer names and internal host names that must never reach the public repository.

## Evidence

- **Unit tests:** `pnpm --filter @ayvo/claude-guard test`. They cover the blocked cases, everyday commands that must stay allowed, the exit code, fail-closed behaviour and pattern parity with `ops/dev-lifecycle`.
- **Replay** of 30 658 historical tool calls from the DEV sessions:
  - the remaining blocks are secret reads (forbidden today), destructive SQL on non-test databases, `sudo`, PROD access, and push to `main`;
  - the publish-in-one-call pattern changes to write first, then publish.
- **Audit:** `/opt/ayvo/state/claude-guard/audit.jsonl` holds one line per block with the time, the tool and the reason. The tool input is not stored.
