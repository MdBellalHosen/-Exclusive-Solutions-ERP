-- Project costing: each cost account counts against a project budget head.

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "cost_head" "CostHead";

-- Fill in the heads for the default direct cost accounts that already exist.
UPDATE "accounts" SET "cost_head" = 'EQUIPMENT' WHERE "code" IN ('5100', '5200') AND "is_group" = false;
UPDATE "accounts" SET "cost_head" = 'STRUCTURE' WHERE "code" = '5150' AND "is_group" = false;
UPDATE "accounts" SET "cost_head" = 'CABLING' WHERE "code" = '5160' AND "is_group" = false;
UPDATE "accounts" SET "cost_head" = 'LABOUR' WHERE "code" IN ('5300', '5400') AND "is_group" = false;
UPDATE "accounts" SET "cost_head" = 'TRANSPORT' WHERE "code" = '5500' AND "is_group" = false;
UPDATE "accounts" SET "cost_head" = 'OTHER' WHERE "code" = '5600' AND "is_group" = false;
