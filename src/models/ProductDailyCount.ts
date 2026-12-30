import mongoose, { Schema, Document, Model } from "mongoose";
import { getServerConfig } from "@/server/env/config";

/**
 * Daily totals per product for visitors who turned Meta cookies off. Totals only:
 * no visitor id, IP, browser or exact time is stored. Kept apart from MetaEventLog
 * because these are not Meta events.
 */
export interface IProductDailyCount extends Document {
  productId: number;
  /** UTC day, YYYY-MM-DD, the same days the admin reports use. */
  day: string;
  views: number;
  cartAdds: number;
  createdAt: Date;
}

const ProductDailyCountSchema = new Schema<IProductDailyCount>({
  productId: { type: Number, required: true },
  day: { type: String, required: true },
  views: { type: Number, default: 0 },
  cartAdds: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

ProductDailyCountSchema.index({ productId: 1, day: 1 }, { unique: true });
// Same retention as the event log, so both halves of the report cover the same days.
ProductDailyCountSchema.index({ createdAt: 1 }, { expireAfterSeconds: getServerConfig().meta.eventLogTtlSeconds });

export const ProductDailyCount: Model<IProductDailyCount> =
  mongoose.models.ProductDailyCount ||
  mongoose.model<IProductDailyCount>("ProductDailyCount", ProductDailyCountSchema);
