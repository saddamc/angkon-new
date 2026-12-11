import { CancelUnpaidOrdersService } from "../services/cancel-unpaid-orders";

export async function runCancelUnpaidOrdersJob(batchSize: number = 50): Promise<{ cancelledCount: number }> {
  return await CancelUnpaidOrdersService.cancelStaleUnpaidOrders(batchSize);
}
