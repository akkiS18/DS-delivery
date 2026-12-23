import type { Prisma } from '@prisma/client';

/**
 * A taxi went out for an order whose way the customer paid by card: DS owes the driver. Written once per order, next to the "zaxira taksi" expenses,
 * where the administrator enters what was really paid. Called under the dispatch's own status change, so a repeated tap cannot get here twice.
 */
export async function recordTaxiDebtTx(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { fareOnCardSom: true, paymentIsTest: true } });
  if (o.fareOnCardSom === null || o.paymentIsTest) return;
  if (await tx.courierTaxiFallback.findFirst({ where: { orderId }, select: { id: true } })) return;
  await tx.courierTaxiFallback.create({ data: { orderId, customerPaidFeeSom: o.fareOnCardSom } });
}
