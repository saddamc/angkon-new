import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/server/db/mongodb";
import { PaymentAttempt } from "@/models/PaymentAttempt";
import { requireAdminSessionCore } from "@/server/auth/admin-auth";

export const dynamic = "force-dynamic";

/** Count of payment attempts awaiting a human decision (admin nav badge). */
export async function GET(req: NextRequest) {
  const auth = await requireAdminSessionCore(req);
  if (!auth.authorized) {
    return auth.response || NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectToDatabase();
  const count = await PaymentAttempt.countDocuments({ reconciliationStatus: "manual_review" });

  return NextResponse.json(
    { ok: true, count },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } },
  );
}
