-- A shop is not a restaurant (owner request 2026-12-30): customers read "do'kon" and "mahsulot" for these places. Words only; orders and money do not change.
CREATE TYPE "RestaurantKind" AS ENUM ('RESTAURANT', 'SHOP');
ALTER TABLE "Restaurant" ADD COLUMN "kind" "RestaurantKind" NOT NULL DEFAULT 'RESTAURANT';
UPDATE "Restaurant" SET "kind" = 'SHOP' WHERE "slug" IN ('tinchlik-market', 'asl-market');
