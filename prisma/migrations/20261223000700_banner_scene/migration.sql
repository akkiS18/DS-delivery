-- Bubble slider of the home screen (owner pick 2026-12-23, variant B): a slide may carry its parts next to the flat picture, so the app can move them
-- separately. Additive: every existing slide keeps working without them, and older apps go on reading the flat picture (BannerImage).
ALTER TABLE "Banner" ADD COLUMN "headline" TEXT;
ALTER TABLE "Banner" ADD COLUMN "subline" TEXT;
ALTER TABLE "Banner" ADD COLUMN "tone" TEXT;
ALTER TABLE "Banner" ADD COLUMN "productId" TEXT;
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_tone_check" CHECK ("tone" IS NULL OR "tone" IN ('BROWN', 'AMBER', 'BLUE', 'GREEN', 'PURPLE', 'LIME', 'RED'));
ALTER TABLE "Banner" ADD CONSTRAINT "Banner_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The dish alone on a transparent ground (WebP or PNG).
CREATE TABLE "BannerCutout" (
    "bannerId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "BannerCutout_pkey" PRIMARY KEY ("bannerId")
);
ALTER TABLE "BannerCutout" ADD CONSTRAINT "BannerCutout_bannerId_fkey" FOREIGN KEY ("bannerId") REFERENCES "Banner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
