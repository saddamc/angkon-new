import type { Model } from "mongoose";
import { AdminAuditLog } from "@/models/AdminAuditLog";
import { Category } from "@/models/Category";
import { Counter } from "@/models/Counter";
import { CourierLog } from "@/models/CourierLog";
import { EmailCode } from "@/models/EmailCode";
import { EmailDelivery } from "@/models/EmailDelivery";
import { MetaAdImportJob } from "@/models/MetaAdImportJob";
import { MetaAdImportLog, MetaAdReport } from "@/models/MetaAdReport";
import { MetaCatalogConfig } from "@/models/MetaCatalogConfig";
import { MetaDomain } from "@/models/MetaDomain";
import { MetaDomainAuditLog } from "@/models/MetaDomainAuditLog";
import { MetaEventLog } from "@/models/MetaEventLog";
import { MetaSyncSnapshot } from "@/models/MetaSyncSnapshot";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { PaymentAttempt } from "@/models/PaymentAttempt";
import { PaymentEvent } from "@/models/PaymentEvent";
import { PaymentRefund } from "@/models/PaymentRefund";
import { PaymentWebhookInbox } from "@/models/PaymentWebhookInbox";
import { Product } from "@/models/Product";
import { ProductDailyCount } from "@/models/ProductDailyCount";
import { RateLimitBucket } from "@/models/RateLimitBucket";
import { Settings } from "@/models/Settings";
import { Shipment } from "@/models/Shipment";
import { User } from "@/models/User";

/**
 * Every Mongoose model in `src/models`, for the index plan (index-plan.ts).
 * Add a new model here when you create one; the index-plan test checks that
 * every file in `src/models` is listed.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- models of different document types
export const ALL_MODELS: Model<any>[] = [
  AdminAuditLog,
  Category,
  Counter,
  CourierLog,
  EmailCode,
  EmailDelivery,
  MetaAdImportJob,
  MetaAdReport,
  MetaAdImportLog,
  MetaCatalogConfig,
  MetaDomain,
  MetaDomainAuditLog,
  MetaEventLog,
  MetaSyncSnapshot,
  Order,
  Payment,
  PaymentAttempt,
  PaymentEvent,
  PaymentRefund,
  PaymentWebhookInbox,
  Product,
  ProductDailyCount,
  RateLimitBucket,
  Settings,
  Shipment,
  User,
];
