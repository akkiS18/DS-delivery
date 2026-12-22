-- What the restaurant's 4-digit code protects besides the money screens. NULL = never chosen: the app asks for the code, the server does not insist
-- (an installed older app cannot ask for it). Additive only.
ALTER TABLE "RestaurantFinancePin"
  ADD COLUMN "lockMenu" BOOLEAN,
  ADD COLUMN "lockHours" BOOLEAN,
  ADD COLUMN "lockLogout" BOOLEAN;
