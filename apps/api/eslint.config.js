import base from '@ayvo/config/eslint/base';

/**
 * ADR 0039 (Finance is its own runtime unit): Finance never imports core modules. Allowed: shared
 * infrastructure (common, config, storage, redis), its own Prisma client, the shared HTTP setup
 * (app.setup), the permission decorators (metadata) and the session-cookie reader. The one-time,
 * privileged database setup may use the core Prisma client.
 * Known exception (pre-existing, to be removed): `database/operation-requests.service.js` is
 * allowed for its request hashing, but it imports PrismaService and so loads the core Prisma client
 * at runtime — moving `payloadHash`/`canonicalJson` to common/ removes it.
 */
const financeBoundary = {
  files: ['src/finance/**/*.ts'],
  ignores: ['src/finance/db-setup.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [
              '../*/**',
              '../*.js',
              '!../app.setup.js',
              '!../common/**',
              '!../config/**',
              '!../storage/**',
              '!../redis/**',
              '!../generated/finance-prisma',
              '!../generated/finance-prisma/**',
              '../generated/prisma/**',
              '!../identity/access.decorators.js',
              '!../identity/cookies.js',
              '!../database/operation-requests.service.js',
            ],
            message:
              'Finance never imports core modules (ADR 0039): use the core contract (CoreClient) or move a pure helper to common/.',
          },
        ],
      },
    ],
  },
};

export default [...base, financeBoundary];
