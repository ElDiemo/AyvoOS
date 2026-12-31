import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The PROD release runner (ADR 0056): the DEV deploy key's forced command (ayvo-prod-gate) and the
 * root-owned runner (ayvo-prod-release), run as the real scripts with test doubles for sudo,
 * runuser, git, id and the release script. Only an approved commit (on origin/main) is released,
 * only through its own deploy-prod.sh; the key never gets a shell.
 */
const root = resolve(import.meta.dirname, '../../..');
const dir = join(root, 'deploy/prod/host/release-runner');
const C = 'a'.repeat(40);

function sandbox(opts: { onMain?: boolean; existing?: string } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'ayvo-runner-'));
  const bin = join(tmp, 'bin');
  mkdirSync(bin);
  const log = join(tmp, 'calls.log');
  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  fake('sudo', `echo "sudo $*" >> ${log}`);
  fake('id', 'echo 0');
  fake('getent', `echo "ayvo:x:1000:1000::${tmp}/home:/bin/bash"`);
  fake('runuser', 'shift 2; exec "$@"');
  fake(
    'git',
    `echo "git $*" >> ${log}
case "$*" in
  *merge-base*) ${opts.onMain === false ? 'exit 1' : 'exit 0'} ;;
  *rev-parse*) echo "${opts.existing ?? C}" ;;
  *"status --porcelain"*) echo "" ;;
  *"worktree add"*) d="\${@: -2:1}"; mkdir -p "$d/scripts"; printf '#!/usr/bin/env bash\\necho "deploy-prod $*" >> ${log}\\n' > "$d/scripts/deploy-prod.sh"; chmod 755 "$d/scripts/deploy-prod.sh" ;;
esac
exit 0`,
  );
  const calls = () => {
    try {
      return readFileSync(log, 'utf8');
    } catch {
      return '';
    }
  };
  return { tmp, bin, calls };
}

const gate = (cmd: string, s = sandbox(), stdin = '') =>
  Object.assign(
    spawnSync('bash', [join(dir, 'ayvo-prod-gate')], {
      encoding: 'utf8',
      input: stdin,
      env: {
        ...process.env,
        PATH: `${s.bin}:${process.env.PATH}`,
        HOME: s.tmp,
        SSH_ORIGINAL_COMMAND: cmd,
      },
    }),
    { s },
  );

describe('ayvo-prod-gate: the forced command of the DEV deploy key', () => {
  it('release passes the arguments to the root-owned runner only', () => {
    const r = gate(`release ${C} --marketing --image-archive /home/ayvo/release/x.tar.gz`);
    expect(r.status).toBe(0);
    expect(r.s.calls()).toContain(
      `sudo -n /usr/local/sbin/ayvo-prod-release ${C} --marketing --image-archive /home/ayvo/release/x.tar.gz`,
    );
  });

  it.each([
    ['a shell', 'bash'],
    ['a command chain', `release ${C} --check; rm -rf /`],
    ['command substitution', `release ${C} $(id)`],
    ['nothing', ''],
    ['release without arguments', `release ${C}`],
  ])('refuses %s', (_, cmd) => {
    const r = gate(cmd);
    expect(r.status).not.toBe(0);
    expect(r.s.calls()).not.toContain('sudo');
  });

  it('upload accepts only DEV archive names and prints the SHA-256', () => {
    const s = sandbox();
    const ok = gate('upload marketing-0123456789ab-20261222T120000Z.tar.gz', s, 'archive-bytes');
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/^[0-9a-f]{64} .*marketing-0123456789ab-20261222T120000Z\.tar\.gz/);
    for (const bad of [
      '../evil.tar.gz',
      'marketing-x.tar.gz',
      'authorized_keys',
      '.ssh/authorized_keys',
    ]) {
      expect(gate(`upload ${bad}`, s, 'x').status, bad).not.toBe(0);
    }
  });
});

const runner = (args: string[], s = sandbox()) =>
  Object.assign(
    spawnSync('bash', [join(dir, 'ayvo-prod-release'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${s.bin}:${process.env.PATH}` },
    }),
    { s },
  );

describe('ayvo-prod-release: only approved commits, through their own deploy-prod.sh', () => {
  const script = readFileSync(join(dir, 'ayvo-prod-release'), 'utf8')
    .replace('readonly REPO=/opt/ayvo/repos/AyvoOS', 'readonly REPO=${TEST_REPO}')
    .replace('readonly LOG=/var/log/ayvo-prod-release.log', 'readonly LOG=${TEST_REPO}-runner.log')
    .replace(
      'dir="/opt/ayvo/repos/AyvoOS-release-${commit:0:7}"',
      'dir="${TEST_REPO}-release-${commit:0:7}"',
    );
  const run = (args: string[], s = sandbox()) => {
    const file = join(s.tmp, 'runner.sh');
    writeFileSync(file, script);
    return Object.assign(
      spawnSync('bash', [file, ...args], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${s.bin}:${process.env.PATH}`,
          TEST_REPO: join(s.tmp, 'repo'),
        },
      }),
      { s },
    );
  };

  it('a commit on origin/main: its checkout is created and its deploy-prod.sh runs with the arguments', () => {
    const r = run([C, '--enquiry-status']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.s.calls()).toContain('merge-base --is-ancestor');
    expect(r.s.calls()).toContain('deploy-prod --enquiry-status');
  });

  it('a commit not on origin/main: refused, nothing runs', () => {
    const r = run([C, '--check'], sandbox({ onMain: false }));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('not on origin/main');
    expect(r.s.calls()).not.toContain('deploy-prod');
  });

  it('a short or missing commit and missing arguments: refused', () => {
    expect(run(['abc', '--check']).status).not.toBe(0);
    expect(run([C]).status).not.toBe(0);
  });

  it('the original script is the one installed (paths unchanged)', () => {
    expect(runner(['x']).status).not.toBe(0); // usage error before anything
    expect(readFileSync(join(dir, 'sudoers'), 'utf8')).toMatch(
      /^ayvo ALL=\(root\) NOPASSWD: \/usr\/local\/sbin\/ayvo-prod-release$/m,
    );
    expect(readFileSync(join(dir, 'install.sh'), 'utf8')).toMatch(
      /command="\/usr\/local\/sbin\/ayvo-prod-gate",restrict,from="%s"/,
    );
  });
});
