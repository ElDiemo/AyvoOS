-- Product public name (owner 2026-12-08): the name a guest may see on the public bottle passport,
-- e.g. "AYVO® Body Wash" as on the label. Optional and explicit: never derived from the internal
-- name or the category; without it the passport shows no product. Set or cleared only while the
-- product is ACTIVE (products_guard: an archived product never changes); audited by the
-- application in the same transaction (PRODUCT_PUBLIC_NAME_SET).
ALTER TABLE "products" ADD COLUMN "public_name" TEXT;
ALTER TABLE "products" ADD CONSTRAINT "products_public_name_check"
  CHECK ("public_name" IS NULL
         OR (char_length("public_name") BETWEEN 1 AND 80 AND "public_name" = btrim("public_name")));
