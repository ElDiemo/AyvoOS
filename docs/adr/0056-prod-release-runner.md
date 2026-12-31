# ADR 0056: Releasing approved commits on PROD from the DEV session

- **Status:** Accepted (owner 2026-12-22: "Yes, set it up" – the DEV session deploys PROD after the owner's GO).
- **Context:** Releases were run by the owner pasting command blocks on AyvoOS-PROD. It was slow and
  error-prone (a block run on DEV, a stale checkout). The owner asked that Claude, in the DEV session,
  can run PROD releases itself — still only after the owner's explicit GO in the chat.

## Decision

1. **A dedicated SSH key** on DEV (`~/.ssh/ayvo-prod-deploy`, ed25519) is accepted by `ayvo` on PROD
   only from DEV's tailnet address, with `restrict` (no shell, pty or forwarding) and the forced
   command `/usr/local/sbin/ayvo-prod-gate`. The key never gets a shell.
2. **The gate** allows three requests: `release <commit40> <deploy-prod.sh args>`, `upload <DEV archive
name>` (stdin to `~ayvo/release/`, SHA-256 printed) and `status`. Every argument must match
   `[A-Za-z0-9._/:=@+-]`; anything else is refused.
3. **The release runner** `/usr/local/sbin/ayvo-prod-release` (root-owned) is the only command `ayvo`
   may run with sudo without a password. It refuses a commit that origin/main does not contain,
   creates (as `ayvo`) or verifies the release checkout `/opt/ayvo/repos/AyvoOS-release-<commit7>`
   (exactly that commit, clean tree) and runs that checkout's `scripts/deploy-prod.sh` — the same
   script and checks as a manual release. Every call is logged to `/var/log/ayvo-prod-release.log`.
4. Installed once by the owner: `sudo bash deploy/prod/host/release-runner/install.sh '<public key>'`;
   removed with `--remove`. Claude Code additionally needs a permission rule for `ssh`/`scp` with that
   key to PROD.

## Consequences

- Only merged (approved) code runs as root on PROD through this path; archives are still checked by
  SHA-256 and image ID by deploy-prod.sh.
- The key cannot change a release checkout between the runner's check and the run (no shell). A
  person with a real `ayvo` shell on PROD could — as with today's manual releases, where root runs
  the `ayvo`-owned checkout.
- Whoever controls the DEV `ayvo` account can trigger releases of approved commits, rollbacks and
  the other deploy-prod.sh modes (including a rollback to an older approved release). The owner's GO
  in the chat remains a working rule, not a technical control.
- Removal: `install.sh --remove` deletes the sudo rule, both commands and the key line.
