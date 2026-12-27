import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The website's enquiry intake on PROD (ADR 0054, docs/036 §11): its Compose service and edge
 * routes, and the release steps of scripts/deploy-prod.sh run as the real functions taken from the
 * script (only `curl` / `docker` get test doubles), plus the host check of the timer.
 */
const root = resolve(import.meta.dirname, '../../..');
const script = readFileSync(join(root, 'scripts/deploy-prod.sh'), 'utf8');
const compose = readFileSync(join(root, 'deploy/prod/compose.marketing.yml'), 'utf8');
const edge = readFileSync(join(root, 'deploy/prod/sites/marketing.caddy'), 'utf8');
const check = join(root, 'deploy/prod/host/enquiry-check/ayvo-prod-enquiry-check');
const bash = (body: string, env: Record<string, string> = {}) =>
  spawnSync('bash', ['-c', body], { encoding: 'utf8', env: { ...process.env, ...env } });

function fn(name: string): string {
  const i = script.indexOf(`\n${name}() {`);
  expect(i, name).toBeGreaterThan(0);
  return script.slice(i + 1, script.indexOf('\n}\n', i) + 2);
}
const HELPERS = [
  'set -Eeuo pipefail',
  'log() { echo "LOG $*"; }',
  'ok() { echo "OK $*"; }',
  'warn() { echo "WARN $*"; }',
  'die() { echo "DIE $*"; exit 1; }',
].join('\n');
const block = (mode: string) => {
  const at = script.indexOf(`\n  ${mode})\n`);
  expect(at, mode).toBeGreaterThan(0);
  return script.slice(at, script.indexOf('\n    ;;\n', at));
};

describe('compose and edge: prepared, never started implicitly', () => {
  const service = compose.slice(
    compose.indexOf('\n  enquiry:\n'),
    compose.indexOf('\n  qr-edge:\n'),
  );

  it('only behind its own profile, production settings, no simulation, read-only and unprivileged', () => {
    expect(service).toMatch(/profiles:\n\s+- enquiry\n/);
    expect(service).toMatch(/ENQUIRY_ENV: production\n/);
    expect(service).toMatch(/ENQUIRY_MAIL: google-relay\n/);
    expect(service).toMatch(/ENQUIRY_MAIL_TO: hello@ayvo\.co\n/);
    expect(service).toMatch(/ENQUIRY_ORIGIN: https:\/\/\$\{MARKETING_DOMAIN:-\}\n/);
    expect(service.replace(/^\s*#.*$/gm, '')).not.toMatch(/simulation|test-smtp|dev\.ayvo|8443/);
    expect(service).toMatch(/read_only: true[^]*cap_drop:\n\s+- ALL/);
    expect(compose).toMatch(/volumes:\n\s+# [^\n]*\n\s+enquiry-spool:/);
    const marketing = compose.slice(
      compose.indexOf('\n  marketing:\n'),
      compose.indexOf('\n  enquiry:\n'),
    );
    expect(marketing.replace(/^\s*#.*$/gm, '')).not.toMatch(/enquiry-egress/);
  });

  it('the edge forwards exactly POST /enquiry and GET /enquiry/token on the apex, capped, without credentials', () => {
    const routes = [...edge.matchAll(/\n\t@(enquiry_\w+) \{\n([^]*?\n)\t\}/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(routes.map((r) => r[0])).toEqual(['enquiry_post', 'enquiry_token']);
    expect(routes[0]?.[1]).toMatch(
      /host \{\$MARKETING_DOMAIN\}\n\s+method POST\n\s+path \/enquiry\n/,
    );
    expect(routes[1]?.[1]).toMatch(
      /host \{\$MARKETING_DOMAIN\}\n\s+method GET\n\s+path \/enquiry\/token\n/,
    );
    expect(edge).toMatch(/max_size 16KB/);
    expect(
      (
        edge.match(
          /reverse_proxy enquiry:8081 \{\n\s+header_up -Cookie\n\s+header_up -Authorization/g,
        ) ?? []
      ).length,
    ).toBe(2);
    expect(edge.indexOf('@enquiry_post')).toBeLessThan(edge.indexOf('@read {'));
  });

  it('an OS deployment never starts the intake; only --enquiry* does, with its profile', () => {
    expect(fn('start_services')).not.toMatch(/enquiry|--profile/);
    expect(fn('start_enquiry')).toMatch(
      /compose --profile enquiry up -d --no-build --no-deps enquiry/,
    );
    expect(script).toMatch(/ENQUIRY_RELEASE="\$\(current_enquiry \|\| true\)"/);
    expect(fn('compose')).toMatch(/ENQUIRY_RELEASE=\$\{ENQUIRY_RELEASE:-none\}/);
  });

  it('--help shows the enquiry steps and still the environment section', () => {
    const range = fn('usage').match(/sed -n '(\d+),(\d+)p'/);
    expect(range).not.toBeNull();
    const help = script
      .split('\n')
      .slice(Number(range?.[1]) - 1, Number(range?.[2]))
      .join('\n');
    expect(help).toMatch(/--enquiry --image-archive/);
    expect(help).toMatch(/--enquiry-stop/);
    expect(help).toMatch(/AYVO_PROD_DIR/);
    expect(help.split('\n').every((l) => l.startsWith('#'))).toBe(true);
  });
});

describe('the release flow', () => {
  it('SUCCESS only after the HTTPS check; a failed check is recorded UNVERIFIED and stopped', () => {
    const b = block('enquiry | enquiry-rollback');
    const at = (s: string) => b.indexOf(s);
    expect(at('enquiry_sender')).toBeGreaterThan(0);
    expect(at('check_release')).toBeGreaterThan(at('load_enquiry_image'));
    expect(at('start_enquiry')).toBeGreaterThan(at('validate_compose'));
    expect(at('verify_enquiry_release')).toBeGreaterThan(at('start_enquiry'));
    expect(at('record_enquiry UNVERIFIED')).toBeGreaterThan(at('verify_enquiry_release'));
    expect(b.slice(at('record_enquiry UNVERIFIED'))).toMatch(/stop_enquiry/);
    expect(at('record_enquiry SUCCESS')).toBeGreaterThan(at('record_enquiry UNVERIFIED'));
  });

  it('a stop removes only the intake and keeps its volume', () => {
    const b = block('enquiry-stop');
    expect(b).toMatch(/stop_enquiry/);
    expect(b).toMatch(/record_enquiry STOPPED/);
    expect(fn('stop_enquiry')).not.toMatch(/volume|down|prune/);
  });
});

describe('enquiry_sender: an approved address, never a guess', () => {
  const run = (prod: string, auth: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'ayvo-enq-sender-'));
    writeFileSync(join(dir, 'prod.env'), prod);
    writeFileSync(join(dir, 'prod-auth.env'), auth);
    return bash(
      `${HELPERS}\nSECRETS=${dir}\n${fn('env_value')}\n${fn('enquiry_sender')}\nenquiry_sender; echo "FROM $ENQUIRY_MAIL_FROM"`,
    );
  };
  it('ENQUIRY_MAIL_FROM of prod.env wins', () => {
    expect(
      run('ENQUIRY_MAIL_FROM=web@ayvo.example\n', 'AUTH_MAIL_FROM=os@ayvo.example\n').stdout,
    ).toContain('FROM web@ayvo.example');
  });
  it('else the approved OS sender', () => {
    expect(
      run('MARKETING_DOMAIN=ayvo.example\n', 'AUTH_MAIL_FROM=os@ayvo.example\n').stdout,
    ).toContain('FROM os@ayvo.example');
  });
  it('no valid address: refused', () => {
    const res = run('ENQUIRY_MAIL_FROM=not-an-address\n', '');
    expect(res.stdout).toContain('DIE');
    expect(res.stdout).not.toMatch(/^FROM /m);
  });
});

describe('verify_enquiry_release: valid HTTPS, refusals, nothing stored', () => {
  const APEX = 'ayvo.example.test';
  function stub(over: Record<string, string> = {}, failTls = false) {
    // key: "<METHOD> <url> <origin>" → "<status>|<body>"
    const answers: Record<string, string> = {
      [`GET https://${APEX}/enquiry/token https://${APEX}`]: '200|{"token":"1.abc.DEF-_"}',
      [`POST https://${APEX}/enquiry https://${APEX}`]: '400|{"status":"invalid"}',
      [`POST https://${APEX}/enquiry https://example.invalid`]: '403|{"status":"forbidden"}',
      [`PUT https://${APEX}/enquiry -`]: '405|',
      [`POST https://www.${APEX}/enquiry -`]: '405|',
      [`GET https://${APEX}/healthz -`]: '404|Not found',
      ...over,
    };
    const cases = Object.entries(answers)
      .map(([k, v]) => `    "${k}") a='${v}' ;;`)
      .join('\n');
    return `
curl() {
  local method=GET url="" origin=- fmt="" out="" a
  while (($#)); do
    case $1 in
      -X) method=$2; shift ;;
      -H) [[ $2 == Origin:* ]] && origin=\${2#Origin: }; shift ;;
      -w) fmt=$2; shift ;;
      -o) out=$2; shift ;;
      --data|--resolve|--max-time) shift ;;
      https://*) url=$1 ;;
    esac
    shift
  done
  ${failTls ? 'return 60' : ''}
  case "$method $url $origin" in
${cases}
    *) a='404|' ;;
  esac
  if [[ -n $fmt ]]; then printf '%s' "\${a%%|*}"; else printf '%s' "\${a#*|}"; fi
}`;
  }
  const verify = (over: Record<string, string> = {}, failTls = false) =>
    bash(
      `${HELPERS}\n${stub(over, failTls)}\nMARKETING_DOMAIN=${APEX}\n${fn('verify_enquiry_release')}\n` +
        `if (verify_enquiry_release 192.0.2.10); then echo RECORD SUCCESS; else echo RECORD UNVERIFIED; fi`,
    );

  it('everything right: verified', () => {
    expect(verify().stdout).toContain('RECORD SUCCESS');
  });

  it.each([
    ['no valid HTTPS', {}, true],
    [
      'no token',
      { [`GET https://${APEX}/enquiry/token https://${APEX}`]: '503|{"status":"unavailable"}' },
      false,
    ],
    [
      'an incomplete enquiry accepted',
      { [`POST https://${APEX}/enquiry https://${APEX}`]: '202|{}' },
      false,
    ],
    [
      'another origin accepted',
      { [`POST https://${APEX}/enquiry https://example.invalid`]: '400|{}' },
      false,
    ],
    ['reachable on www', { [`POST https://www.${APEX}/enquiry -`]: '400|{}' }, false],
    [
      'health exposed',
      { [`GET https://${APEX}/healthz -`]: '200|{"status":"ok","pending":0}' },
      false,
    ],
  ] as const)('%s: refused', (_, over, tls) => {
    const res = verify(over, tls);
    expect(res.stdout).toContain('DIE');
    expect(res.stdout).toContain('RECORD UNVERIFIED');
  });
});

describe('check_enquiry_archive: exactly the approved archive, before anything is loaded', () => {
  const ID = `sha256:${'a'.repeat(64)}`;
  const TAG = 'ayvo-dev-preview/enquiry:0123456789ab-20261222T120000Z';
  function archive(manifest: unknown): { file: string; sum: string } {
    const dir = mkdtempSync(join(tmpdir(), 'ayvo-enq-archive-'));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
    const file = join(dir, 'image.tar');
    expect(spawnSync('tar', ['-cf', file, '-C', dir, 'manifest.json']).status).toBe(0);
    return { file, sum: createHash('sha256').update(readFileSync(file)).digest('hex') };
  }
  const run = (file: string, sum: string) =>
    bash(
      `${HELPERS}\ndocker() { return 1; }\n${fn('check_enquiry_archive').replace(
        'readonly ',
        '',
      )}\nENQUIRY_ARCHIVE_REPO=ayvo-dev-preview/enquiry\n` +
        `check_enquiry_archive ${file} ${ID} sha256:${sum}; echo "TAG $ENQUIRY_ARCHIVE_TAG"`,
    );
  const good = [{ Config: `blobs/sha256/${'a'.repeat(64)}`, RepoTags: [TAG] }];

  it('the accepted archive passes', () => {
    const a = archive(good);
    expect(run(a.file, a.sum).stdout).toContain(`TAG ${TAG}`);
  });
  it('another SHA-256: refused', () => {
    const a = archive(good);
    expect(run(a.file, 'b'.repeat(64)).stdout).toContain('DIE');
  });
  it('a portal (or any other) tag: refused', () => {
    const a = archive([
      { ...good[0], RepoTags: ['ayvo-dev-preview/portal-web:0123456789ab-20261222T120000Z'] },
    ]);
    expect(run(a.file, a.sum).stdout).toContain('DIE');
  });
  it('a second tag: refused', () => {
    const a = archive([{ ...good[0], RepoTags: [TAG, 'ayvo-prod/enquiry:x'] }]);
    expect(run(a.file, a.sum).stdout).toContain('DIE');
  });
  it('another image: refused', () => {
    const a = archive([{ ...good[0], Config: `blobs/sha256/${'c'.repeat(64)}` }]);
    expect(run(a.file, a.sum).stdout).toContain('DIE');
  });
});

describe('the host check (ayvo-prod-enquiry-check)', () => {
  function run(opts: { log?: string; state?: string; health?: string }) {
    const dir = mkdtempSync(join(tmpdir(), 'ayvo-enq-check-'));
    mkdirSync(join(dir, 'state'));
    if (opts.log !== undefined) writeFileSync(join(dir, 'state/enquiry.log'), opts.log);
    mkdirSync(join(dir, 'bin'));
    const docker = join(dir, 'bin/docker');
    writeFileSync(
      docker,
      `#!/usr/bin/env bash
case $1 in
  inspect) ${opts.state ? `printf '%s' '${opts.state}'` : 'exit 1'} ;;
  exec) printf '%s' '${opts.health ?? ''}' ;;
esac
`,
    );
    chmodSync(docker, 0o755);
    return spawnSync('bash', [check], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, AYVO_PROD_DIR: dir },
    });
  }
  const OK = '{"status":"ok","pending":0,"oldestPendingMs":0,"failed":1,"failedRecent":0}';

  it('never deployed or stopped on purpose: quiet', () => {
    expect(run({}).status).toBe(0);
    expect(run({ log: 'r 2026 STOPPED image=none\n' }).status).toBe(0);
  });
  it('running and healthy: ok, counts only', () => {
    const res = run({ log: 'r 2026 SUCCESS image=x\n', state: 'running healthy', health: OK });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('pending=0');
  });
  it('should run but is absent or unhealthy: fails', () => {
    expect(run({ log: 'r 2026 SUCCESS image=x\n' }).status).toBe(1);
    expect(
      run({ log: 'r 2026 SUCCESS image=x\n', state: 'running unhealthy', health: OK }).status,
    ).toBe(1);
  });
  it('a recent delivery failure: fails without printing an enquiry', () => {
    const res = run({
      log: 'r 2026 SUCCESS image=x\n',
      state: 'running healthy',
      health: '{"status":"degraded","pending":0,"oldestPendingMs":0,"failed":1,"failedRecent":1}',
    });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('ENQUIRY_ALERT');
    expect(res.stderr).toContain('failed=1');
    expect(res.stderr).not.toMatch(/@/);
  });
});
