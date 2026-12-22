-- The restaurant app's conversations: with DS support (kind DS) and with a customer about the food (kind FEEDBACK). Additive only.
-- Separate from SupportTicket on purpose: everything there pings the administrators, and a customer's words about the food must not.
ALTER TABLE "Restaurant" ADD COLUMN "chatAppSeenAt" TIMESTAMPTZ(3);

CREATE TABLE "RestaurantChat" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "orderId" TEXT,
  "customerId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "ticketId" TEXT,
  "restaurantSeenAt" TIMESTAMPTZ(3),
  "otherSeenAt" TIMESTAMPTZ(3),
  "lastAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RestaurantChat_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RestaurantChat_kind_check" CHECK (("kind" = 'DS' AND "customerId" IS NULL) OR ("kind" = 'FEEDBACK' AND "customerId" IS NOT NULL)),
  CONSTRAINT "RestaurantChat_status_check" CHECK ("status" IN ('OPEN', 'MOVED', 'CLOSED')),
  CONSTRAINT "RestaurantChat_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RestaurantChat_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RestaurantChat_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "RestaurantChat_restaurantId_lastAt_idx" ON "RestaurantChat"("restaurantId", "lastAt");
CREATE INDEX "RestaurantChat_kind_lastAt_idx" ON "RestaurantChat"("kind", "lastAt");
CREATE INDEX "RestaurantChat_customerId_idx" ON "RestaurantChat"("customerId");
-- One conversation per subject.
CREATE UNIQUE INDEX "RestaurantChat_ds_general_key" ON "RestaurantChat"("restaurantId") WHERE "kind" = 'DS' AND "orderId" IS NULL;
CREATE UNIQUE INDEX "RestaurantChat_ds_order_key" ON "RestaurantChat"("restaurantId", "orderId") WHERE "kind" = 'DS' AND "orderId" IS NOT NULL;
CREATE UNIQUE INDEX "RestaurantChat_feedback_order_key" ON "RestaurantChat"("orderId") WHERE "kind" = 'FEEDBACK' AND "orderId" IS NOT NULL;
CREATE UNIQUE INDEX "RestaurantChat_feedback_general_key" ON "RestaurantChat"("customerId", "restaurantId") WHERE "kind" = 'FEEDBACK' AND "orderId" IS NULL AND "status" = 'OPEN';

CREATE TABLE "RestaurantChatMessage" (
  "id" TEXT NOT NULL,
  "chatId" TEXT NOT NULL,
  "sender" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT,
  "topic" TEXT,
  "text" TEXT NOT NULL,
  "clientKey" TEXT NOT NULL,
  "phone" TEXT,
  "callState" TEXT,
  "callClosedAt" TIMESTAMPTZ(3),
  "callClosedBy" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RestaurantChatMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RestaurantChatMessage_sender_check" CHECK ("sender" IN ('RESTAURANT', 'ADMIN', 'CUSTOMER')),
  CONSTRAINT "RestaurantChatMessage_call_check" CHECK (("callState" IS NULL AND "phone" IS NULL) OR ("callState" IN ('WAITING', 'DONE', 'CANCELLED') AND "phone" IS NOT NULL)),
  CONSTRAINT "RestaurantChatMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "RestaurantChat"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RestaurantChatMessage_actorId_clientKey_key" ON "RestaurantChatMessage"("actorId", "clientKey");
CREATE INDEX "RestaurantChatMessage_chatId_createdAt_idx" ON "RestaurantChatMessage"("chatId", "createdAt");
CREATE INDEX "RestaurantChatMessage_createdAt_idx" ON "RestaurantChatMessage"("createdAt");
-- One waiting "call me" per conversation.
CREATE UNIQUE INDEX "RestaurantChatMessage_waiting_call_key" ON "RestaurantChatMessage"("chatId") WHERE "callState" = 'WAITING';
