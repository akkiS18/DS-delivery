-- Customer APK push: the phone's FCM token on its guest session, and the taxi operator's "driver is at the door" mark. Additive, nullable.
ALTER TABLE "GuestSession" ADD COLUMN "pushToken" TEXT;
ALTER TABLE "GuestSession" ADD COLUMN "pushTokenUpdatedAt" TIMESTAMPTZ(3);
ALTER TABLE "TaxiDispatch" ADD COLUMN "arrivedAt" TIMESTAMPTZ(3);
ALTER TABLE "TaxiDispatch" ADD COLUMN "arrivedBy" TEXT;
