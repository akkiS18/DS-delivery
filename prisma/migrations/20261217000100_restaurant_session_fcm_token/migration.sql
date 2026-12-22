ALTER TABLE "RestaurantSession" ADD COLUMN "fcmToken" TEXT;
ALTER TABLE "RestaurantSession" ADD COLUMN "fcmTokenUpdatedAt" TIMESTAMPTZ(3);
