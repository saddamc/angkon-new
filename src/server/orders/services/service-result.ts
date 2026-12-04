import { serviceReply, type ServiceResult } from "@/server/http/service-result";

/** Order services use the shared service result (`src/server/http/service-result.ts`). */
export type OrderServiceResult = ServiceResult;

export const reply = serviceReply;
