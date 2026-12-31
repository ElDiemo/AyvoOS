# Architecture Decision Records

This directory holds the Architecture Decision Records (ADRs) for AYVO OS.
An ADR captures one significant architectural decision: the context, the
decision itself, its consequences and the alternatives that were rejected.

## Process

1. Copy `0000-template.md` to the next free number: `NNNN-short-title.md`.
2. Start with status **Proposed**. Discuss and review it like code.
3. Once agreed, set status to **Accepted** with the date.
4. Never rewrite the decision of an Accepted ADR. If a decision changes,
   write a new ADR that **supersedes** the old one and mark the old one
   `Superseded by ADR NNNN`. Typo fixes and clarifications are fine.
5. Reference ADRs from code reviews and docs when a change touches the
   decision.

Status values: `Proposed`, `Accepted`, `Rejected`, `Deprecated`,
`Superseded by ADR NNNN`.

## Index

| ADR                                                        | Title                                                                    | Status                                                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| [0001](0001-modular-monolith.md)                           | Modular monolith                                                         | Accepted — confirmed by owner 2026-10-10                                                  |
| [0002](0002-postgresql-source-of-truth.md)                 | PostgreSQL as the source of truth                                        | Accepted — confirmed by owner 2026-10-10                                                  |
| [0003](0003-nextjs-and-nestjs.md)                          | Next.js + NestJS in a TypeScript monorepo                                | Accepted — confirmed by owner 2026-10-10                                                  |
| [0004](0004-crate-as-primary-logistics-unit.md)            | Crate as the primary logistics unit                                      | Superseded by [0021](0021-crate-capacity-and-circulation-cycle.md)                        |
| [0005](0005-permanent-bottle-identity.md)                  | Permanent bottle identity                                                | Accepted — confirmed by owner 2026-10-10                                                  |
| [0006](0006-auditable-lifecycle-history.md)                | Immutable, auditable lifecycle history                                   | Accepted — confirmed by owner 2026-10-10                                                  |
| [0007](0007-separate-billing-from-logistics.md)            | Separate billing from logistics                                          | Accepted — confirmed by owner 2026-10-10                                                  |
| [0008](0008-dev-prod-separation.md)                        | DEV / PROD separation                                                    | Accepted — confirmed by owner 2026-10-10                                                  |
| [0009](0009-prisma-orm.md)                                 | Prisma as ORM and migration tool                                         | Accepted — confirmed by owner 2026-10-10                                                  |
| [0010](0010-redis-non-authoritative.md)                    | Redis is never authoritative                                             | Accepted — confirmed by owner 2026-10-10                                                  |
| [0011](0011-bottle-terminal-states-and-reuse-cycles.md)    | Bottle terminal states and reuse cycles                                  | Accepted — confirmed by owner 2026-10-10                                                  |
| [0012](0012-turborepo-agent-guidance-disabled.md)          | Turborepo agent guidance disabled; CLAUDE.md canonical                   | Accepted — confirmed by owner 2026-10-10                                                  |
| [0013](0013-dev-preview-deployment.md)                     | DEV preview deployment: Caddy, same-origin API, Basic Auth               | Accepted 2026-10-10; public reachability superseded by 0026                               |
| [0014](0014-public-qr-identity-and-url.md)                 | Public QR identity, URL format, DEV/production separation                | Accepted — QR size/EC still provisional                                                   |
| [0015](0015-immutable-label-template-versions.md)          | Immutable label template versions, reproducible print jobs               | Accepted — confirmed by owner 2026-10-10                                                  |
| [0016](0016-file-storage-abstraction.md)                   | File storage abstraction                                                 | Accepted for DEV; production blocker                                                      |
| [0017](0017-authentication-and-authorization-blocker.md)   | Authentication and authorization (provider not selected)                 | Superseded (provider) by [0022](0022-external-oidc-authentication.md); requirements stand |
| [0018](0018-github-app-automation.md)                      | GitHub automation through a repository-scoped GitHub App                 | Accepted — confirmed by owner 2026-10-11                                                  |
| [0019](0019-inventory-ledger-and-idempotent-operations.md) | Inventory ledger, protected balances, idempotent operations              | Accepted — confirmed by owner 2026-10-11                                                  |
| [0020](0020-operational-modules-and-application-shell.md)  | Operational modules (Sklad, Výroba) and the application shell            | Accepted — directed by owner 2026-10-11                                                   |
| [0021](0021-crate-capacity-and-circulation-cycle.md)       | Crate capacity 40 and the full-circulation crate cycle                   | Accepted — confirmed by owner 2026-10-11                                                  |
| [0022](0022-external-oidc-authentication.md)               | External OIDC authentication; authorization in AYVO OS                   | Accepted — implemented (doc 021), DEV activation pending WorkOS                           |
| [0023](0023-sites-as-operational-boundary.md)              | Sites as the top-level operational boundary                              | Accepted — directed by owner 2026-10-12; foundation implemented (doc 022)                 |
| [0024](0024-custom-roles-and-permission-catalogue.md)      | Custom roles over a migration-governed permission catalogue              | Accepted — directed by owner 2026-10-12; implemented (doc 021 §7a)                        |
| [0025](0025-same-crate-two-scans-explicit-hotovo.md)       | Same crate from labelling to dispatch, two bottle scans, explicit Hotovo | Proposed — process confirmed by owner 2026-10-14; model in doc 025 awaits approval        |
| [0026](0026-dev-preview-tailnet-only.md)                   | DEV preview reachable only through our Tailscale tailnet                 | Accepted — directed by owner 2026-10-17 (DEV only)                                        |
| [0031](0031-sales-function-and-ownership-scope.md)         | Obchod as its own function; sales access scoped by ownership             | Proposed — owner request 2026-10-21 (doc 034)                                             |
| [0034](0034-qr-label-settings-guard-operations.md)         | Missing QR label settings refuse only QR label operations                | Accepted — owner decision 2026-10-23                                                      |
| [0035](0035-public-qr-edge.md)                             | A separate public edge serves only the QR passport                       | Proposed — owner request 2026-10-23 (doc 037)                                             |

Production storage implementation for review: [0032 — Private AWS S3 file storage](0032-production-private-s3-storage.md).
Number 0031 is reserved by the pending sales-function change.

Native authentication for review: [0037 — Native password + TOTP authentication](0037-native-authentication.md)
(supersedes the provider part of 0022).

Core runtime DB role for review: [0041 — The running core connects as its own non-superuser DB role](0041-core-db-runtime-role.md).

PPL production for review: [0042 — PPL production connection, chosen explicitly per site](0042-ppl-production-connection.md).

Sales commissions (proposed; addendum 2026-11-18 for review): [0046 — Sales commissions: attribution and terms in the core, calculation and statements in Finance](0046-sales-commissions.md). Details: doc 068 (core, implemented as #192/#193) and doc 069 (the Finance closing).

Website enquiries (accepted for DEV 2026-12-21): [0054 — Server-side delivery of website enquiries](0054-public-enquiry-intake.md).

DEV working environments (accepted 2026-12-30): [0057 — Central DEV lifecycle management](0057-dev-lifecycle-management.md).

ADRs 0003 (Next.js + NestJS stack) and 0009 (Prisma) were confirmed by the
owner on 2026-10-10 as part of the foundation review. ADRs 0004,
0005, 0006 and 0008 were updated on 2026-10-10 to reflect the owner's
confirmed decisions before being marked confirmed.
