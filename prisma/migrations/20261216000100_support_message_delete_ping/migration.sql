-- Owner decision 2026-12-16: administrator messages are read in the app chats only (Telegram gets a short ping), and an
-- administrator can delete his message. Additive, nullable columns: no data is changed.
ALTER TABLE "SupportTicketMessage" ADD COLUMN "notifyMessageId" INTEGER;
ALTER TABLE "SupportTicketMessage" ADD COLUMN "notifiedAt" TIMESTAMPTZ(3);
ALTER TABLE "SupportTicketMessage" ADD COLUMN "notifyRemovedAt" TIMESTAMPTZ(3);
ALTER TABLE "SupportTicketMessage" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
ALTER TABLE "SupportTicketMessage" ADD COLUMN "deletedBy" TEXT;
