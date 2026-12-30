import base from '@ayvo/config/eslint/base';

/**
 * ADR 0039 (Finance is its own runtime unit): Finance never imports core modules. Allowed: shared
 * infrastructure (common, config, storage, redis), its own Prisma client, the permission
 * decorators (metadata), the session-cookie reader and the pure idempotency helpers. The one-time,
 * privileged database setup may use the core Prisma client.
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
              '!../common/**',
              '!../config/**',
              '!../storage/**',
              '!../redis/**',
              '!../generated',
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
