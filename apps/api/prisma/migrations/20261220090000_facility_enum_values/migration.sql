-- Zákazníci — facility types and facilities (ADR 0053): the operation kinds of their idempotent
-- writes. Apart from the tables (ALTER TYPE … ADD VALUE is not used in the same transaction).
-- Never removed: an unused enum value is harmless to an older image.
ALTER TYPE "OperationKind" ADD VALUE 'FACILITY_TYPE_CREATE';
ALTER TYPE "OperationKind" ADD VALUE 'FACILITY_TYPE_STATUS';
ALTER TYPE "OperationKind" ADD VALUE 'FACILITY_CREATE';
