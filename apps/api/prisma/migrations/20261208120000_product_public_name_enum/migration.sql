-- Product public name (owner 2026-12-08: the public bottle passport may show the product) — the
-- enum value only: PostgreSQL cannot use a new enum value in the transaction that adds it.
ALTER TYPE "OperationKind" ADD VALUE 'PRODUCT_PUBLIC_NAME_SET';
