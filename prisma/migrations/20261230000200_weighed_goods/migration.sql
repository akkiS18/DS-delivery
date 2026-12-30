-- Goods sold by weight (owner request 2026-12-30): priceSom is the price of 1 kg, the customer picks grams or a sum. Additive only.
ALTER TABLE "Product" ADD COLUMN "soldByWeight" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "minGrams" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "Product" ADD CONSTRAINT "Product_minGrams_range" CHECK ("minGrams" BETWEEN 10 AND 5000);
ALTER TABLE "Product" ADD CONSTRAINT "Product_weight_not_packaging" CHECK (NOT ("soldByWeight" AND "isPackaging"));
-- A weighed line is quantity 1 with the price of the whole piece; grams = what to weigh, askedSom = the sum the customer named (NULL = grams were picked).
ALTER TABLE "OrderItem" ADD COLUMN "grams" INTEGER, ADD COLUMN "askedSom" INTEGER;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_weighed" CHECK (("grams" IS NULL AND "askedSom" IS NULL) OR ("grams" > 0 AND ("askedSom" IS NULL OR "askedSom" > 0)));
